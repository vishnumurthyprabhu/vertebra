/**
 * Tests for IntegrationActionExecutor.
 *
 * Covers:
 * - Successful integration call execution
 * - Token refresh on 401 authentication error
 * - Retry on transient (5xx) failure
 * - Unknown integration error
 * - Unknown action error
 * - Missing token error
 * - Template resolution in step inputs (via WorkflowExecutor)
 * - Output mapping
 * - No integrationExecutor configured in WorkflowExecutor
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  IntegrationActionExecutor,
  IntegrationExecutionError,
} from '../engine/integration-executor.js';
import type { TokenProvider } from '../engine/integration-executor.js';
import { IntegrationRegistry } from '../integrations/registry.js';
import type {
  IntegrationDefinition,
  IntegrationActionContext,
} from '../integrations/types.js';
import type { IntegrationToken } from '../storage/types.js';
import type { ExecutionContext, StepResult } from '../engine/types.js';
import type { IntegrationCallStep } from '../wdl/types.js';

// ---------------------------------------------------------------------------
// Mock token store (simplified — no real encryption)
// ---------------------------------------------------------------------------

function createMockTokenStore() {
  return {
    decrypt(token: IntegrationToken) {
      return {
        accessToken: token.accessToken, // In tests, store plaintext
        refreshToken: token.refreshToken,
        expiresAt: token.expiresAt ? new Date(token.expiresAt) : null,
      };
    },
    store: vi.fn(),
    isExpired: vi.fn().mockReturnValue(false),
    needsRefresh: vi.fn().mockReturnValue(false),
  };
}

// ---------------------------------------------------------------------------
// Mock token provider
// ---------------------------------------------------------------------------

function createMockTokenProvider(
  tokens: Map<string, IntegrationToken> = new Map(),
): TokenProvider {
  return {
    async getToken(userId: string, provider: string) {
      return tokens.get(`${userId}:${provider}`) ?? null;
    },
    async saveToken(token: IntegrationToken) {
      tokens.set(`${token.userId}:${token.provider}`, token);
    },
  };
}

// ---------------------------------------------------------------------------
// Mock OAuth handler
// ---------------------------------------------------------------------------

function createMockOAuthHandler(refreshedAccessToken = 'refreshed-token') {
  return {
    refreshToken: vi.fn().mockImplementation(async (token: IntegrationToken) => {
      return {
        ...token,
        accessToken: refreshedAccessToken,
        updatedAt: new Date().toISOString(),
      } as IntegrationToken;
    }),
    getAuthorizationUrl: vi.fn(),
    handleCallback: vi.fn(),
  };
}

// ---------------------------------------------------------------------------
// Test integration definition
// ---------------------------------------------------------------------------

function createTestIntegration(
  actionHandler: (input: unknown, ctx: IntegrationActionContext) => Promise<unknown>,
): IntegrationDefinition {
  return {
    name: 'test-service',
    displayName: 'Test Service',
    description: 'A test integration',
    auth: {
      type: 'oauth2' as const,
      config: {
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
        authorizationUrl: 'https://test.example.com/oauth/authorize',
        tokenUrl: 'https://test.example.com/oauth/token',
        scopes: ['read', 'write'],
      },
    },
    actions: {
      'do-thing': {
        description: 'Does a thing',
        input: { type: 'object' },
        execute: actionHandler,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Helper to build a test token
// ---------------------------------------------------------------------------

function createTestToken(userId = 'user-1', provider = 'test-service'): IntegrationToken {
  const now = new Date().toISOString();
  return {
    id: 'token-1',
    userId,
    provider,
    accessToken: 'test-access-token',
    refreshToken: 'test-refresh-token',
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    createdAt: now,
    updatedAt: now,
  };
}

// ---------------------------------------------------------------------------
// Helper to build an execution context
// ---------------------------------------------------------------------------

function createTestContext(overrides?: Partial<ExecutionContext>): ExecutionContext {
  return {
    executionId: 'exec-1',
    workflowId: 'wf-1',
    userId: 'user-1',
    trigger: { type: 'manual', data: {} },
    stepOutputs: new Map(),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Helper to build an integration call step
// ---------------------------------------------------------------------------

function createTestStep(overrides?: Partial<IntegrationCallStep>): IntegrationCallStep {
  return {
    id: 'step-int-1',
    type: 'integration_call',
    integration: 'test-service',
    action: 'do-thing',
    input: { key: 'value' },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('IntegrationActionExecutor', () => {
  let registry: IntegrationRegistry;
  let tokenStore: ReturnType<typeof createMockTokenStore>;
  let tokenProvider: TokenProvider;
  let tokens: Map<string, IntegrationToken>;

  beforeEach(() => {
    registry = new IntegrationRegistry();
    tokenStore = createMockTokenStore();
    tokens = new Map();
    tokenProvider = createMockTokenProvider(tokens);
  });

  // -----------------------------------------------------------------------
  // Successful execution
  // -----------------------------------------------------------------------

  describe('successful execution', () => {
    it('executes an integration action and returns the output', async () => {
      const handler = vi.fn().mockResolvedValue({ result: 'success', data: 42 });
      registry.register(createTestIntegration(handler));
      tokens.set('user-1:test-service', createTestToken());

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
      });

      const step = createTestStep();
      const ctx = createTestContext();
      const result = await executor.execute(step, ctx, { key: 'value' });

      expect(result.status).toBe('completed');
      expect(result.stepId).toBe('step-int-1');
      expect(result.output).toEqual({ result: 'success', data: 42 });

      // Verify handler was called with correct args
      expect(handler).toHaveBeenCalledOnce();
      expect(handler).toHaveBeenCalledWith(
        { key: 'value' },
        expect.objectContaining({
          userId: 'user-1',
          accessToken: 'test-access-token',
          stepId: 'step-int-1',
        }),
      );
    });

    it('maps output variables when step has output mapping', async () => {
      const handler = vi.fn().mockResolvedValue({
        response: { id: 123, name: 'item', nested: { value: 'deep' } },
      });
      registry.register(createTestIntegration(handler));
      tokens.set('user-1:test-service', createTestToken());

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
      });

      const step = createTestStep({
        output: {
          itemId: 'response.id',
          itemName: 'response.name',
          deepVal: 'response.nested.value',
        },
      });

      const result = await executor.execute(step, createTestContext(), {});

      expect(result.status).toBe('completed');
      expect(result.output).toEqual({
        itemId: 123,
        itemName: 'item',
        deepVal: 'deep',
      });
    });
  });

  // -----------------------------------------------------------------------
  // Token refresh on 401
  // -----------------------------------------------------------------------

  describe('token refresh on 401', () => {
    it('refreshes the token and retries on 401 error', async () => {
      let callCount = 0;
      const handler = vi.fn().mockImplementation(async (_input: unknown, ctx: IntegrationActionContext) => {
        callCount++;
        if (callCount === 1) {
          const err = new Error('Unauthorized') as Error & { status: number };
          err.status = 401;
          throw err;
        }
        return { result: 'success', token: ctx.accessToken };
      });

      registry.register(createTestIntegration(handler));
      tokens.set('user-1:test-service', createTestToken());

      const oauthHandler = createMockOAuthHandler('new-access-token');

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
        oauthHandler: oauthHandler as any,
      });

      const result = await executor.execute(
        createTestStep(),
        createTestContext(),
        { key: 'value' },
      );

      expect(result.status).toBe('completed');
      expect(result.output).toEqual({ result: 'success', token: 'new-access-token' });
      expect(oauthHandler.refreshToken).toHaveBeenCalledOnce();
      expect(handler).toHaveBeenCalledTimes(2);
    });

    it('fails when token refresh fails', async () => {
      const handler = vi.fn().mockImplementation(async () => {
        const err = new Error('Unauthorized') as Error & { status: number };
        err.status = 401;
        throw err;
      });

      registry.register(createTestIntegration(handler));
      tokens.set('user-1:test-service', createTestToken());

      const oauthHandler = createMockOAuthHandler();
      oauthHandler.refreshToken.mockRejectedValue(new Error('Refresh failed'));

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
        oauthHandler: oauthHandler as any,
      });

      const result = await executor.execute(
        createTestStep(),
        createTestContext(),
        {},
      );

      expect(result.status).toBe('failed');
      expect(result.error).toContain('Token refresh failed');
      expect(result.error).toContain('Refresh failed');
    });

    it('fails on 401 when no OAuthHandler is configured', async () => {
      const handler = vi.fn().mockImplementation(async () => {
        const err = new Error('Unauthorized') as Error & { status: number };
        err.status = 401;
        throw err;
      });

      registry.register(createTestIntegration(handler));
      tokens.set('user-1:test-service', createTestToken());

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
        // no oauthHandler
      });

      const result = await executor.execute(
        createTestStep(),
        createTestContext(),
        {},
      );

      // 401 is not transient, so it should fail immediately
      expect(result.status).toBe('failed');
      expect(result.error).toContain('test-service.do-thing');
    });
  });

  // -----------------------------------------------------------------------
  // Retry on transient failure
  // -----------------------------------------------------------------------

  describe('retry on transient failure', () => {
    it('retries on 500 error and succeeds on second attempt', async () => {
      let callCount = 0;
      const handler = vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          const err = new Error('Internal Server Error') as Error & { status: number };
          err.status = 500;
          throw err;
        }
        return { result: 'recovered' };
      });

      registry.register(createTestIntegration(handler));
      tokens.set('user-1:test-service', createTestToken());

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
      });

      const result = await executor.execute(
        createTestStep(),
        createTestContext(),
        {},
      );

      expect(result.status).toBe('completed');
      expect(result.output).toEqual({ result: 'recovered' });
      expect(handler).toHaveBeenCalledTimes(2);
    });

    it('fails after exhausting all retries on persistent 503', async () => {
      const handler = vi.fn().mockImplementation(async () => {
        const err = new Error('Service Unavailable') as Error & { status: number };
        err.status = 503;
        throw err;
      });

      registry.register(createTestIntegration(handler));
      tokens.set('user-1:test-service', createTestToken());

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
      });

      const result = await executor.execute(
        createTestStep(),
        createTestContext(),
        {},
      );

      expect(result.status).toBe('failed');
      expect(result.error).toContain('test-service.do-thing');
      // Should have been called MAX_TRANSIENT_RETRIES times (3)
      expect(handler).toHaveBeenCalledTimes(3);
    });

    it('retries on network error codes', async () => {
      let callCount = 0;
      const handler = vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          const err = new Error('Connection refused') as Error & { code: string };
          err.code = 'ECONNREFUSED';
          throw err;
        }
        return { result: 'connected' };
      });

      registry.register(createTestIntegration(handler));
      tokens.set('user-1:test-service', createTestToken());

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
      });

      const result = await executor.execute(
        createTestStep(),
        createTestContext(),
        {},
      );

      expect(result.status).toBe('completed');
      expect(result.output).toEqual({ result: 'connected' });
      expect(handler).toHaveBeenCalledTimes(2);
    });
  });

  // -----------------------------------------------------------------------
  // Unknown integration
  // -----------------------------------------------------------------------

  describe('unknown integration error', () => {
    it('returns failed result for unknown integration', async () => {
      // Registry is empty — no integrations registered

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
      });

      const step = createTestStep({ integration: 'nonexistent' });
      const result = await executor.execute(step, createTestContext(), {});

      expect(result.status).toBe('failed');
      expect(result.error).toContain('Unknown integration');
      expect(result.error).toContain('nonexistent');
    });
  });

  // -----------------------------------------------------------------------
  // Unknown action
  // -----------------------------------------------------------------------

  describe('unknown action error', () => {
    it('returns failed result for unknown action', async () => {
      const handler = vi.fn().mockResolvedValue({});
      registry.register(createTestIntegration(handler));
      tokens.set('user-1:test-service', createTestToken());

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
      });

      const step = createTestStep({ action: 'nonexistent-action' });
      const result = await executor.execute(step, createTestContext(), {});

      expect(result.status).toBe('failed');
      expect(result.error).toContain('Unknown action');
      expect(result.error).toContain('nonexistent-action');
    });
  });

  // -----------------------------------------------------------------------
  // Missing token
  // -----------------------------------------------------------------------

  describe('missing token error', () => {
    it('returns failed result when no token exists for user + integration', async () => {
      const handler = vi.fn().mockResolvedValue({});
      registry.register(createTestIntegration(handler));
      // No token set in tokens map

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
      });

      const result = await executor.execute(
        createTestStep(),
        createTestContext(),
        {},
      );

      expect(result.status).toBe('failed');
      expect(result.error).toContain('No OAuth token found');
      expect(result.error).toContain('user-1');
      expect(result.error).toContain('test-service');
    });

    it('uses "system" as userId when ctx.userId is undefined', async () => {
      const handler = vi.fn().mockResolvedValue({ ok: true });
      registry.register(createTestIntegration(handler));

      // Set token for system user
      tokens.set('system:test-service', createTestToken('system', 'test-service'));

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
      });

      const ctx = createTestContext({ userId: undefined });
      const result = await executor.execute(createTestStep(), ctx, {});

      expect(result.status).toBe('completed');
      expect(handler).toHaveBeenCalledWith(
        {},
        expect.objectContaining({ userId: 'system' }),
      );
    });
  });

  // -----------------------------------------------------------------------
  // IntegrationExecutionError
  // -----------------------------------------------------------------------

  describe('IntegrationExecutionError', () => {
    it('carries structured error information', () => {
      const err = new IntegrationExecutionError({
        message: 'Something went wrong',
        integration: 'github',
        action: 'create-issue',
        retriable: true,
        statusCode: 500,
      });

      expect(err.name).toBe('IntegrationExecutionError');
      expect(err.message).toBe('Something went wrong');
      expect(err.integration).toBe('github');
      expect(err.action).toBe('create-issue');
      expect(err.retriable).toBe(true);
      expect(err.statusCode).toBe(500);
    });

    it('defaults retriable to false', () => {
      const err = new IntegrationExecutionError({
        message: 'Bad request',
        integration: 'slack',
        action: 'send-message',
      });

      expect(err.retriable).toBe(false);
      expect(err.statusCode).toBeUndefined();
    });
  });

  // -----------------------------------------------------------------------
  // Non-retriable errors fail immediately
  // -----------------------------------------------------------------------

  describe('non-retriable errors', () => {
    it('fails immediately on 400 error without retrying', async () => {
      const handler = vi.fn().mockImplementation(async () => {
        const err = new Error('Bad Request') as Error & { status: number };
        err.status = 400;
        throw err;
      });

      registry.register(createTestIntegration(handler));
      tokens.set('user-1:test-service', createTestToken());

      const executor = new IntegrationActionExecutor({
        integrationRegistry: registry,
        tokenProvider,
        tokenStore,
      });

      const result = await executor.execute(
        createTestStep(),
        createTestContext(),
        {},
      );

      expect(result.status).toBe('failed');
      // Should only be called once (no retries for 400)
      expect(handler).toHaveBeenCalledTimes(1);
    });
  });
});

// ---------------------------------------------------------------------------
// Integration with WorkflowExecutor (template resolution)
// ---------------------------------------------------------------------------

describe('WorkflowExecutor with IntegrationActionExecutor', () => {
  it('resolves template expressions in integration_call step inputs', async () => {
    // This test verifies the end-to-end flow through WorkflowExecutor
    // Import dynamically to avoid circular dependency issues in test setup
    const { WorkflowExecutor } = await import('../engine/executor.js');
    const { defineAPIs } = await import('../registry/apis.js');

    // Mock storage
    const workflows = new Map();
    const executions = new Map();
    const events: any[] = [];

    const storage = {
      async saveWorkflow(wf: any) { workflows.set(wf.id, wf); },
      async getWorkflow(id: string) { return workflows.get(id) ?? null; },
      async listWorkflows() { return [...workflows.values()]; },
      async updateWorkflowStatus() {},
      async deleteWorkflow() {},
      async createExecution(exec: any) { executions.set(exec.id, exec); },
      async updateExecution(id: string, update: any) {
        const exec = executions.get(id);
        if (exec) Object.assign(exec, update);
      },
      async getExecution(id: string) { return executions.get(id) ?? null; },
      async listExecutions() { return []; },
      async appendEvent(event: any) { events.push(event); },
      async getEvents(executionId: string) { return events.filter((e: any) => e.executionId === executionId); },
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

    const apiRegistry = defineAPIs({});

    // Set up integration
    const capturedInput = { value: null as unknown };
    const integrationHandler = vi.fn().mockImplementation(async (input: any) => {
      capturedInput.value = input;
      return { created: true, input };
    });

    const integrationRegistry = new IntegrationRegistry();
    integrationRegistry.register({
      name: 'my-service',
      displayName: 'My Service',
      description: 'Test',
      auth: {
        type: 'oauth2',
        config: {
          clientId: 'c',
          clientSecret: 's',
          authorizationUrl: 'https://x.com/auth',
          tokenUrl: 'https://x.com/token',
          scopes: [],
        },
      },
      actions: {
        'create-item': {
          description: 'Creates an item',
          input: { type: 'object' },
          execute: integrationHandler,
        },
      },
    });

    const now = new Date().toISOString();
    const tokens = new Map<string, IntegrationToken>();
    tokens.set('user-1:my-service', {
      id: 'tok-1',
      userId: 'user-1',
      provider: 'my-service',
      accessToken: 'my-access-token',
      refreshToken: null,
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
    });

    const tokenStore = {
      decrypt(token: IntegrationToken) {
        return {
          accessToken: token.accessToken,
          refreshToken: token.refreshToken,
          expiresAt: null,
        };
      },
    };

    const tokenProvider: TokenProvider = {
      async getToken(userId, provider) {
        return tokens.get(`${userId}:${provider}`) ?? null;
      },
      async saveToken(token) {
        tokens.set(`${token.userId}:${token.provider}`, token);
      },
    };

    const integrationExecutor = new IntegrationActionExecutor({
      integrationRegistry,
      tokenProvider,
      tokenStore: tokenStore as any,
    });

    // Create workflow with integration_call that uses template expressions
    const wdl = JSON.stringify({
      version: '1',
      id: 'int-wf',
      name: 'Integration Workflow',
      trigger: { type: 'manual' },
      permissions: [],
      integrations: ['my-service'],
      steps: [
        {
          id: 'call-service',
          type: 'integration_call',
          integration: 'my-service',
          action: 'create-item',
          input: {
            name: '{{ trigger.data.item_name }}',
            count: '{{ trigger.data.count }}',
          },
        },
      ],
    });

    await storage.saveWorkflow({
      id: 'int-wf',
      userId: 'user-1',
      name: 'Integration Workflow',
      description: '',
      definition: wdl,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    const executor = new WorkflowExecutor({
      storage: storage as any,
      apiRegistry,
      integrationExecutor,
    });

    const execution = await executor.execute(
      'int-wf',
      { item_name: 'Widget', count: 5 },
      { userId: 'user-1' },
    );

    expect(execution.status).toBe('completed');

    // Verify templates were resolved
    expect(capturedInput.value).toEqual({
      name: 'Widget',
      count: 5,
    });

    const output = JSON.parse(execution.output!);
    expect(output['call-service']).toBeDefined();
    expect(output['call-service'].created).toBe(true);
  });

  it('returns a descriptive error when no integrationExecutor is configured', async () => {
    const { WorkflowExecutor } = await import('../engine/executor.js');
    const { defineAPIs } = await import('../registry/apis.js');

    const workflows = new Map();
    const executions = new Map();
    const events: any[] = [];

    const storage = {
      async saveWorkflow(wf: any) { workflows.set(wf.id, wf); },
      async getWorkflow(id: string) { return workflows.get(id) ?? null; },
      async listWorkflows() { return [...workflows.values()]; },
      async updateWorkflowStatus() {},
      async deleteWorkflow() {},
      async createExecution(exec: any) { executions.set(exec.id, exec); },
      async updateExecution(id: string, update: any) {
        const exec = executions.get(id);
        if (exec) Object.assign(exec, update);
      },
      async getExecution(id: string) { return executions.get(id) ?? null; },
      async listExecutions() { return []; },
      async appendEvent(event: any) { events.push(event); },
      async getEvents(executionId: string) { return events.filter((e: any) => e.executionId === executionId); },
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

    const now = new Date().toISOString();
    const wdl = JSON.stringify({
      version: '1',
      id: 'no-int-executor',
      name: 'No Integration Executor',
      trigger: { type: 'manual' },
      permissions: [],
      integrations: ['some-service'],
      steps: [
        {
          id: 'int-step',
          type: 'integration_call',
          integration: 'some-service',
          action: 'do-stuff',
          input: {},
        },
      ],
    });

    await storage.saveWorkflow({
      id: 'no-int-executor',
      userId: 'user-1',
      name: 'No Integration Executor',
      description: '',
      definition: wdl,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    const executor = new WorkflowExecutor({
      storage: storage as any,
      apiRegistry: defineAPIs({}),
      // No integrationExecutor configured
    });

    const execution = await executor.execute('no-int-executor', {});

    expect(execution.status).toBe('failed');
    expect(execution.error).toContain('IntegrationActionExecutor');
    expect(execution.error).toContain('integrationExecutor');
  });
});
