/**
 * Tests for WorkflowAPIRouter — LLM-powered generation, refinement,
 * permission management, and workflow-scoped execution listing.
 *
 * Covers:
 * - POST /workflows/generate (LLM Phase 1)
 * - POST /workflows/generate/refine (iterative refinement)
 * - POST /workflows/generate/accept (Phase 2 WDL generation)
 * - GET /workflows/:id/permissions
 * - POST /workflows/:id/permissions/grant
 * - POST /workflows/:id/permissions/revoke
 * - GET /workflows/:id/executions
 * - Fallback to base router for standard CRUD
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { WorkflowAPIRouter } from '../router/api-routes.js';
import type { StorageAdapter } from '../storage/interface.js';
import type {
  Workflow,
  Execution,
  ExecutionEvent,
  PermissionGrant,
} from '../storage/types.js';
import type { VertebraRequest, VertebraResponse } from '../router/types.js';
import type { LLMAdapter, LLMMessage, LLMResponse, LLMStreamChunk } from '../llm/adapter.js';
import { LLMPipeline } from '../llm/pipeline.js';
import { ValidationPipeline } from '../llm/validation-pipeline.js';
import { PermissionManager } from '../permissions/manager.js';

// ---------------------------------------------------------------------------
// In-memory mock storage
// ---------------------------------------------------------------------------

function createMockStorage(): StorageAdapter & {
  _workflows: Map<string, Workflow>;
  _executions: Map<string, Execution>;
  _events: ExecutionEvent[];
  _permissions: PermissionGrant[];
} {
  const workflows = new Map<string, Workflow>();
  const executions = new Map<string, Execution>();
  const events: ExecutionEvent[] = [];
  const permissions: PermissionGrant[] = [];

  return {
    _workflows: workflows,
    _executions: executions,
    _events: events,
    _permissions: permissions,

    async saveWorkflow(wf: Workflow) {
      workflows.set(wf.id, wf);
    },
    async getWorkflow(id: string) {
      return workflows.get(id) ?? null;
    },
    async listWorkflows() {
      return [...workflows.values()];
    },
    async updateWorkflowStatus(id: string, status: string) {
      const wf = workflows.get(id);
      if (wf) wf.status = status as Workflow['status'];
    },
    async deleteWorkflow(id: string) {
      workflows.delete(id);
    },

    async createExecution(exec: Execution) {
      executions.set(exec.id, exec);
    },
    async updateExecution(id: string, update: Partial<Execution>) {
      const exec = executions.get(id);
      if (exec) Object.assign(exec, update);
    },
    async getExecution(id: string) {
      return executions.get(id) ?? null;
    },
    async listExecutions(workflowId: string) {
      if (!workflowId) return [...executions.values()];
      return [...executions.values()].filter(
        (e) => e.workflowId === workflowId,
      );
    },

    async appendEvent(event: ExecutionEvent) {
      events.push(event);
    },
    async getEvents(executionId: string) {
      return events.filter((e) => e.executionId === executionId);
    },

    async grantPermission(grant: PermissionGrant) {
      permissions.push(grant);
    },
    async checkPermission(userId: string, workflowId: string, permission: string) {
      return permissions.some(
        (g) => g.userId === userId && g.workflowId === workflowId && g.permission === permission,
      );
    },
    async revokePermission(userId: string, workflowId: string, permission: string) {
      const idx = permissions.findIndex(
        (g) => g.userId === userId && g.workflowId === workflowId && g.permission === permission,
      );
      if (idx >= 0) permissions.splice(idx, 1);
    },
    async listPermissions(userId: string, workflowId: string) {
      return permissions.filter((g) => {
        if (userId && g.userId !== userId) return false;
        if (workflowId && g.workflowId !== workflowId) return false;
        return true;
      });
    },

    async recordRateLimitEvent() {},
    async countRateLimitEvents() {
      return 0;
    },
    async getOldestRateLimitEvent() {
      return null;
    },
    async cleanupRateLimitEvents() {},
    async resetRateLimitEvents() {},
    async initialize() {},
    async close() {},
  };
}

// ---------------------------------------------------------------------------
// Mock LLM Adapter
// ---------------------------------------------------------------------------

class MockLLMAdapter extends (await import('../llm/adapter.js')).LLMAdapter {
  #responses: string[];
  #callIndex = 0;

  constructor(responses: string[]) {
    super();
    this.#responses = responses;
  }

  get name() {
    return 'mock';
  }

  async complete(_messages: LLMMessage[]): Promise<LLMResponse> {
    const content = this.#responses[this.#callIndex] ?? 'mock response';
    this.#callIndex++;
    return { content };
  }

  async *stream(_messages: LLMMessage[]): AsyncIterable<LLMStreamChunk> {
    yield { content: 'mock', done: true };
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeReq(overrides: Partial<VertebraRequest> = {}): VertebraRequest {
  return {
    method: 'GET',
    path: '/vertebra/workflows',
    params: {},
    query: {},
    body: null,
    headers: {},
    ...overrides,
  };
}

function makeRes(): VertebraResponse & {
  _status: number;
  _body: unknown;
} {
  const res = {
    _status: 0,
    _body: undefined as unknown,
    status(code: number) {
      res._status = code;
      return res;
    },
    json(data: unknown) {
      res._body = data;
    },
    send(data: string) {
      res._body = data;
    },
  };
  return res;
}

function seedWorkflow(
  storage: ReturnType<typeof createMockStorage>,
  overrides: Partial<Workflow> = {},
): Workflow {
  const wf: Workflow = {
    id: overrides.id ?? 'wf-1',
    userId: overrides.userId ?? 'user-1',
    name: overrides.name ?? 'Test Workflow',
    description: overrides.description ?? 'A test workflow',
    definition: overrides.definition ?? '{"name":"test","version":"1.0.0","trigger":{"type":"manual"},"steps":[]}',
    status: overrides.status ?? 'draft',
    createdAt: overrides.createdAt ?? '2025-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2025-01-01T00:00:00.000Z',
  };
  storage._workflows.set(wf.id, wf);
  return wf;
}

function seedExecution(
  storage: ReturnType<typeof createMockStorage>,
  overrides: Partial<Execution> = {},
): Execution {
  const exec: Execution = {
    id: overrides.id ?? 'exec-1',
    workflowId: overrides.workflowId ?? 'wf-1',
    status: overrides.status ?? 'completed',
    input: overrides.input ?? '{}',
    output: overrides.output ?? '{"result":"ok"}',
    error: overrides.error ?? null,
    startedAt: overrides.startedAt ?? '2025-01-01T00:00:00.000Z',
    completedAt: overrides.completedAt ?? '2025-01-01T00:01:00.000Z',
    createdAt: overrides.createdAt ?? '2025-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2025-01-01T00:01:00.000Z',
  };
  storage._executions.set(exec.id, exec);
  return exec;
}

// ===========================================================================
// Tests
// ===========================================================================

describe('WorkflowAPIRouter', () => {
  let storage: ReturnType<typeof createMockStorage>;

  beforeEach(() => {
    storage = createMockStorage();
  });

  // -----------------------------------------------------------------------
  // Fallback to base router
  // -----------------------------------------------------------------------

  describe('fallback to base router', () => {
    it('delegates standard GET /workflows to base router', async () => {
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra' });
      seedWorkflow(storage, { id: 'wf-1', name: 'Hello' });

      const req = makeReq({ method: 'GET', path: '/vertebra/workflows' });
      const res = makeRes();
      const handled = await router.handle(req, res);

      expect(handled).toBe(true);
      expect(res._status).toBe(200);
      const body = res._body as { data: Workflow[] };
      expect(body.data).toHaveLength(1);
    });

    it('delegates GET /workflows/:id to base router', async () => {
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra' });
      seedWorkflow(storage, { id: 'wf-1', name: 'Test' });

      const req = makeReq({ method: 'GET', path: '/vertebra/workflows/wf-1' });
      const res = makeRes();
      const handled = await router.handle(req, res);

      expect(handled).toBe(true);
      expect(res._status).toBe(200);
      expect((res._body as Workflow).name).toBe('Test');
    });

    it('returns false for unknown paths', async () => {
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra' });

      const req = makeReq({ method: 'GET', path: '/other/route' });
      const res = makeRes();
      const handled = await router.handle(req, res);

      expect(handled).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // POST /workflows/generate
  // -----------------------------------------------------------------------

  describe('POST /workflows/generate', () => {
    it('generates a workflow description from natural language', async () => {
      const adapter = new MockLLMAdapter([
        '**Workflow**: Send welcome email on signup',
      ]);
      const pipeline = new LLMPipeline({ adapter });

      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        pipeline,
      });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate',
        body: { description: 'Send a welcome email when a user signs up' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { sessionId: string; description: string; state: string };
      expect(body.description).toBe('**Workflow**: Send welcome email on signup');
      expect(body.sessionId).toBeDefined();
      expect(body.state).toBe('describing');
    });

    it('accepts a custom sessionId', async () => {
      const adapter = new MockLLMAdapter(['desc']);
      const pipeline = new LLMPipeline({ adapter });
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra', pipeline });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate',
        body: { description: 'Do something', sessionId: 'my-session' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      expect((res._body as { sessionId: string }).sessionId).toBe('my-session');
    });

    it('returns 501 when pipeline is not configured', async () => {
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra' });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate',
        body: { description: 'Do something' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(501);
    });

    it('returns 400 for missing description', async () => {
      const adapter = new MockLLMAdapter([]);
      const pipeline = new LLMPipeline({ adapter });
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra', pipeline });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate',
        body: {},
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('description');
    });

    it('returns 400 for null body', async () => {
      const adapter = new MockLLMAdapter([]);
      const pipeline = new LLMPipeline({ adapter });
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra', pipeline });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate',
        body: null,
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
    });
  });

  // -----------------------------------------------------------------------
  // POST /workflows/generate/refine
  // -----------------------------------------------------------------------

  describe('POST /workflows/generate/refine', () => {
    it('refines a previously generated description', async () => {
      const adapter = new MockLLMAdapter([
        'Initial description',
        'Refined description with Slack',
      ]);
      const pipeline = new LLMPipeline({ adapter });
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra', pipeline });

      // First generate
      const genReq = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate',
        body: { description: 'Send email on signup', sessionId: 'sess-1' },
      });
      const genRes = makeRes();
      await router.handle(genReq, genRes);
      expect(genRes._status).toBe(200);

      // Then refine
      const refineReq = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate/refine',
        body: { sessionId: 'sess-1', feedback: 'Also post to Slack' },
      });
      const refineRes = makeRes();
      await router.handle(refineReq, refineRes);

      expect(refineRes._status).toBe(200);
      const body = refineRes._body as { description: string; state: string };
      expect(body.description).toBe('Refined description with Slack');
      expect(body.state).toBe('refining_description');
    });

    it('returns 404 for unknown session', async () => {
      const adapter = new MockLLMAdapter([]);
      const pipeline = new LLMPipeline({ adapter });
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra', pipeline });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate/refine',
        body: { sessionId: 'nonexistent', feedback: 'change it' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
    });

    it('returns 400 for missing sessionId', async () => {
      const adapter = new MockLLMAdapter([]);
      const pipeline = new LLMPipeline({ adapter });
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra', pipeline });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate/refine',
        body: { feedback: 'change it' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('sessionId');
    });

    it('returns 400 for missing feedback', async () => {
      const adapter = new MockLLMAdapter([]);
      const pipeline = new LLMPipeline({ adapter });
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra', pipeline });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate/refine',
        body: { sessionId: 'sess-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('feedback');
    });

    it('returns 501 when pipeline is not configured', async () => {
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra' });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate/refine',
        body: { sessionId: 's', feedback: 'f' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(501);
    });
  });

  // -----------------------------------------------------------------------
  // POST /workflows/generate/accept
  // -----------------------------------------------------------------------

  describe('POST /workflows/generate/accept', () => {
    it('accepts a description and generates WDL', async () => {
      const adapter = new MockLLMAdapter([
        'Structured description',
        '{"name":"test","version":"1.0.0","trigger":{"type":"manual"},"steps":[]}',
      ]);
      const pipeline = new LLMPipeline({ adapter });
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra', pipeline });

      // Generate first
      const genReq = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate',
        body: { description: 'Do something', sessionId: 'sess-accept' },
      });
      const genRes = makeRes();
      await router.handle(genReq, genRes);
      expect(genRes._status).toBe(200);

      // Accept
      const acceptReq = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate/accept',
        body: { sessionId: 'sess-accept' },
      });
      const acceptRes = makeRes();
      await router.handle(acceptReq, acceptRes);

      expect(acceptRes._status).toBe(200);
      const body = acceptRes._body as {
        wdl: string;
        description: string;
        state: string;
      };
      expect(body.wdl).toContain('name');
      expect(body.description).toBe('Structured description');
      expect(body.state).toBe('generating_wdl');
    });

    it('includes validation results when validationPipeline is configured', async () => {
      const adapter = new MockLLMAdapter([
        'desc',
        '{"name":"t","version":"1.0.0","trigger":{"type":"manual"},"steps":[]}',
      ]);
      const pipeline = new LLMPipeline({ adapter });
      const validationPipeline = new ValidationPipeline({});
      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        pipeline,
        validationPipeline,
      });

      // Generate
      const genReq = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate',
        body: { description: 'test', sessionId: 'sess-val' },
      });
      const genRes = makeRes();
      await router.handle(genReq, genRes);

      // Accept
      const acceptReq = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate/accept',
        body: { sessionId: 'sess-val' },
      });
      const acceptRes = makeRes();
      await router.handle(acceptReq, acceptRes);

      expect(acceptRes._status).toBe(200);
      const body = acceptRes._body as { validation?: { valid: boolean } };
      expect(body.validation).toBeDefined();
    });

    it('returns 404 for unknown session', async () => {
      const adapter = new MockLLMAdapter([]);
      const pipeline = new LLMPipeline({ adapter });
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra', pipeline });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate/accept',
        body: { sessionId: 'nope' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
    });

    it('returns 400 for missing sessionId', async () => {
      const adapter = new MockLLMAdapter([]);
      const pipeline = new LLMPipeline({ adapter });
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra', pipeline });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate/accept',
        body: {},
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
    });

    it('returns 501 when pipeline is not configured', async () => {
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra' });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/generate/accept',
        body: { sessionId: 's' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(501);
    });
  });

  // -----------------------------------------------------------------------
  // Permission management
  // -----------------------------------------------------------------------

  describe('GET /workflows/:id/permissions', () => {
    it('lists permissions for a workflow', async () => {
      const permissionManager = new PermissionManager(storage);
      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        permissionManager,
      });

      seedWorkflow(storage, { id: 'wf-1' });

      // Grant a permission directly through storage
      storage._permissions.push({
        id: 'grant-1',
        userId: 'user-1',
        workflowId: 'wf-1',
        permission: 'execute',
        grantedBy: 'admin',
        createdAt: '2025-01-01T00:00:00.000Z',
      });

      const req = makeReq({
        method: 'GET',
        path: '/vertebra/workflows/wf-1/permissions',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { data: PermissionGrant[]; workflowId: string };
      expect(body.workflowId).toBe('wf-1');
      expect(body.data).toHaveLength(1);
      expect(body.data[0]!.permission).toBe('execute');
    });

    it('returns 404 for missing workflow', async () => {
      const permissionManager = new PermissionManager(storage);
      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        permissionManager,
      });

      const req = makeReq({
        method: 'GET',
        path: '/vertebra/workflows/nope/permissions',
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
    });

    it('returns 501 when permission manager is not configured', async () => {
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra' });
      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({
        method: 'GET',
        path: '/vertebra/workflows/wf-1/permissions',
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(501);
    });
  });

  describe('POST /workflows/:id/permissions/grant', () => {
    it('grants a permission', async () => {
      const permissionManager = new PermissionManager(storage);
      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        permissionManager,
      });

      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/wf-1/permissions/grant',
        body: { userId: 'user-1', permission: 'execute', grantedBy: 'admin' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(201);
      const body = res._body as PermissionGrant;
      expect(body.userId).toBe('user-1');
      expect(body.permission).toBe('execute');
      expect(body.workflowId).toBe('wf-1');
      expect(body.grantedBy).toBe('admin');

      // Verify it was persisted
      expect(storage._permissions).toHaveLength(1);
    });

    it('returns 404 for missing workflow', async () => {
      const permissionManager = new PermissionManager(storage);
      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        permissionManager,
      });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/nope/permissions/grant',
        body: { userId: 'u', permission: 'execute', grantedBy: 'admin' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
    });

    it('returns 400 for missing userId', async () => {
      const permissionManager = new PermissionManager(storage);
      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        permissionManager,
      });

      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/wf-1/permissions/grant',
        body: { permission: 'execute', grantedBy: 'admin' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('userId');
    });

    it('returns 400 for missing permission', async () => {
      const permissionManager = new PermissionManager(storage);
      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        permissionManager,
      });

      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/wf-1/permissions/grant',
        body: { userId: 'user-1', grantedBy: 'admin' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('permission');
    });

    it('returns 400 for missing grantedBy', async () => {
      const permissionManager = new PermissionManager(storage);
      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        permissionManager,
      });

      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/wf-1/permissions/grant',
        body: { userId: 'user-1', permission: 'execute' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('grantedBy');
    });

    it('returns 501 when permission manager is not configured', async () => {
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra' });
      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/wf-1/permissions/grant',
        body: { userId: 'u', permission: 'execute', grantedBy: 'admin' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(501);
    });
  });

  describe('POST /workflows/:id/permissions/revoke', () => {
    it('revokes a permission', async () => {
      const permissionManager = new PermissionManager(storage);
      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        permissionManager,
      });

      seedWorkflow(storage, { id: 'wf-1' });

      // First grant
      storage._permissions.push({
        id: 'g-1',
        userId: 'user-1',
        workflowId: 'wf-1',
        permission: 'execute',
        grantedBy: 'admin',
        createdAt: '2025-01-01T00:00:00.000Z',
      });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/wf-1/permissions/revoke',
        body: { userId: 'user-1', permission: 'execute' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { revoked: boolean; userId: string; permission: string };
      expect(body.revoked).toBe(true);
      expect(body.userId).toBe('user-1');
      expect(body.permission).toBe('execute');

      // Verify it was removed
      expect(storage._permissions).toHaveLength(0);
    });

    it('returns 404 for missing workflow', async () => {
      const permissionManager = new PermissionManager(storage);
      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        permissionManager,
      });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/nope/permissions/revoke',
        body: { userId: 'u', permission: 'execute' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
    });

    it('returns 400 for missing userId', async () => {
      const permissionManager = new PermissionManager(storage);
      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        permissionManager,
      });

      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/wf-1/permissions/revoke',
        body: { permission: 'execute' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
    });

    it('returns 400 for missing permission', async () => {
      const permissionManager = new PermissionManager(storage);
      const router = new WorkflowAPIRouter({
        storage,
        basePath: '/vertebra',
        permissionManager,
      });

      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/wf-1/permissions/revoke',
        body: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
    });
  });

  // -----------------------------------------------------------------------
  // GET /workflows/:id/executions
  // -----------------------------------------------------------------------

  describe('GET /workflows/:id/executions', () => {
    it('lists executions for a specific workflow', async () => {
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra' });

      seedWorkflow(storage, { id: 'wf-1' });
      seedExecution(storage, { id: 'exec-1', workflowId: 'wf-1' });
      seedExecution(storage, { id: 'exec-2', workflowId: 'wf-1' });
      seedExecution(storage, { id: 'exec-3', workflowId: 'wf-2' });

      const req = makeReq({
        method: 'GET',
        path: '/vertebra/workflows/wf-1/executions',
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { data: Execution[]; total: number; workflowId: string };
      expect(body.data).toHaveLength(2);
      expect(body.total).toBe(2);
      expect(body.workflowId).toBe('wf-1');
    });

    it('paginates workflow executions', async () => {
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra' });

      seedWorkflow(storage, { id: 'wf-1' });
      seedExecution(storage, { id: 'exec-1', workflowId: 'wf-1' });
      seedExecution(storage, { id: 'exec-2', workflowId: 'wf-1' });
      seedExecution(storage, { id: 'exec-3', workflowId: 'wf-1' });

      const req = makeReq({
        method: 'GET',
        path: '/vertebra/workflows/wf-1/executions',
        query: { limit: '1', offset: '1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { data: Execution[]; total: number; limit: number; offset: number };
      expect(body.data).toHaveLength(1);
      expect(body.total).toBe(3);
      expect(body.limit).toBe(1);
      expect(body.offset).toBe(1);
    });

    it('returns 404 for missing workflow', async () => {
      const router = new WorkflowAPIRouter({ storage, basePath: '/vertebra' });

      const req = makeReq({
        method: 'GET',
        path: '/vertebra/workflows/nope/executions',
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
    });
  });

  // -----------------------------------------------------------------------
  // Error handling
  // -----------------------------------------------------------------------

  describe('error handling', () => {
    it('returns 500 when handler throws', async () => {
      const badStorage = createMockStorage();
      badStorage.getWorkflow = async () => {
        throw new Error('DB error');
      };

      const permissionManager = new PermissionManager(badStorage);
      const router = new WorkflowAPIRouter({
        storage: badStorage,
        basePath: '/vertebra',
        permissionManager,
      });

      const req = makeReq({
        method: 'GET',
        path: '/vertebra/workflows/wf-1/permissions',
        query: { userId: 'u' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(500);
      expect((res._body as { error: string }).error).toContain('DB error');
    });
  });
});
