/**
 * Tests for IntegrationHubRouter and APIKeyManager.
 *
 * Covers:
 * - Integration listing with connection status
 * - Integration detail retrieval
 * - OAuth initiation
 * - OAuth callback handling
 * - Token refresh
 * - Disconnect (token removal)
 * - API key authentication
 * - Rate limiting
 * - Health check
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { IntegrationHubRouter } from '../hub/hub-router.js';
import { APIKeyManager } from '../hub/api-key.js';
import { IntegrationRegistry } from '../integrations/registry.js';
import type { VertebraRequest, VertebraResponse } from '../router/types.js';
import type { HubConfig, HubStorage } from '../hub/types.js';
import type { IntegrationToken } from '../storage/types.js';
import type { OAuthHandler } from '../oauth/handler.js';
import type { TokenStore } from '../security/token-store.js';
import { RateLimiter } from '../permissions/rate-limiter.js';

// ---------------------------------------------------------------------------
// Helpers — fake req/res
// ---------------------------------------------------------------------------

function makeReq(overrides: Partial<VertebraRequest> = {}): VertebraRequest {
  return {
    method: 'GET',
    path: '/hub/health',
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
// Mock storage
// ---------------------------------------------------------------------------

function createMockHubStorage(): HubStorage & {
  _tokens: Map<string, IntegrationToken>;
} {
  const tokens = new Map<string, IntegrationToken>();

  return {
    _tokens: tokens,

    async getIntegrationToken(userId: string, provider: string) {
      return tokens.get(`${userId}:${provider}`) ?? null;
    },

    async saveIntegrationToken(token: IntegrationToken) {
      tokens.set(`${token.userId}:${token.provider}`, token);
    },

    async deleteIntegrationToken(userId: string, provider: string) {
      tokens.delete(`${userId}:${provider}`);
    },
  };
}

// ---------------------------------------------------------------------------
// Mock OAuth handler
// ---------------------------------------------------------------------------

function createMockOAuthHandler(): OAuthHandler & {
  _getAuthorizationUrl: ReturnType<typeof vi.fn>;
  _handleCallback: ReturnType<typeof vi.fn>;
  _refreshToken: ReturnType<typeof vi.fn>;
} {
  const getAuthorizationUrl = vi.fn().mockResolvedValue({
    url: 'https://provider.example.com/oauth/authorize?client_id=test&state=test-state',
    state: 'test-state',
  });

  const handleCallback = vi.fn().mockResolvedValue({
    id: 'token-1',
    userId: 'user-1',
    provider: 'github',
    accessToken: 'encrypted-access-token',
    refreshToken: 'encrypted-refresh-token',
    expiresAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  } satisfies IntegrationToken);

  const refreshToken = vi.fn().mockResolvedValue({
    id: 'token-2',
    userId: 'user-1',
    provider: 'github',
    accessToken: 'encrypted-new-access-token',
    refreshToken: 'encrypted-new-refresh-token',
    expiresAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:01:00.000Z',
  } satisfies IntegrationToken);

  return {
    getAuthorizationUrl,
    handleCallback,
    refreshToken,
    _getAuthorizationUrl: getAuthorizationUrl,
    _handleCallback: handleCallback,
    _refreshToken: refreshToken,
  } as unknown as OAuthHandler & {
    _getAuthorizationUrl: ReturnType<typeof vi.fn>;
    _handleCallback: ReturnType<typeof vi.fn>;
    _refreshToken: ReturnType<typeof vi.fn>;
  };
}

// ---------------------------------------------------------------------------
// Mock token store
// ---------------------------------------------------------------------------

function createMockTokenStore(): TokenStore {
  return {} as unknown as TokenStore;
}

// ---------------------------------------------------------------------------
// Test integration setup
// ---------------------------------------------------------------------------

function createTestRegistry(): IntegrationRegistry {
  const registry = new IntegrationRegistry();

  registry.register({
    name: 'github',
    displayName: 'GitHub',
    description: 'GitHub integration for issues, PRs, and repos',
    icon: 'https://github.com/favicon.ico',
    auth: {
      type: 'oauth2',
      config: {
        clientId: 'github-client-id',
        clientSecret: 'github-client-secret',
        authorizationUrl: 'https://github.com/login/oauth/authorize',
        tokenUrl: 'https://github.com/login/oauth/access_token',
        scopes: ['repo', 'user'],
      },
    },
    actions: {
      createIssue: {
        description: 'Create a GitHub issue',
        input: { type: 'object' },
        execute: async () => ({}),
      },
    },
  });

  registry.register({
    name: 'slack',
    displayName: 'Slack',
    description: 'Slack integration for messaging',
    auth: {
      type: 'oauth2',
      config: {
        clientId: 'slack-client-id',
        clientSecret: 'slack-client-secret',
        authorizationUrl: 'https://slack.com/oauth/v2/authorize',
        tokenUrl: 'https://slack.com/api/oauth.v2.access',
        scopes: ['chat:write'],
      },
    },
    actions: {
      sendMessage: {
        description: 'Send a Slack message',
        input: { type: 'object' },
        execute: async () => ({}),
      },
    },
  });

  return registry;
}

// ---------------------------------------------------------------------------
// Create hub config helper
// ---------------------------------------------------------------------------

function createTestConfig(overrides?: Partial<HubConfig>) {
  const storage = createMockHubStorage();
  const oauthHandler = createMockOAuthHandler();
  const tokenStore = createMockTokenStore();
  const registry = createTestRegistry();

  const config: HubConfig = {
    integrationRegistry: registry,
    oauthHandler: oauthHandler as unknown as OAuthHandler,
    tokenStore,
    storage,
    basePath: '/hub',
    ...overrides,
  };

  return { config, storage, oauthHandler, tokenStore, registry };
}

// ===========================================================================
// Tests
// ===========================================================================

describe('IntegrationHubRouter', () => {
  let router: IntegrationHubRouter;
  let storage: ReturnType<typeof createMockHubStorage>;
  let oauthHandler: ReturnType<typeof createMockOAuthHandler>;

  beforeEach(() => {
    const test = createTestConfig();
    router = new IntegrationHubRouter(test.config);
    storage = test.storage;
    oauthHandler = test.oauthHandler;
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
      const req = makeReq({ path: '/hub/unknown' });
      const res = makeRes();
      const handled = await router.handle(req, res);
      expect(handled).toBe(false);
    });
  });

  // -----------------------------------------------------------------------
  // GET /health
  // -----------------------------------------------------------------------

  describe('GET /health', () => {
    it('returns health status', async () => {
      const req = makeReq({ method: 'GET', path: '/hub/health' });
      const res = makeRes();
      const handled = await router.handle(req, res);

      expect(handled).toBe(true);
      expect(res._status).toBe(200);
      const body = res._body as { status: string; timestamp: string };
      expect(body.status).toBe('ok');
      expect(body.timestamp).toBeDefined();
    });
  });

  // -----------------------------------------------------------------------
  // GET /integrations — list
  // -----------------------------------------------------------------------

  describe('GET /integrations', () => {
    it('returns all integrations', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { data: Array<{ name: string; connected: boolean }> };
      expect(body.data).toHaveLength(2);

      const github = body.data.find((i) => i.name === 'github');
      const slack = body.data.find((i) => i.name === 'slack');
      expect(github).toBeDefined();
      expect(slack).toBeDefined();
      expect(github!.connected).toBe(false);
      expect(slack!.connected).toBe(false);
    });

    it('shows connected status when user has a token', async () => {
      // Seed a token for github
      storage._tokens.set('user-1:github', {
        id: 'token-1',
        userId: 'user-1',
        provider: 'github',
        accessToken: 'enc-token',
        refreshToken: null,
        expiresAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      });

      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      const body = res._body as { data: Array<{ name: string; connected: boolean }> };
      const github = body.data.find((i) => i.name === 'github');
      expect(github!.connected).toBe(true);

      const slack = body.data.find((i) => i.name === 'slack');
      expect(slack!.connected).toBe(false);
    });

    it('includes integration metadata', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      const body = res._body as {
        data: Array<{
          name: string;
          displayName: string;
          description: string;
          authType: string;
          scopes: string[];
        }>;
      };
      const github = body.data.find((i) => i.name === 'github')!;
      expect(github.displayName).toBe('GitHub');
      expect(github.description).toBe('GitHub integration for issues, PRs, and repos');
      expect(github.authType).toBe('oauth2');
      expect(github.scopes).toEqual(['repo', 'user']);
    });
  });

  // -----------------------------------------------------------------------
  // GET /integrations/:name — detail
  // -----------------------------------------------------------------------

  describe('GET /integrations/:name', () => {
    it('returns integration details', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations/github',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { name: string; displayName: string };
      expect(body.name).toBe('github');
      expect(body.displayName).toBe('GitHub');
    });

    it('returns 404 for unknown integration', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations/unknown',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
      expect((res._body as { error: string }).error).toContain('not found');
    });
  });

  // -----------------------------------------------------------------------
  // POST /integrations/:name/oauth/initiate
  // -----------------------------------------------------------------------

  describe('POST /integrations/:name/oauth/initiate', () => {
    it('returns authorization URL and state', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/hub/integrations/github/oauth/initiate',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { authorizationUrl: string; state: string };
      expect(body.authorizationUrl).toContain('provider.example.com');
      expect(body.state).toBe('test-state');
    });

    it('calls OAuthHandler.getAuthorizationUrl with correct params', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/hub/integrations/github/oauth/initiate',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(oauthHandler._getAuthorizationUrl).toHaveBeenCalledWith(
        expect.objectContaining({
          clientId: 'github-client-id',
        }),
        'user-1',
        'github',
        { usePKCE: true },
      );
    });

    it('returns 404 for unknown integration', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/hub/integrations/unknown/oauth/initiate',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
    });

    it('returns 400 when userId is missing', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/hub/integrations/github/oauth/initiate',
        query: {},
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('userId');
    });
  });

  // -----------------------------------------------------------------------
  // GET /integrations/:name/oauth/callback
  // -----------------------------------------------------------------------

  describe('GET /integrations/:name/oauth/callback', () => {
    it('exchanges code for token and stores it', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations/github/oauth/callback',
        query: { code: 'auth-code-123', state: 'test-state' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { success: boolean; integrationName: string; userId: string };
      expect(body.success).toBe(true);
      expect(body.integrationName).toBe('github');
      expect(body.userId).toBe('user-1');

      // Verify token was persisted
      const storedToken = storage._tokens.get('user-1:github');
      expect(storedToken).toBeDefined();
      expect(storedToken!.accessToken).toBe('encrypted-access-token');
    });

    it('calls OAuthHandler.handleCallback with correct params', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations/github/oauth/callback',
        query: { code: 'auth-code-123', state: 'test-state' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(oauthHandler._handleCallback).toHaveBeenCalledWith(
        'auth-code-123',
        'test-state',
        expect.objectContaining({ clientId: 'github-client-id' }),
      );
    });

    it('returns 400 when code is missing', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations/github/oauth/callback',
        query: { state: 'test-state' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('Missing code or state');
    });

    it('returns 400 when state is missing', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations/github/oauth/callback',
        query: { code: 'auth-code' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
    });

    it('returns 400 when OAuth error is received', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations/github/oauth/callback',
        query: { error: 'access_denied' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
      const body = res._body as { success: boolean; error: string };
      expect(body.success).toBe(false);
      expect(body.error).toContain('access_denied');
    });

    it('returns 404 for unknown integration', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations/unknown/oauth/callback',
        query: { code: 'code', state: 'state' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
    });

    it('returns 400 when handleCallback throws', async () => {
      oauthHandler._handleCallback.mockRejectedValueOnce(
        new Error('Invalid or expired OAuth state parameter'),
      );

      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations/github/oauth/callback',
        query: { code: 'bad-code', state: 'bad-state' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
      const body = res._body as { success: boolean; error: string };
      expect(body.success).toBe(false);
      expect(body.error).toContain('Invalid or expired');
    });
  });

  // -----------------------------------------------------------------------
  // POST /integrations/:name/oauth/refresh
  // -----------------------------------------------------------------------

  describe('POST /integrations/:name/oauth/refresh', () => {
    it('refreshes the token and saves it', async () => {
      // Seed an existing token
      storage._tokens.set('user-1:github', {
        id: 'token-1',
        userId: 'user-1',
        provider: 'github',
        accessToken: 'old-encrypted',
        refreshToken: 'old-refresh',
        expiresAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      });

      const req = makeReq({
        method: 'POST',
        path: '/hub/integrations/github/oauth/refresh',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { success: boolean; integrationName: string };
      expect(body.success).toBe(true);
      expect(body.integrationName).toBe('github');

      // Verify the updated token was stored
      const updatedToken = storage._tokens.get('user-1:github');
      expect(updatedToken!.accessToken).toBe('encrypted-new-access-token');
    });

    it('returns 404 when no token exists', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/hub/integrations/github/oauth/refresh',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
      expect((res._body as { error: string }).error).toContain('No token found');
    });

    it('returns 400 when userId is missing', async () => {
      const req = makeReq({
        method: 'POST',
        path: '/hub/integrations/github/oauth/refresh',
        query: {},
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
    });

    it('returns 400 when refresh fails', async () => {
      storage._tokens.set('user-1:github', {
        id: 'token-1',
        userId: 'user-1',
        provider: 'github',
        accessToken: 'enc',
        refreshToken: null,
        expiresAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      });

      oauthHandler._refreshToken.mockRejectedValueOnce(
        new Error('Cannot refresh token: no refresh_token available'),
      );

      const req = makeReq({
        method: 'POST',
        path: '/hub/integrations/github/oauth/refresh',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
      expect((res._body as { error: string }).error).toContain('no refresh_token');
    });
  });

  // -----------------------------------------------------------------------
  // DELETE /integrations/:name/disconnect
  // -----------------------------------------------------------------------

  describe('DELETE /integrations/:name/disconnect', () => {
    it('removes the stored token', async () => {
      storage._tokens.set('user-1:github', {
        id: 'token-1',
        userId: 'user-1',
        provider: 'github',
        accessToken: 'enc',
        refreshToken: null,
        expiresAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      });

      const req = makeReq({
        method: 'DELETE',
        path: '/hub/integrations/github/disconnect',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      const body = res._body as { success: boolean; integrationName: string };
      expect(body.success).toBe(true);
      expect(body.integrationName).toBe('github');

      const token = storage._tokens.get('user-1:github');
      expect(token).toBeUndefined();
    });

    it('returns 400 when userId is missing', async () => {
      const req = makeReq({
        method: 'DELETE',
        path: '/hub/integrations/github/disconnect',
        query: {},
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(400);
    });

    it('returns 404 for unknown integration', async () => {
      const req = makeReq({
        method: 'DELETE',
        path: '/hub/integrations/unknown/disconnect',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(404);
    });
  });

  // -----------------------------------------------------------------------
  // API key authentication
  // -----------------------------------------------------------------------

  describe('API key authentication', () => {
    let apiKeyManager: APIKeyManager;

    beforeEach(() => {
      apiKeyManager = new APIKeyManager();
      const test = createTestConfig({ apiKeyValidator: apiKeyManager });
      router = new IntegrationHubRouter(test.config);
      storage = test.storage;
      oauthHandler = test.oauthHandler;
    });

    it('rejects requests without Authorization header', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations',
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(401);
      expect((res._body as { error: string }).error).toContain('Authorization');
    });

    it('rejects requests with invalid API key', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations',
        headers: { authorization: 'Bearer invalid-key' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(401);
      expect((res._body as { error: string }).error).toContain('Invalid');
    });

    it('allows requests with valid API key', async () => {
      const key = apiKeyManager.generateKey('user-1', ['read']);

      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations',
        headers: { authorization: `Bearer ${key.key}` },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
    });

    it('sets userId from API key when not in query', async () => {
      const key = apiKeyManager.generateKey('user-from-key', ['read']);

      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations',
        headers: { authorization: `Bearer ${key.key}` },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(200);
      expect(req.query.userId).toBe('user-from-key');
    });

    it('does not require API key for OAuth callback', async () => {
      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations/github/oauth/callback',
        query: { code: 'auth-code', state: 'test-state' },
      });
      const res = makeRes();
      await router.handle(req, res);

      // Should not be 401 — callback is excluded from auth
      expect(res._status).not.toBe(401);
    });

    it('rejects expired API keys', async () => {
      const pastDate = new Date(Date.now() - 1000);
      const key = apiKeyManager.generateKey('user-1', ['read'], pastDate);

      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations',
        headers: { authorization: `Bearer ${key.key}` },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(401);
    });
  });

  // -----------------------------------------------------------------------
  // Rate limiting
  // -----------------------------------------------------------------------

  describe('rate limiting', () => {
    it('enforces rate limits and returns 429 when exceeded', async () => {
      const rateLimiter = new RateLimiter({
        defaultConfig: { maxPerHour: 2 },
      });

      const test = createTestConfig({ rateLimiter });
      router = new IntegrationHubRouter(test.config);

      // First two requests should succeed
      for (let i = 0; i < 2; i++) {
        const req = makeReq({
          method: 'GET',
          path: '/hub/health',
          query: { userId: 'user-1' },
        });
        const res = makeRes();
        await router.handle(req, res);
        expect(res._status).toBe(200);
      }

      // Third request should be rate limited
      const req = makeReq({
        method: 'GET',
        path: '/hub/health',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(429);
      expect((res._body as { error: string }).error).toContain('Rate limit');
    });

    it('rate limits per user independently', async () => {
      const rateLimiter = new RateLimiter({
        defaultConfig: { maxPerHour: 1 },
      });

      const test = createTestConfig({ rateLimiter });
      router = new IntegrationHubRouter(test.config);

      // User-1 first request
      const req1 = makeReq({
        method: 'GET',
        path: '/hub/health',
        query: { userId: 'user-1' },
      });
      const res1 = makeRes();
      await router.handle(req1, res1);
      expect(res1._status).toBe(200);

      // User-2 first request (should still succeed)
      const req2 = makeReq({
        method: 'GET',
        path: '/hub/health',
        query: { userId: 'user-2' },
      });
      const res2 = makeRes();
      await router.handle(req2, res2);
      expect(res2._status).toBe(200);

      // User-1 second request (should be rate limited)
      const req3 = makeReq({
        method: 'GET',
        path: '/hub/health',
        query: { userId: 'user-1' },
      });
      const res3 = makeRes();
      await router.handle(req3, res3);
      expect(res3._status).toBe(429);
    });
  });

  // -----------------------------------------------------------------------
  // Error handling
  // -----------------------------------------------------------------------

  describe('error handling', () => {
    it('returns 500 when storage throws', async () => {
      const test = createTestConfig();
      test.storage.getIntegrationToken = async () => {
        throw new Error('Storage failure');
      };
      router = new IntegrationHubRouter(test.config);

      const req = makeReq({
        method: 'GET',
        path: '/hub/integrations',
        query: { userId: 'user-1' },
      });
      const res = makeRes();
      await router.handle(req, res);

      expect(res._status).toBe(500);
      expect((res._body as { error: string }).error).toContain('Storage failure');
    });
  });

  // -----------------------------------------------------------------------
  // Custom basePath
  // -----------------------------------------------------------------------

  describe('custom basePath', () => {
    it('works with a custom basePath', async () => {
      const test = createTestConfig({ basePath: '/api/hub' });
      router = new IntegrationHubRouter(test.config);

      const req = makeReq({ method: 'GET', path: '/api/hub/health' });
      const res = makeRes();
      const handled = await router.handle(req, res);

      expect(handled).toBe(true);
      expect(res._status).toBe(200);
    });

    it('rejects paths not matching custom basePath', async () => {
      const test = createTestConfig({ basePath: '/api/hub' });
      router = new IntegrationHubRouter(test.config);

      const req = makeReq({ method: 'GET', path: '/hub/health' });
      const res = makeRes();
      const handled = await router.handle(req, res);

      expect(handled).toBe(false);
    });
  });
});

// ===========================================================================
// APIKeyManager tests
// ===========================================================================

describe('APIKeyManager', () => {
  let manager: APIKeyManager;

  beforeEach(() => {
    manager = new APIKeyManager();
  });

  it('generates a key with the correct prefix', () => {
    const key = manager.generateKey('user-1', ['read']);
    expect(key.key).toMatch(/^vbr_/);
    expect(key.userId).toBe('user-1');
    expect(key.scopes).toEqual(['read']);
  });

  it('validates a generated key', () => {
    const key = manager.generateKey('user-1', ['read', 'write']);
    const validated = manager.validateKey(key.key);

    expect(validated).not.toBeNull();
    expect(validated!.userId).toBe('user-1');
    expect(validated!.scopes).toEqual(['read', 'write']);
  });

  it('returns null for unknown keys', () => {
    const validated = manager.validateKey('vbr_unknown');
    expect(validated).toBeNull();
  });

  it('revokes a key', () => {
    const key = manager.generateKey('user-1', ['read']);

    const revoked = manager.revokeKey(key.key);
    expect(revoked).toBe(true);

    const validated = manager.validateKey(key.key);
    expect(validated).toBeNull();
  });

  it('returns false when revoking non-existent key', () => {
    const revoked = manager.revokeKey('vbr_nonexistent');
    expect(revoked).toBe(false);
  });

  it('rejects expired keys', () => {
    const pastDate = new Date(Date.now() - 1000);
    const key = manager.generateKey('user-1', ['read'], pastDate);

    const validated = manager.validateKey(key.key);
    expect(validated).toBeNull();
  });

  it('accepts keys with future expiration', () => {
    const futureDate = new Date(Date.now() + 3600_000);
    const key = manager.generateKey('user-1', ['read'], futureDate);

    const validated = manager.validateKey(key.key);
    expect(validated).not.toBeNull();
    expect(validated!.expiresAt).toBeDefined();
  });

  it('generates unique keys', () => {
    const key1 = manager.generateKey('user-1', ['read']);
    const key2 = manager.generateKey('user-1', ['read']);
    expect(key1.key).not.toBe(key2.key);
  });
});
