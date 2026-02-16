/**
 * Tests for VertebraRouter — REST API router and framework adapters.
 *
 * Covers:
 * - Route matching (correct handler for each path/method)
 * - CRUD operations (create, list, get, update, delete workflows)
 * - Execution endpoints
 * - Pagination
 * - Error responses (404 for missing, 400 for invalid input)
 * - Express adapter wrapping
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { VertebraRouter } from '../router/router.js';
import { createExpressMiddleware } from '../router/adapters.js';
import type { StorageAdapter } from '../storage/interface.js';
import type {
  Workflow,
  Execution,
  ExecutionEvent,
} from '../storage/types.js';
import type { VertebraRequest, VertebraResponse } from '../router/types.js';

// ---------------------------------------------------------------------------
// In-memory mock storage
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

    async grantPermission() {},
    async checkPermission() {
      return false;
    },
    async revokePermission() {},
    async listPermissions() {
      return [];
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
// Helpers — build fake req/res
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

// ---------------------------------------------------------------------------
// Seed a workflow into storage
// ---------------------------------------------------------------------------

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

describe('VertebraRouter', () => {
  let storage: ReturnType<typeof createMockStorage>;
  let router: VertebraRouter;

  beforeEach(() => {
    storage = createMockStorage();
    router = new VertebraRouter({ storage, basePath: '/vertebra' });
  });

  // -----------------------------------------------------------------------
  // Route matching
  // -----------------------------------------------------------------------

  describe('route matching', () => {
    it('returns false for paths not under basePath', async () => {
      const req = makeReq({ path: '/other/route' });
      const res = makeRes();
      const handled = await router.handle(req, res);
      expect(handled).toBe(false);
    });

    it('returns false for unknown routes under basePath', async () => {
      const req = makeReq({ path: '/vertebra/unknown' });
      const res = makeRes();
      const handled = await router.handle(req, res);
      expect(handled).toBe(false);
    });

    it('matches GET /workflows', async () => {
      const req = makeReq({ method: 'GET', path: '/vertebra/workflows' });
      const res = makeRes();
      const handled = await router.handle(req, res);
      expect(handled).toBe(true);
      expect(res._status).toBe(200);
    });

    it('matches POST /workflows', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows',
        body: {
          name: 'My Workflow',
          userId: 'u1',
          definition: { name: 'w', version: '1', trigger: { type: 'manual' }, steps: [] },
        },
      });
      const res = makeRes();
      const handled = await router.handle(req, res);
      expect(handled).toBe(true);
      expect(res._status).toBe(201);
    });

    it('matches GET /workflows/:id', async () => {
      seedWorkflow(storage, { id: 'wf-abc' });
      const req = makeReq({ method: 'GET', path: '/vertebra/workflows/wf-abc' });
      const res = makeRes();
      const handled = await router.handle(req, res);
      expect(handled).toBe(true);
      expect(res._status).toBe(200);
    });

    it('matches PATCH /workflows/:id', async () => {
      seedWorkflow(storage, { id: 'wf-abc' });
      const req = makeReq({
        method: 'PATCH',
        path: '/vertebra/workflows/wf-abc',
        body: { status: 'active' },
      });
      const res = makeRes();
      const handled = await router.handle(req, res);
      expect(handled).toBe(true);
      expect(res._status).toBe(200);
    });

    it('matches DELETE /workflows/:id', async () => {
      seedWorkflow(storage, { id: 'wf-abc' });
      const req = makeReq({ method: 'DELETE', path: '/vertebra/workflows/wf-abc' });
      const res = makeRes();
      const handled = await router.handle(req, res);
      expect(handled).toBe(true);
      expect(res._status).toBe(200);
    });

    it('matches GET /executions', async () => {
      const req = makeReq({ method: 'GET', path: '/vertebra/executions' });
      const res = makeRes();
      const handled = await router.handle(req, res);
      expect(handled).toBe(true);
      expect(res._status).toBe(200);
    });

    it('matches GET /executions/:id', async () => {
      seedExecution(storage, { id: 'exec-abc' });
      const req = makeReq({ method: 'GET', path: '/vertebra/executions/exec-abc' });
      const res = makeRes();
      const handled = await router.handle(req, res);
      expect(handled).toBe(true);
      expect(res._status).toBe(200);
    });
  });

  // -----------------------------------------------------------------------
  // POST /workflows — create
  // -----------------------------------------------------------------------

  describe('POST /workflows', () => {
    it('creates a workflow and returns 201', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows',
        body: {
          name: 'New Workflow',
          userId: 'user-1',
          description: 'A description',
          definition: { name: 'test', version: '1', trigger: { type: 'manual' }, steps: [] },
        },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(201);
      const body = res._body as Workflow;
      expect(body.name).toBe('New Workflow');
      expect(body.userId).toBe('user-1');
      expect(body.status).toBe('draft');
      expect(body.id).toBeDefined();

      // Verify it was persisted
      const stored = await storage.getWorkflow(body.id);
      expect(stored).not.toBeNull();
      expect(stored!.name).toBe('New Workflow');
    });

    it('accepts definition as a JSON string', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows',
        body: {
          name: 'W',
          userId: 'u1',
          definition: '{"name":"t","version":"1","trigger":{"type":"manual"},"steps":[]}',
        },
      });
      const res = makeRes();
      await router.handle(req, res);
      expect(res._status).toBe(201);
    });

    it('returns 400 for missing name', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows',
        body: { userId: 'u1', definition: {} },
      });
      const res = makeRes();
      await router.handle(req, res);
      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('name');
    });

    it('returns 400 for missing userId', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows',
        body: { name: 'W', definition: {} },
      });
      const res = makeRes();
      await router.handle(req, res);
      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('userId');
    });

    it('returns 400 for missing definition', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows',
        body: { name: 'W', userId: 'u1' },
      });
      const res = makeRes();
      await router.handle(req, res);
      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('definition');
    });

    it('returns 400 for invalid JSON string definition', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows',
        body: { name: 'W', userId: 'u1', definition: 'not-json' },
      });
      const res = makeRes();
      await router.handle(req, res);
      expect(res._status).toBe(400);
    });

    it('returns 400 for null body', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows',
        body: null,
      });
      const res = makeRes();
      await router.handle(req, res);
      expect(res._status).toBe(400);
    });
  });

  // -----------------------------------------------------------------------
  // GET /workflows — list
  // -----------------------------------------------------------------------

  describe('GET /workflows', () => {
    it('returns empty array when no workflows exist', async () => {
      const req = makeReq({ method: 'GET', path: '/vertebra/workflows' });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { data: Workflow[]; total: number };
      expect(body.data).toEqual([]);
      expect(body.total).toBe(0);
    });

    it('returns all workflows', async () => {
      seedWorkflow(storage, { id: 'wf-1', name: 'A' });
      seedWorkflow(storage, { id: 'wf-2', name: 'B' });

      const req = makeReq({ method: 'GET', path: '/vertebra/workflows' });
      const res = makeRes();
      await router.handle(req, res);

      const body = res._body as { data: Workflow[]; total: number };
      expect(body.data).toHaveLength(2);
      expect(body.total).toBe(2);
    });

    it('paginates with limit and offset', async () => {
      seedWorkflow(storage, { id: 'wf-1', name: 'A' });
      seedWorkflow(storage, { id: 'wf-2', name: 'B' });
      seedWorkflow(storage, { id: 'wf-3', name: 'C' });

      const req = makeReq({
        method: 'GET',
        path: '/vertebra/workflows',
        query: { limit: '1', offset: '1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      const body = res._body as { data: Workflow[]; total: number; limit: number; offset: number };
      expect(body.data).toHaveLength(1);
      expect(body.total).toBe(3);
      expect(body.limit).toBe(1);
      expect(body.offset).toBe(1);
    });
  });

  // -----------------------------------------------------------------------
  // GET /workflows/:id — detail
  // -----------------------------------------------------------------------

  describe('GET /workflows/:id', () => {
    it('returns the workflow', async () => {
      seedWorkflow(storage, { id: 'wf-1', name: 'My Workflow' });

      const req = makeReq({ method: 'GET', path: '/vertebra/workflows/wf-1' });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      expect((res._body as Workflow).name).toBe('My Workflow');
    });

    it('returns 404 for missing workflow', async () => {
      const req = makeReq({ method: 'GET', path: '/vertebra/workflows/nope' });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
      expect((res._body as { error: string }).error).toContain('not found');
    });
  });

  // -----------------------------------------------------------------------
  // PATCH /workflows/:id — update
  // -----------------------------------------------------------------------

  describe('PATCH /workflows/:id', () => {
    it('updates workflow status', async () => {
      seedWorkflow(storage, { id: 'wf-1', status: 'draft' });

      const req = makeReq({
        method: 'PATCH',
        path: '/vertebra/workflows/wf-1',
        body: { status: 'active' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      expect((res._body as Workflow).status).toBe('active');
    });

    it('updates workflow name and description', async () => {
      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({
        method: 'PATCH',
        path: '/vertebra/workflows/wf-1',
        body: { name: 'Updated', description: 'New desc' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      expect((res._body as Workflow).name).toBe('Updated');
      expect((res._body as Workflow).description).toBe('New desc');
    });

    it('returns 400 for invalid status', async () => {
      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({
        method: 'PATCH',
        path: '/vertebra/workflows/wf-1',
        body: { status: 'bogus' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('Invalid status');
    });

    it('returns 404 for missing workflow', async () => {
      const req = makeReq({
        method: 'PATCH',
        path: '/vertebra/workflows/nope',
        body: { status: 'active' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
    });

    it('returns 400 for null body', async () => {
      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({
        method: 'PATCH',
        path: '/vertebra/workflows/wf-1',
        body: null,
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
    });
  });

  // -----------------------------------------------------------------------
  // DELETE /workflows/:id
  // -----------------------------------------------------------------------

  describe('DELETE /workflows/:id', () => {
    it('deletes the workflow', async () => {
      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({ method: 'DELETE', path: '/vertebra/workflows/wf-1' });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      expect((res._body as { deleted: boolean }).deleted).toBe(true);

      const gone = await storage.getWorkflow('wf-1');
      expect(gone).toBeNull();
    });

    it('returns 404 for missing workflow', async () => {
      const req = makeReq({ method: 'DELETE', path: '/vertebra/workflows/nope' });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
    });
  });

  // -----------------------------------------------------------------------
  // POST /workflows/:id/execute
  // -----------------------------------------------------------------------

  describe('POST /workflows/:id/execute', () => {
    it('returns 501 when no executor is configured', async () => {
      seedWorkflow(storage, { id: 'wf-1' });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/wf-1/execute',
        body: {},
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(501);
      expect((res._body as { error: string }).error).toContain('not configured');
    });

    it('returns 404 for missing workflow', async () => {
      // Create router with a mock executor
      const mockExecutor = {
        execute: async () => ({}),
        recover: async () => ({}),
      } as never;
      const routerWithExec = new VertebraRouter({
        storage,
        executor: mockExecutor,
        basePath: '/vertebra',
      });

      const req = makeReq({
        method: 'POST',
        path: '/vertebra/workflows/nope/execute',
        body: {},
      });
      const res = makeRes();
      await routerWithExec.handle(req, res);

      expect(res._status).toBe(404);
    });
  });

  // -----------------------------------------------------------------------
  // GET /executions — list
  // -----------------------------------------------------------------------

  describe('GET /executions', () => {
    it('returns empty list', async () => {
      const req = makeReq({ method: 'GET', path: '/vertebra/executions' });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { data: Execution[]; total: number };
      expect(body.data).toEqual([]);
      expect(body.total).toBe(0);
    });

    it('returns executions for a workflowId', async () => {
      seedExecution(storage, { id: 'e1', workflowId: 'wf-1' });
      seedExecution(storage, { id: 'e2', workflowId: 'wf-2' });

      const req = makeReq({
        method: 'GET',
        path: '/vertebra/executions',
        query: { workflowId: 'wf-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      const body = res._body as { data: Execution[]; total: number };
      expect(body.data).toHaveLength(1);
      expect(body.data[0]!.workflowId).toBe('wf-1');
    });

    it('paginates executions', async () => {
      seedExecution(storage, { id: 'e1', workflowId: 'wf-1' });
      seedExecution(storage, { id: 'e2', workflowId: 'wf-1' });
      seedExecution(storage, { id: 'e3', workflowId: 'wf-1' });

      const req = makeReq({
        method: 'GET',
        path: '/vertebra/executions',
        query: { workflowId: 'wf-1', limit: '2', offset: '1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      const body = res._body as { data: Execution[]; total: number; limit: number; offset: number };
      expect(body.data).toHaveLength(2);
      expect(body.total).toBe(3);
      expect(body.offset).toBe(1);
    });
  });

  // -----------------------------------------------------------------------
  // GET /executions/:id — detail
  // -----------------------------------------------------------------------

  describe('GET /executions/:id', () => {
    it('returns execution with events', async () => {
      seedExecution(storage, { id: 'exec-1', workflowId: 'wf-1' });
      storage._events.push({
        id: 'ev-1',
        executionId: 'exec-1',
        type: 'step_started',
        payload: '{}',
        timestamp: '2025-01-01T00:00:00.000Z',
      });

      const req = makeReq({ method: 'GET', path: '/vertebra/executions/exec-1' });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as Execution & { events: ExecutionEvent[] };
      expect(body.id).toBe('exec-1');
      expect(body.events).toHaveLength(1);
      expect(body.events[0]!.type).toBe('step_started');
    });

    it('returns 404 for missing execution', async () => {
      const req = makeReq({ method: 'GET', path: '/vertebra/executions/nope' });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
      expect((res._body as { error: string }).error).toContain('not found');
    });
  });

  // -----------------------------------------------------------------------
  // Error handling
  // -----------------------------------------------------------------------

  describe('error handling', () => {
    it('returns 500 when storage throws', async () => {
      const badStorage = createMockStorage();
      badStorage.listWorkflows = async () => {
        throw new Error('DB connection lost');
      };
      const badRouter = new VertebraRouter({
        storage: badStorage,
        basePath: '/vertebra',
      });

      const req = makeReq({ method: 'GET', path: '/vertebra/workflows' });
      const res = makeRes();
      await badRouter.handle(req, res);

      expect(res._status).toBe(500);
      expect((res._body as { error: string }).error).toContain('DB connection lost');
    });
  });

  // -----------------------------------------------------------------------
  // Custom basePath
  // -----------------------------------------------------------------------

  describe('custom basePath', () => {
    it('works with a custom basePath', async () => {
      const customRouter = new VertebraRouter({
        storage,
        basePath: '/api/v1',
      });

      const req = makeReq({ method: 'GET', path: '/api/v1/workflows' });
      const res = makeRes();
      const handled = await customRouter.handle(req, res);
      expect(handled).toBe(true);
      expect(res._status).toBe(200);
    });

    it('rejects paths not matching custom basePath', async () => {
      const customRouter = new VertebraRouter({
        storage,
        basePath: '/api/v1',
      });

      const req = makeReq({ method: 'GET', path: '/vertebra/workflows' });
      const res = makeRes();
      const handled = await customRouter.handle(req, res);
      expect(handled).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // Express adapter
  // -----------------------------------------------------------------------

  describe('createExpressMiddleware', () => {
    it('adapts Express-like req/res and handles matching routes', async () => {
      seedWorkflow(storage, { id: 'wf-1', name: 'Adapted' });

      const middleware = createExpressMiddleware({
        storage,
        basePath: '/vertebra',
      });

      let jsonBody: unknown;
      let statusCode: number | undefined;

      const fakeReq = {
        method: 'GET',
        path: '/vertebra/workflows/wf-1',
        originalUrl: '/vertebra/workflows/wf-1',
        params: {},
        query: {},
        body: null,
        headers: {},
      };
      const fakeRes = {
        status(code: number) {
          statusCode = code;
          return fakeRes;
        },
        json(data: unknown) {
          jsonBody = data;
        },
        send(_data: string) {},
      };
      const nextCalled = { value: false };
      const next = () => {
        nextCalled.value = true;
      };

      middleware(fakeReq, fakeRes, next);

      // Wait for the async handler to complete
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(statusCode).toBe(200);
      expect((jsonBody as Workflow).name).toBe('Adapted');
      expect(nextCalled.value).toBe(false);
    });

    it('calls next() for non-matching routes', async () => {
      const middleware = createExpressMiddleware({
        storage,
        basePath: '/vertebra',
      });

      const fakeReq = {
        method: 'GET',
        path: '/other/route',
        originalUrl: '/other/route',
        params: {},
        query: {},
        body: null,
        headers: {},
      };
      const fakeRes = {
        status() { return fakeRes; },
        json() {},
        send() {},
      };
      const nextCalled = { value: false };
      const next = () => {
        nextCalled.value = true;
      };

      middleware(fakeReq, fakeRes, next);

      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(nextCalled.value).toBe(true);
    });
  });
});
