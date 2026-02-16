/**
 * Conformance test suite — runs the full conformance suite against a mock
 * SDKAdapter implementation to verify the test infrastructure itself works
 * and to serve as a reference for SDK implementors.
 */

import { describe, it, expect } from 'vitest';
import { ConformanceTestRunner } from '../test-runner.js';
import type { SDKAdapter, PaginatedResponse } from '../types.js';
import { SDKError } from '../types.js';
import type {
  WorkflowResource,
  ExecutionResource,
  ExecutionEventResource,
} from '@vertebra/core';

// ---------------------------------------------------------------------------
// In-memory mock adapter
// ---------------------------------------------------------------------------

function createMockAdapter(): SDKAdapter {
  const workflows = new Map<string, WorkflowResource>();
  const executions = new Map<
    string,
    ExecutionResource & { events: ExecutionEventResource[] }
  >();
  const permissions = new Map<string, Array<{ userId: string; permission: string; grantedBy: string }>>();
  const sessions = new Map<string, { description: unknown; state: unknown }>();

  let idCounter = 0;
  const nextId = (prefix: string) => `${prefix}-${++idCounter}`;

  return {
    // -- Workflow CRUD --

    async createWorkflow(params) {
      if (!params.name || params.definition === undefined || params.definition === null) {
        throw new SDKError('Validation failed', 400, {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'name and definition are required',
          },
        });
      }

      const now = new Date().toISOString();
      const wf: WorkflowResource = {
        id: nextId('wf'),
        userId: params.userId,
        name: params.name,
        description: params.description ?? '',
        definition: JSON.stringify(params.definition),
        status: 'draft',
        createdAt: now,
        updatedAt: now,
      };
      workflows.set(wf.id, wf);
      return wf;
    },

    async listWorkflows(params?) {
      const limit = params?.limit ?? 20;
      const offset = params?.offset ?? 0;
      let items = Array.from(workflows.values());
      if (params?.userId) {
        items = items.filter((w) => w.userId === params.userId);
      }
      return {
        data: items.slice(offset, offset + limit),
        total: items.length,
        limit,
        offset,
      };
    },

    async getWorkflow(id) {
      const wf = workflows.get(id);
      if (!wf) {
        throw new SDKError('Not found', 404, {
          error: { code: 'NOT_FOUND', message: `Workflow ${id} not found` },
        });
      }
      return wf;
    },

    async updateWorkflow(id, params) {
      const wf = workflows.get(id);
      if (!wf) {
        throw new SDKError('Not found', 404, {
          error: { code: 'NOT_FOUND', message: `Workflow ${id} not found` },
        });
      }
      if (params.name !== undefined) wf.name = params.name;
      if (params.description !== undefined) wf.description = params.description;
      if (params.definition !== undefined) {
        wf.definition = JSON.stringify(params.definition);
      }
      if (params.status !== undefined) wf.status = params.status;
      wf.updatedAt = new Date().toISOString();
      return wf;
    },

    async deleteWorkflow(id) {
      const wf = workflows.get(id);
      if (!wf) {
        throw new SDKError('Not found', 404, {
          error: { code: 'NOT_FOUND', message: `Workflow ${id} not found` },
        });
      }
      workflows.delete(id);
      return { deleted: true, id };
    },

    // -- Execution --

    async executeWorkflow(id, params?) {
      const wf = workflows.get(id);
      if (!wf) {
        throw new SDKError('Not found', 404, {
          error: { code: 'NOT_FOUND', message: `Workflow ${id} not found` },
        });
      }
      const now = new Date().toISOString();
      const exec: ExecutionResource & { events: ExecutionEventResource[] } = {
        id: nextId('exec'),
        workflowId: id,
        status: 'completed',
        triggerData: params?.triggerData ?? {},
        result: { ok: true },
        startedAt: now,
        completedAt: now,
        events: [
          {
            id: nextId('evt'),
            executionId: '', // patched below
            type: 'step_completed',
            stepId: 'step-1',
            data: {},
            timestamp: now,
          },
        ],
      };
      exec.events[0].executionId = exec.id;
      executions.set(exec.id, exec);
      // Return without events for the execute response
      const { events: _events, ...resource } = exec;
      return resource;
    },

    async listExecutions(params?) {
      const limit = params?.limit ?? 20;
      const offset = params?.offset ?? 0;
      let items = Array.from(executions.values()).map(({ events: _e, ...r }) => r);
      if (params?.workflowId) {
        items = items.filter((e) => e.workflowId === params.workflowId);
      }
      return {
        data: items.slice(offset, offset + limit),
        total: items.length,
        limit,
        offset,
      };
    },

    async getExecution(id) {
      const exec = executions.get(id);
      if (!exec) {
        throw new SDKError('Not found', 404, {
          error: { code: 'NOT_FOUND', message: `Execution ${id} not found` },
        });
      }
      return exec;
    },

    // -- LLM generation --

    async generateWorkflow(params) {
      if (!params.description) {
        throw new SDKError('Validation failed', 400, {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'description is required',
          },
        });
      }
      const sessionId = params.sessionId ?? nextId('session');
      const desc = { text: params.description, steps: [] };
      const state = { phase: 'generated' };
      sessions.set(sessionId, { description: desc, state });
      return { sessionId, description: desc, state };
    },

    async refineWorkflow(params) {
      const session = sessions.get(params.sessionId);
      if (!session) {
        throw new SDKError('Not found', 404, {
          error: {
            code: 'NOT_FOUND',
            message: `Session ${params.sessionId} not found`,
          },
        });
      }
      const desc = { ...(session.description as Record<string, unknown>), feedback: params.feedback };
      const state = { phase: 'refined' };
      sessions.set(params.sessionId, { description: desc, state });
      return { sessionId: params.sessionId, description: desc, state };
    },

    async acceptDescription(params) {
      const session = sessions.get(params.sessionId);
      if (!session) {
        throw new SDKError('Not found', 404, {
          error: {
            code: 'NOT_FOUND',
            message: `Session ${params.sessionId} not found`,
          },
        });
      }
      return {
        sessionId: params.sessionId,
        wdl: { version: '1.0', steps: [] },
        description: session.description,
        state: { phase: 'accepted' },
        validation: { valid: true },
      };
    },

    // -- Permissions --

    async listPermissions(workflowId, params?) {
      const perms = permissions.get(workflowId) ?? [];
      let filtered = perms;
      if (params?.userId) {
        filtered = perms.filter((p) => p.userId === params.userId);
      }
      return { data: filtered, workflowId };
    },

    async grantPermission(workflowId, params) {
      const perms = permissions.get(workflowId) ?? [];
      const grant = {
        userId: params.userId,
        permission: params.permission,
        grantedBy: params.grantedBy,
      };
      perms.push(grant);
      permissions.set(workflowId, perms);
      return grant;
    },

    async revokePermission(workflowId, params) {
      const perms = permissions.get(workflowId) ?? [];
      const updated = perms.filter(
        (p) => !(p.userId === params.userId && p.permission === params.permission),
      );
      permissions.set(workflowId, updated);
      return {
        revoked: true,
        userId: params.userId,
        workflowId,
        permission: params.permission,
      };
    },

    // -- Integration hub --

    async healthCheck() {
      return { status: 'ok', timestamp: new Date().toISOString() };
    },

    async listIntegrations() {
      return {
        data: [
          {
            name: 'slack',
            displayName: 'Slack',
            description: 'Slack messaging integration',
            authType: 'oauth2',
            scopes: ['chat:write'],
            connected: false,
          },
        ],
      };
    },

    async getIntegration(name) {
      if (name === 'slack') {
        return {
          name: 'slack',
          displayName: 'Slack',
          description: 'Slack messaging integration',
          authType: 'oauth2',
          scopes: ['chat:write'],
          connected: false,
        };
      }
      throw new SDKError('Not found', 404, {
        error: { code: 'NOT_FOUND', message: `Integration ${name} not found` },
      });
    },

    async initiateOAuth(name, params) {
      return {
        authorizationUrl: `https://oauth.example.com/authorize?integration=${name}&user=${params.userId}`,
        state: nextId('oauth-state'),
      };
    },

    async refreshOAuth(name, params) {
      return {
        success: true,
        integrationName: name,
        userId: params.userId,
      };
    },

    async disconnectIntegration(name, params) {
      return {
        success: true,
        integrationName: name,
        userId: params.userId,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Conformance Test Suite', () => {
  const adapter = createMockAdapter();
  const runner = new ConformanceTestRunner(adapter);

  describe('workflow-crud', () => {
    it('all workflow CRUD tests pass', async () => {
      const results = await runner.runCategory('workflow-crud');
      for (const r of results) {
        expect(r.status, `${r.name}: ${r.message ?? ''}`).toBe('pass');
      }
      expect(results.length).toBeGreaterThanOrEqual(6);
    });
  });

  describe('execution', () => {
    it('all execution tests pass', async () => {
      const results = await runner.runCategory('execution');
      for (const r of results) {
        expect(r.status, `${r.name}: ${r.message ?? ''}`).toBe('pass');
      }
      expect(results.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('generation', () => {
    it('all generation tests pass', async () => {
      const results = await runner.runCategory('generation');
      for (const r of results) {
        expect(
          r.status,
          `${r.name}: ${r.message ?? ''}`,
        ).toSatisfy((s: string) => s === 'pass' || s === 'skip');
      }
      expect(results.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('permissions', () => {
    it('all permission tests pass', async () => {
      const results = await runner.runCategory('permissions');
      for (const r of results) {
        expect(r.status, `${r.name}: ${r.message ?? ''}`).toBe('pass');
      }
      expect(results.length).toBeGreaterThanOrEqual(4);
    });
  });

  describe('integrations', () => {
    it('all integration tests pass', async () => {
      const results = await runner.runCategory('integrations');
      for (const r of results) {
        expect(r.status, `${r.name}: ${r.message ?? ''}`).toBe('pass');
      }
      expect(results.length).toBeGreaterThanOrEqual(6);
    });
  });

  describe('error-handling', () => {
    it('all error handling tests pass', async () => {
      const results = await runner.runCategory('error-handling');
      for (const r of results) {
        expect(r.status, `${r.name}: ${r.message ?? ''}`).toBe('pass');
      }
      expect(results.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('full suite', () => {
    it('runs all categories and produces a summary', async () => {
      const freshAdapter = createMockAdapter();
      const freshRunner = new ConformanceTestRunner(freshAdapter);
      const summary = await freshRunner.runAll();

      expect(summary.total).toBeGreaterThanOrEqual(25);
      expect(summary.failed).toBe(0);
      expect(summary.passed + summary.skipped).toBe(summary.total);
      expect(summary.durationMs).toBeGreaterThanOrEqual(0);
      expect(summary.results).toHaveLength(summary.total);
    });
  });
});
