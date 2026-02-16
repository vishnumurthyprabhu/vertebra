/**
 * Tests for WorkflowExecutor — durable execution engine.
 *
 * Covers:
 * - Engine lifecycle (create, run, complete)
 * - Crash recovery (kill mid-execution, restart, verify resume)
 * - DAG validation & topological ordering
 * - Expression resolution within executor context
 * - Step types: api_call, condition, wait, integration_call
 * - Error handling and failure propagation
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { WorkflowExecutor } from '../engine/executor.js';
import { defineAPIs } from '../registry/apis.js';
import type { StorageAdapter } from '../storage/interface.js';
import type { Execution, ExecutionEvent, Workflow } from '../storage/types.js';

// ---------------------------------------------------------------------------
// In-memory mock storage implementing StorageAdapter
// ---------------------------------------------------------------------------

function createMockStorage(): StorageAdapter & {
  _workflows: Map<string, Workflow>;
  _executions: Map<string, Execution>;
  _events: ExecutionEvent[];
} {
  const workflows = new Map<string, Workflow>();
  const executions = new Map<string, Execution>();
  const events: ExecutionEvent[] = [];

  return {
    _workflows: workflows,
    _executions: executions,
    _events: events,

    async saveWorkflow(wf: Workflow) { workflows.set(wf.id, wf); },
    async getWorkflow(id: string) { return workflows.get(id) ?? null; },
    async listWorkflows() { return [...workflows.values()]; },
    async updateWorkflowStatus(id: string, status: string) {
      const wf = workflows.get(id);
      if (wf) wf.status = status as Workflow['status'];
    },
    async deleteWorkflow(id: string) { workflows.delete(id); },

    async createExecution(exec: Execution) { executions.set(exec.id, exec); },
    async updateExecution(id: string, update: Partial<Execution>) {
      const exec = executions.get(id);
      if (exec) Object.assign(exec, update);
    },
    async getExecution(id: string) { return executions.get(id) ?? null; },
    async listExecutions(workflowId: string) {
      return [...executions.values()].filter((e) => e.workflowId === workflowId);
    },

    async appendEvent(event: ExecutionEvent) { events.push(event); },
    async getEvents(executionId: string) {
      return events.filter((e) => e.executionId === executionId);
    },

    async grantPermission() {},
    async checkPermission() { return false; },
    async revokePermission() {},
    async listPermissions() { return []; },
    async recordRateLimitEvent() {},
    async countRateLimitEvents() { return 0; },
    async getOldestRateLimitEvent() { return null; },
    async cleanupRateLimitEvents() {},
    async resetRateLimitEvents() {},
    async initialize() {},
    async close() {},
  };
}

// ---------------------------------------------------------------------------
// Mock API registry
// ---------------------------------------------------------------------------

function createApiRegistry() {
  return defineAPIs({
    'get-data': {
      description: 'Fetch data',
      permission: 'data:read',
      input: { type: 'object' },
      handler: async (input) => {
        const inp = input as Record<string, unknown>;
        return { result: `fetched-${inp.id ?? 'unknown'}`, count: 1 };
      },
    },
    'process-data': {
      description: 'Process data',
      permission: 'data:write',
      input: { type: 'object' },
      handler: async (input) => {
        const inp = input as Record<string, unknown>;
        return { processed: true, source: inp.source };
      },
    },
    'fail-once': {
      description: 'Fails on first call, succeeds on second',
      permission: 'data:read',
      input: { type: 'object' },
      handler: (() => {
        let callCount = 0;
        return async () => {
          callCount++;
          if (callCount === 1) throw new Error('Transient failure');
          return { ok: true, attempt: callCount };
        };
      })(),
    },
    'always-fail': {
      description: 'Always throws',
      permission: 'data:read',
      input: { type: 'object' },
      handler: async () => {
        throw new Error('Permanent failure');
      },
    },
    'echo': {
      description: 'Echoes input',
      permission: 'data:read',
      input: { type: 'object' },
      handler: async (input) => input,
    },
  });
}

// ---------------------------------------------------------------------------
// Workflow definitions as JSON strings
// ---------------------------------------------------------------------------

const TWO_STEP_WDL = JSON.stringify({
  version: '1',
  id: 'two-step',
  name: 'Two Step Workflow',
  trigger: { type: 'manual' },
  permissions: ['data:read', 'data:write'],
  steps: [
    {
      id: 'fetch',
      type: 'api_call',
      api: 'get-data',
      input: { id: '{{ trigger.data.item_id }}' },
    },
    {
      id: 'process',
      type: 'api_call',
      api: 'process-data',
      input: { source: '{{ fetch.result }}' },
      depends_on: ['fetch'],
    },
  ],
});

const CONDITION_WDL = JSON.stringify({
  version: '1',
  id: 'condition-workflow',
  name: 'Condition Workflow',
  trigger: { type: 'manual' },
  permissions: ['data:read'],
  steps: [
    {
      id: 'check',
      type: 'condition',
      condition: '{{ trigger.data.enabled }}',
      if_true: 'do-work',
      if_false: 'skip',
    },
    {
      id: 'do-work',
      type: 'api_call',
      api: 'get-data',
      input: { id: 'active' },
      depends_on: ['check'],
    },
    {
      id: 'skip',
      type: 'api_call',
      api: 'get-data',
      input: { id: 'skipped' },
      depends_on: ['check'],
    },
  ],
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('WorkflowExecutor', () => {
  let storage: ReturnType<typeof createMockStorage>;
  let apiRegistry: ReturnType<typeof createApiRegistry>;

  beforeEach(() => {
    storage = createMockStorage();
    apiRegistry = createApiRegistry();
  });

  describe('execute() — simple 2-step workflow', () => {
    it('executes a 2-step workflow and completes', async () => {
      // Store the workflow definition
      await storage.saveWorkflow({
        id: 'two-step',
        userId: 'user-1',
        name: 'Two Step Workflow',
        description: '',
        definition: TWO_STEP_WDL,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('two-step', { item_id: '123' });

      expect(execution.status).toBe('completed');
      expect(execution.error).toBeNull();

      // Verify output contains step results
      const output = JSON.parse(execution.output!);
      expect(output.fetch).toBeDefined();
      expect(output.process).toBeDefined();
      expect(output.process.processed).toBe(true);
    });

    it('emits step_started and step_completed events', async () => {
      await storage.saveWorkflow({
        id: 'two-step',
        userId: 'user-1',
        name: 'Two Step Workflow',
        description: '',
        definition: TWO_STEP_WDL,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('two-step', { item_id: '42' });

      // Filter events for this execution
      const events = storage._events.filter((e) => e.executionId === execution.id);
      const types = events.map((e) => e.type);

      expect(types).toContain('step_started');
      expect(types).toContain('step_completed');

      // Should have 2 step_started and 2 step_completed (one per step)
      expect(types.filter((t) => t === 'step_started')).toHaveLength(2);
      expect(types.filter((t) => t === 'step_completed')).toHaveLength(2);
    });

    it('calls lifecycle hooks', async () => {
      await storage.saveWorkflow({
        id: 'two-step',
        userId: 'user-1',
        name: 'Two Step Workflow',
        description: '',
        definition: TWO_STEP_WDL,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const stepStarts: string[] = [];
      const stepCompletes: string[] = [];
      let executionStatus: string | null = null;

      const executor = new WorkflowExecutor({
        storage,
        apiRegistry,
        onStepStart: async (_ctx, stepId) => { stepStarts.push(stepId); },
        onStepComplete: async (_ctx, result) => { stepCompletes.push(result.stepId); },
        onExecutionComplete: async (_ctx, status) => { executionStatus = status; },
      });

      await executor.execute('two-step', { item_id: '1' });

      expect(stepStarts).toEqual(['fetch', 'process']);
      expect(stepCompletes).toEqual(['fetch', 'process']);
      expect(executionStatus).toBe('completed');
    });
  });

  describe('execute() — condition step', () => {
    it('evaluates condition and returns branch info', async () => {
      await storage.saveWorkflow({
        id: 'condition-workflow',
        userId: 'user-1',
        name: 'Condition Workflow',
        description: '',
        definition: CONDITION_WDL,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });

      // Test with enabled=true
      const exec1 = await executor.execute('condition-workflow', { enabled: true });
      expect(exec1.status).toBe('completed');

      const output1 = JSON.parse(exec1.output!);
      expect(output1.check.result).toBe(true);
      expect(output1.check.branch).toBe('do-work');

      // Reset executions for second run
      storage._executions.clear();
      storage._events.length = 0;

      // Test with enabled=false
      const exec2 = await executor.execute('condition-workflow', { enabled: false });
      expect(exec2.status).toBe('completed');

      const output2 = JSON.parse(exec2.output!);
      expect(output2.check.result).toBe(false);
      expect(output2.check.branch).toBe('skip');
    });
  });

  describe('execute() — error handling', () => {
    it('throws when workflow not found', async () => {
      const executor = new WorkflowExecutor({ storage, apiRegistry });
      await expect(executor.execute('nonexistent', {})).rejects.toThrow('Workflow not found');
    });

    it('throws on invalid workflow definition', async () => {
      await storage.saveWorkflow({
        id: 'bad',
        userId: 'user-1',
        name: 'Bad',
        description: '',
        definition: JSON.stringify({ version: '2', id: 'bad', name: 'Bad', trigger: { type: 'manual' }, steps: [] }),
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      await expect(executor.execute('bad', {})).rejects.toThrow('validation failed');
    });
  });

  describe('recover() — crash recovery', () => {
    it('resumes execution from the last completed step', async () => {
      // Store a workflow with 2 steps
      await storage.saveWorkflow({
        id: 'two-step',
        userId: 'user-1',
        name: 'Two Step Workflow',
        description: '',
        definition: TWO_STEP_WDL,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      // Simulate a crashed execution: create execution record and simulate
      // step 1 completing (with events), but step 2 never started
      const execId = 'crashed-exec-1';
      const now = new Date().toISOString();
      await storage.createExecution({
        id: execId,
        workflowId: 'two-step',
        status: 'running',
        input: JSON.stringify({ item_id: '99' }),
        output: null,
        error: null,
        startedAt: now,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      });

      // Simulate that step "fetch" completed with an output
      await storage.appendEvent({
        id: 'evt-1',
        executionId: execId,
        type: 'step_started',
        payload: JSON.stringify({ stepId: 'fetch' }),
        timestamp: now,
      });
      await storage.appendEvent({
        id: 'evt-2',
        executionId: execId,
        type: 'step_completed',
        payload: JSON.stringify({
          stepId: 'fetch',
          status: 'completed',
          output: { result: 'fetched-99', count: 1 },
        }),
        timestamp: now,
      });

      // Now recover
      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const recovered = await executor.recover(execId);

      expect(recovered.status).toBe('completed');

      // The output should contain both steps
      const output = JSON.parse(recovered.output!);
      expect(output.fetch).toBeDefined();
      expect(output.process).toBeDefined();
      expect(output.process.processed).toBe(true);

      // Verify that only step "process" was re-executed (2 new events: started + completed)
      const newEvents = storage._events.filter(
        (e) => e.executionId === execId && e.id !== 'evt-1' && e.id !== 'evt-2',
      );
      const newTypes = newEvents.map((e) => e.type);
      expect(newTypes.filter((t) => t === 'step_started')).toHaveLength(1);
      expect(newTypes.filter((t) => t === 'step_completed')).toHaveLength(1);

      // Verify the new step_started is for "process", not "fetch"
      const startedPayloads = newEvents
        .filter((e) => e.type === 'step_started')
        .map((e) => JSON.parse(e.payload) as { stepId: string });
      expect(startedPayloads[0]!.stepId).toBe('process');
    });

    it('throws when execution not found', async () => {
      const executor = new WorkflowExecutor({ storage, apiRegistry });
      await expect(executor.recover('nonexistent')).rejects.toThrow('Execution not found');
    });

    it('throws when workflow for execution not found', async () => {
      const now = new Date().toISOString();
      await storage.createExecution({
        id: 'orphan-exec',
        workflowId: 'deleted-workflow',
        status: 'running',
        input: '{}',
        output: null,
        error: null,
        startedAt: now,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      await expect(executor.recover('orphan-exec')).rejects.toThrow('Workflow not found');
    });

    it('recovers an execution where no steps completed (crashed at start)', async () => {
      await storage.saveWorkflow({
        id: 'two-step',
        userId: 'user-1',
        name: 'Two Step Workflow',
        description: '',
        definition: TWO_STEP_WDL,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const execId = 'crashed-at-start';
      const now = new Date().toISOString();
      await storage.createExecution({
        id: execId,
        workflowId: 'two-step',
        status: 'running',
        input: JSON.stringify({ item_id: '50' }),
        output: null,
        error: null,
        startedAt: now,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      });
      // No events at all — crashed before any step ran

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const recovered = await executor.recover(execId);

      expect(recovered.status).toBe('completed');
      const output = JSON.parse(recovered.output!);
      expect(output.fetch).toBeDefined();
      expect(output.process).toBeDefined();

      // All 4 events should be new (2 steps x 2 events each)
      const events = storage._events.filter((e) => e.executionId === execId);
      expect(events.filter((e) => e.type === 'step_started')).toHaveLength(2);
      expect(events.filter((e) => e.type === 'step_completed')).toHaveLength(2);
    });

    it('recovers and skips all steps when execution was already complete', async () => {
      await storage.saveWorkflow({
        id: 'two-step',
        userId: 'user-1',
        name: 'Two Step Workflow',
        description: '',
        definition: TWO_STEP_WDL,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const execId = 'already-done';
      const now = new Date().toISOString();
      await storage.createExecution({
        id: execId,
        workflowId: 'two-step',
        status: 'running',
        input: JSON.stringify({ item_id: '77' }),
        output: null,
        error: null,
        startedAt: now,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      });

      // Both steps already completed
      await storage.appendEvent({
        id: 'evt-1',
        executionId: execId,
        type: 'step_started',
        payload: JSON.stringify({ stepId: 'fetch' }),
        timestamp: now,
      });
      await storage.appendEvent({
        id: 'evt-2',
        executionId: execId,
        type: 'step_completed',
        payload: JSON.stringify({ stepId: 'fetch', status: 'completed', output: { result: 'fetched-77', count: 1 } }),
        timestamp: now,
      });
      await storage.appendEvent({
        id: 'evt-3',
        executionId: execId,
        type: 'step_started',
        payload: JSON.stringify({ stepId: 'process' }),
        timestamp: now,
      });
      await storage.appendEvent({
        id: 'evt-4',
        executionId: execId,
        type: 'step_completed',
        payload: JSON.stringify({ stepId: 'process', status: 'completed', output: { processed: true, source: 'fetched-77' } }),
        timestamp: now,
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const recovered = await executor.recover(execId);

      expect(recovered.status).toBe('completed');
      // No new step events should be generated
      const newEvents = storage._events.filter(
        (e) => e.executionId === execId && !['evt-1', 'evt-2', 'evt-3', 'evt-4'].includes(e.id),
      );
      const newStepEvents = newEvents.filter((e) => e.type === 'step_started' || e.type === 'step_completed');
      expect(newStepEvents).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // Engine lifecycle — full status tracking
  // -------------------------------------------------------------------------

  describe('engine lifecycle — status tracking', () => {
    it('creates execution with running status then transitions to completed', async () => {
      await storage.saveWorkflow({
        id: 'two-step',
        userId: 'user-1',
        name: 'Two Step Workflow',
        description: '',
        definition: TWO_STEP_WDL,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('two-step', { item_id: '1' });

      // Final status
      expect(execution.status).toBe('completed');
      expect(execution.completedAt).toBeDefined();
      expect(execution.error).toBeNull();
      expect(execution.output).toBeDefined();
      expect(execution.startedAt).toBeDefined();
      expect(execution.workflowId).toBe('two-step');
    });

    it('transitions to failed status when a step throws', async () => {
      const failWdl = JSON.stringify({
        version: '1',
        id: 'fail-workflow',
        name: 'Fail Workflow',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          { id: 'step-fail', type: 'api_call', api: 'always-fail', input: {} },
        ],
      });

      await storage.saveWorkflow({
        id: 'fail-workflow',
        userId: 'user-1',
        name: 'Fail Workflow',
        description: '',
        definition: failWdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('fail-workflow', {});

      expect(execution.status).toBe('failed');
      expect(execution.error).toContain('failed');
      expect(execution.completedAt).toBeDefined();
    });

    it('calls onExecutionComplete hook with failed status when step fails', async () => {
      const failWdl = JSON.stringify({
        version: '1',
        id: 'fail-workflow',
        name: 'Fail Workflow',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          { id: 'step-fail', type: 'api_call', api: 'always-fail', input: {} },
        ],
      });

      await storage.saveWorkflow({
        id: 'fail-workflow',
        userId: 'user-1',
        name: 'Fail Workflow',
        description: '',
        definition: failWdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      let finalStatus: string | null = null;
      const executor = new WorkflowExecutor({
        storage,
        apiRegistry,
        onExecutionComplete: async (_ctx, status) => { finalStatus = status; },
      });

      await executor.execute('fail-workflow', {});
      expect(finalStatus).toBe('failed');
    });

    it('records an error event when execution fails', async () => {
      const failWdl = JSON.stringify({
        version: '1',
        id: 'fail-workflow',
        name: 'Fail Workflow',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          { id: 'step-fail', type: 'api_call', api: 'always-fail', input: {} },
        ],
      });

      await storage.saveWorkflow({
        id: 'fail-workflow',
        userId: 'user-1',
        name: 'Fail Workflow',
        description: '',
        definition: failWdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('fail-workflow', {});

      const events = storage._events.filter((e) => e.executionId === execution.id);
      const errorEvents = events.filter((e) => e.type === 'error');
      expect(errorEvents.length).toBeGreaterThanOrEqual(1);

      const errorPayload = JSON.parse(errorEvents[0]!.payload) as { error: string };
      expect(errorPayload.error).toContain('failed');
    });
  });

  // -------------------------------------------------------------------------
  // Expression resolution within executor
  // -------------------------------------------------------------------------

  describe('execute() — expression resolution', () => {
    it('resolves nested template expressions in step inputs', async () => {
      const wdl = JSON.stringify({
        version: '1',
        id: 'expr-test',
        name: 'Expression Test',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          {
            id: 'step-a',
            type: 'api_call',
            api: 'echo',
            input: { value: '{{ trigger.data.nested.deep }}' },
          },
        ],
      });

      await storage.saveWorkflow({
        id: 'expr-test',
        userId: 'user-1',
        name: 'Expression Test',
        description: '',
        definition: wdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('expr-test', { nested: { deep: 'found-it' } });

      const output = JSON.parse(execution.output!);
      expect(output['step-a'].value).toBe('found-it');
    });

    it('resolves step output references in subsequent step inputs', async () => {
      // TWO_STEP_WDL already tests this: process uses {{ fetch.result }}
      await storage.saveWorkflow({
        id: 'two-step',
        userId: 'user-1',
        name: 'Two Step Workflow',
        description: '',
        definition: TWO_STEP_WDL,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('two-step', { item_id: 'abc' });

      const output = JSON.parse(execution.output!);
      // fetch.result = 'fetched-abc' and process.source should equal that
      expect(output.fetch.result).toBe('fetched-abc');
      expect(output.process.source).toBe('fetched-abc');
    });

    it('handles mixed template expressions in a single string', async () => {
      const wdl = JSON.stringify({
        version: '1',
        id: 'mixed-expr',
        name: 'Mixed Expression Test',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          {
            id: 'step-a',
            type: 'api_call',
            api: 'echo',
            input: { greeting: 'Hello {{ trigger.data.name }}, age {{ trigger.data.age }}!' },
          },
        ],
      });

      await storage.saveWorkflow({
        id: 'mixed-expr',
        userId: 'user-1',
        name: 'Mixed Expression Test',
        description: '',
        definition: wdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('mixed-expr', { name: 'Bob', age: 30 });

      const output = JSON.parse(execution.output!);
      expect(output['step-a'].greeting).toBe('Hello Bob, age 30!');
    });

    it('preserves non-string types when single expression resolves to a number', async () => {
      const wdl = JSON.stringify({
        version: '1',
        id: 'type-preserve',
        name: 'Type Preservation',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          {
            id: 'step-a',
            type: 'api_call',
            api: 'echo',
            input: { count: '{{ trigger.data.count }}' },
          },
        ],
      });

      await storage.saveWorkflow({
        id: 'type-preserve',
        userId: 'user-1',
        name: 'Type Preservation',
        description: '',
        definition: wdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('type-preserve', { count: 42 });

      const output = JSON.parse(execution.output!);
      expect(output['step-a'].count).toBe(42);
    });

    it('resolves undefined for missing expression paths', async () => {
      const wdl = JSON.stringify({
        version: '1',
        id: 'missing-expr',
        name: 'Missing Expression',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          {
            id: 'step-a',
            type: 'api_call',
            api: 'echo',
            input: { missing: '{{ trigger.data.nonexistent }}' },
          },
        ],
      });

      await storage.saveWorkflow({
        id: 'missing-expr',
        userId: 'user-1',
        name: 'Missing Expression',
        description: '',
        definition: wdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('missing-expr', { something: 'else' });

      expect(execution.status).toBe('completed');
      // The echo handler returns its input, so missing should be undefined
      const output = JSON.parse(execution.output!);
      // undefined gets serialized as not present or null in JSON
      expect(output['step-a'].missing).toBeUndefined();
    });

    it('resolves array and nested object inputs', async () => {
      const wdl = JSON.stringify({
        version: '1',
        id: 'complex-input',
        name: 'Complex Input',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          {
            id: 'step-a',
            type: 'api_call',
            api: 'echo',
            input: {
              items: ['{{ trigger.data.first }}', 'literal', '{{ trigger.data.second }}'],
              nested: { key: '{{ trigger.data.first }}' },
              num: 100,
              flag: true,
              nil: null,
            },
          },
        ],
      });

      await storage.saveWorkflow({
        id: 'complex-input',
        userId: 'user-1',
        name: 'Complex Input',
        description: '',
        definition: wdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('complex-input', { first: 'A', second: 'B' });

      const output = JSON.parse(execution.output!);
      expect(output['step-a'].items).toEqual(['A', 'literal', 'B']);
      expect(output['step-a'].nested).toEqual({ key: 'A' });
      expect(output['step-a'].num).toBe(100);
      expect(output['step-a'].flag).toBe(true);
      expect(output['step-a'].nil).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  // Condition step — additional paths
  // -------------------------------------------------------------------------

  describe('execute() — condition step edge cases', () => {
    it('evaluates false condition and runs the if_false branch', async () => {
      await storage.saveWorkflow({
        id: 'condition-workflow',
        userId: 'user-1',
        name: 'Condition Workflow',
        description: '',
        definition: CONDITION_WDL,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('condition-workflow', { enabled: false });

      const output = JSON.parse(execution.output!);
      expect(output.check.result).toBe(false);
      expect(output.check.branch).toBe('skip');
    });

    it('evaluates numeric 0 as falsy in condition', async () => {
      const numCondWdl = JSON.stringify({
        version: '1',
        id: 'num-cond',
        name: 'Numeric Condition',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          {
            id: 'check',
            type: 'condition',
            condition: '{{ trigger.data.value }}',
            if_true: 'yes',
            if_false: 'no',
          },
          { id: 'yes', type: 'api_call', api: 'get-data', input: { id: 'yes' }, depends_on: ['check'] },
          { id: 'no', type: 'api_call', api: 'get-data', input: { id: 'no' }, depends_on: ['check'] },
        ],
      });

      await storage.saveWorkflow({
        id: 'num-cond',
        userId: 'user-1',
        name: 'Numeric Condition',
        description: '',
        definition: numCondWdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('num-cond', { value: 0 });

      const output = JSON.parse(execution.output!);
      expect(output.check.result).toBe(false);
      expect(output.check.branch).toBe('no');
    });

    it('evaluates string "true" as truthy in condition', async () => {
      const strCondWdl = JSON.stringify({
        version: '1',
        id: 'str-cond',
        name: 'String Condition',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          {
            id: 'check',
            type: 'condition',
            condition: '{{ trigger.data.flag }}',
          },
        ],
      });

      await storage.saveWorkflow({
        id: 'str-cond',
        userId: 'user-1',
        name: 'String Condition',
        description: '',
        definition: strCondWdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const exec = await executor.execute('str-cond', { flag: 'true' });

      const output = JSON.parse(exec.output!);
      expect(output.check.result).toBe(true);
    });

    it('evaluates null/undefined as false in condition', async () => {
      const nullCondWdl = JSON.stringify({
        version: '1',
        id: 'null-cond',
        name: 'Null Condition',
        trigger: { type: 'manual' },
        permissions: [],
        steps: [
          {
            id: 'check',
            type: 'condition',
            condition: '{{ trigger.data.missing }}',
          },
        ],
      });

      await storage.saveWorkflow({
        id: 'null-cond',
        userId: 'user-1',
        name: 'Null Condition',
        description: '',
        definition: nullCondWdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const exec = await executor.execute('null-cond', {});

      const output = JSON.parse(exec.output!);
      expect(output.check.result).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // Wait step execution
  // -------------------------------------------------------------------------

  describe('execute() — wait step', () => {
    it('executes a wait step with duration_ms', async () => {
      const waitWdl = JSON.stringify({
        version: '1',
        id: 'wait-workflow',
        name: 'Wait Workflow',
        trigger: { type: 'manual' },
        permissions: [],
        steps: [
          { id: 'pause', type: 'wait', duration_ms: 10 },
        ],
      });

      await storage.saveWorkflow({
        id: 'wait-workflow',
        userId: 'user-1',
        name: 'Wait Workflow',
        description: '',
        definition: waitWdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('wait-workflow', {});

      expect(execution.status).toBe('completed');
      const output = JSON.parse(execution.output!);
      expect(output.pause.waited_ms).toBe(10);
    });

    it('wait step with no duration completes immediately', async () => {
      const waitWdl = JSON.stringify({
        version: '1',
        id: 'wait-zero',
        name: 'Wait Zero',
        trigger: { type: 'manual' },
        permissions: [],
        steps: [
          { id: 'pause', type: 'wait' },
        ],
      });

      await storage.saveWorkflow({
        id: 'wait-zero',
        userId: 'user-1',
        name: 'Wait Zero',
        description: '',
        definition: waitWdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('wait-zero', {});

      expect(execution.status).toBe('completed');
      const output = JSON.parse(execution.output!);
      expect(output.pause.waited_ms).toBe(0);
    });
  });

  // -------------------------------------------------------------------------
  // Topological sort — diamond dependency
  // -------------------------------------------------------------------------

  describe('execute() — diamond dependency graph', () => {
    it('executes a diamond DAG (A -> B,C -> D) in correct order', async () => {
      const diamondWdl = JSON.stringify({
        version: '1',
        id: 'diamond',
        name: 'Diamond DAG',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          { id: 'step-a', type: 'api_call', api: 'echo', input: { val: 'a' } },
          { id: 'step-b', type: 'api_call', api: 'echo', input: { val: 'b', from: '{{ step-a.val }}' }, depends_on: ['step-a'] },
          { id: 'step-c', type: 'api_call', api: 'echo', input: { val: 'c', from: '{{ step-a.val }}' }, depends_on: ['step-a'] },
          { id: 'step-d', type: 'api_call', api: 'echo', input: { val: 'd' }, depends_on: ['step-b', 'step-c'] },
        ],
      });

      await storage.saveWorkflow({
        id: 'diamond',
        userId: 'user-1',
        name: 'Diamond DAG',
        description: '',
        definition: diamondWdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const stepOrder: string[] = [];
      const executor = new WorkflowExecutor({
        storage,
        apiRegistry,
        onStepStart: async (_ctx, stepId) => { stepOrder.push(stepId); },
      });

      const execution = await executor.execute('diamond', {});
      expect(execution.status).toBe('completed');

      // step-a must come first, step-d must come last
      expect(stepOrder[0]).toBe('step-a');
      expect(stepOrder[stepOrder.length - 1]).toBe('step-d');
      // step-b and step-c must both come after step-a and before step-d
      const bIdx = stepOrder.indexOf('step-b');
      const cIdx = stepOrder.indexOf('step-c');
      expect(bIdx).toBeGreaterThan(0);
      expect(cIdx).toBeGreaterThan(0);
      expect(bIdx).toBeLessThan(stepOrder.length - 1);
      expect(cIdx).toBeLessThan(stepOrder.length - 1);
    });
  });

  // -------------------------------------------------------------------------
  // Single-step workflow (minimal lifecycle)
  // -------------------------------------------------------------------------

  describe('execute() — single-step workflow', () => {
    it('creates, runs, and completes a single api_call step', async () => {
      const singleStepWdl = JSON.stringify({
        version: '1',
        id: 'single',
        name: 'Single Step',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          { id: 'only-step', type: 'api_call', api: 'get-data', input: { id: '{{ trigger.data.item }}' } },
        ],
      });

      await storage.saveWorkflow({
        id: 'single',
        userId: 'user-1',
        name: 'Single Step',
        description: '',
        definition: singleStepWdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('single', { item: 'xyz' });

      expect(execution.status).toBe('completed');
      const output = JSON.parse(execution.output!);
      expect(output['only-step'].result).toBe('fetched-xyz');
      expect(output['only-step'].count).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  // Step with no input
  // -------------------------------------------------------------------------

  describe('execute() — step with no input', () => {
    it('calls API handler with empty object when step has no input', async () => {
      const noInputWdl = JSON.stringify({
        version: '1',
        id: 'no-input',
        name: 'No Input',
        trigger: { type: 'manual' },
        permissions: ['data:read'],
        steps: [
          { id: 'step-a', type: 'api_call', api: 'get-data' },
        ],
      });

      await storage.saveWorkflow({
        id: 'no-input',
        userId: 'user-1',
        name: 'No Input',
        description: '',
        definition: noInputWdl,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const execution = await executor.execute('no-input', {});

      expect(execution.status).toBe('completed');
      const output = JSON.parse(execution.output!);
      expect(output['step-a'].result).toBe('fetched-unknown');
    });
  });

  // -------------------------------------------------------------------------
  // Crash recovery with condition steps
  // -------------------------------------------------------------------------

  describe('recover() — with condition workflow', () => {
    it('recovers correctly when condition step already completed', async () => {
      await storage.saveWorkflow({
        id: 'condition-workflow',
        userId: 'user-1',
        name: 'Condition Workflow',
        description: '',
        definition: CONDITION_WDL,
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const execId = 'cond-crashed';
      const now = new Date().toISOString();
      await storage.createExecution({
        id: execId,
        workflowId: 'condition-workflow',
        status: 'running',
        input: JSON.stringify({ enabled: true }),
        output: null,
        error: null,
        startedAt: now,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      });

      // Condition step completed
      await storage.appendEvent({
        id: 'evt-1',
        executionId: execId,
        type: 'step_started',
        payload: JSON.stringify({ stepId: 'check' }),
        timestamp: now,
      });
      await storage.appendEvent({
        id: 'evt-2',
        executionId: execId,
        type: 'step_completed',
        payload: JSON.stringify({
          stepId: 'check',
          status: 'completed',
          output: { result: true, branch: 'do-work' },
        }),
        timestamp: now,
      });

      const executor = new WorkflowExecutor({ storage, apiRegistry });
      const recovered = await executor.recover(execId);

      expect(recovered.status).toBe('completed');
      const output = JSON.parse(recovered.output!);
      expect(output.check).toBeDefined();
      expect(output['do-work']).toBeDefined();
    });
  });
});
