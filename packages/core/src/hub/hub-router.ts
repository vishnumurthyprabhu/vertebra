/**
 * IntegrationHubRouter — framework-agnostic REST API router for the
 * Vertebra Cloud integration hub.
 *
 * Routes:
 *   GET    /integrations                         — list available integrations
 *   GET    /integrations/:name                   — get integration details
 *   POST   /integrations/:name/oauth/initiate    — start OAuth flow
 *   GET    /integrations/:name/oauth/callback     — handle OAuth callback
 *   POST   /integrations/:name/oauth/refresh     — force token refresh
 *   DELETE /integrations/:name/disconnect         — remove stored tokens
 *   GET    /health                                — hub health check
 *
 * @module
 */

import type {
  VertebraRequest,
  VertebraResponse,
  VertebraHandler,
  RouteDefinition,
} from '../router/types.js';
import type {
  HubConfig,
  HubIntegrationInfo,
  OAuthInitiateResponse,
  OAuthCallbackResult,
} from './types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Match a URL path against a pattern with `:param` segments.
 * Returns the extracted params or `null` on mismatch.
 */
function matchPath(
  pattern: string,
  path: string,
): Record<string, string> | null {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = path.split('/').filter(Boolean);

  if (patternParts.length !== pathParts.length) return null;

  const params: Record<string, string> = {};
  for (let i = 0; i < patternParts.length; i++) {
    const pp = patternParts[i]!;
    const up = pathParts[i]!;
    if (pp.startsWith(':')) {
      params[pp.slice(1)] = decodeURIComponent(up);
    } else if (pp !== up) {
      return null;
    }
  }
  return params;
}

/**
 * Extract the Bearer token from the Authorization header.
 */
function extractBearerToken(
  headers: Record<string, string | string[] | undefined>,
): string | null {
  const auth = headers['authorization'] ?? headers['Authorization'];
  if (!auth) return null;
  const value = Array.isArray(auth) ? auth[0] : auth;
  if (!value || !value.startsWith('Bearer ')) return null;
  return value.slice(7);
}

// ---------------------------------------------------------------------------
// IntegrationHubRouter
// ---------------------------------------------------------------------------

/**
 * Framework-agnostic router for the Vertebra Cloud integration hub.
 *
 * Provides endpoints for listing integrations, initiating OAuth flows,
 * handling callbacks, refreshing tokens, and disconnecting integrations.
 *
 * Includes API key authentication middleware and optional rate limiting.
 *
 * @example
 * ```ts
 * const hubRouter = new IntegrationHubRouter({
 *   integrationRegistry,
 *   oauthHandler,
 *   tokenStore,
 *   storage: hubStorage,
 *   rateLimiter,
 *   apiKeyValidator: apiKeyManager,
 * });
 *
 * // Dispatch a request
 * const handled = await hubRouter.handle(req, res);
 * ```
 */
export class IntegrationHubRouter {
  readonly #config: HubConfig;
  readonly #basePath: string;
  readonly #routes: RouteDefinition[];

  constructor(config: HubConfig) {
    this.#config = config;
    const raw = config.basePath ?? '/hub';
    this.#basePath = raw.endsWith('/') ? raw.slice(0, -1) : raw;

    this.#routes = [
      {
        method: 'GET',
        pattern: '/health',
        handler: this.#healthCheck,
      },
      {
        method: 'GET',
        pattern: '/integrations',
        handler: this.#listIntegrations,
      },
      {
        method: 'GET',
        pattern: '/integrations/:name',
        handler: this.#getIntegration,
      },
      {
        method: 'POST',
        pattern: '/integrations/:name/oauth/initiate',
        handler: this.#oauthInitiate,
      },
      {
        method: 'GET',
        pattern: '/integrations/:name/oauth/callback',
        handler: this.#oauthCallback,
      },
      {
        method: 'POST',
        pattern: '/integrations/:name/oauth/refresh',
        handler: this.#oauthRefresh,
      },
      {
        method: 'DELETE',
        pattern: '/integrations/:name/disconnect',
        handler: this.#disconnect,
      },
    ];
  }

  // -----------------------------------------------------------------------
  // Public dispatch
  // -----------------------------------------------------------------------

  /**
   * Dispatch an incoming request to the matching route handler.
   *
   * @returns `true` if a route matched and was handled, `false` otherwise.
   */
  async handle(req: VertebraRequest, res: VertebraResponse): Promise<boolean> {
    const method = req.method.toUpperCase();

    // Strip basePath prefix from the request path
    let relativePath = req.path;
    if (this.#basePath && relativePath.startsWith(this.#basePath)) {
      relativePath = relativePath.slice(this.#basePath.length) || '/';
    } else {
      return false;
    }

    // Try each route
    for (const route of this.#routes) {
      if (route.method !== method) continue;
      const params = matchPath(route.pattern, relativePath);
      if (params !== null) {
        req.params = params;

        // API key authentication — skip for OAuth callback (provider redirects)
        const isCallback = route.pattern === '/integrations/:name/oauth/callback';
        if (!isCallback) {
          const authResult = this.#authenticateRequest(req, res);
          if (!authResult) return true; // Response already sent (401/403)
        }

        // Rate limiting
        const rateLimitOk = await this.#applyRateLimit(req, res);
        if (!rateLimitOk) return true; // Response already sent (429)

        try {
          await route.handler(req, res);
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Internal server error';
          res.status(500).json({ error: message });
        }
        return true;
      }
    }

    return false;
  }

  // -----------------------------------------------------------------------
  // Middleware
  // -----------------------------------------------------------------------

  /**
   * Validate the API key from the Authorization header.
   * Returns `true` if authenticated, `false` if rejected (response sent).
   */
  #authenticateRequest(req: VertebraRequest, res: VertebraResponse): boolean {
    const validator = this.#config.apiKeyValidator;
    if (!validator) {
      // No validator configured — allow all requests
      return true;
    }

    const token = extractBearerToken(req.headers);
    if (!token) {
      res.status(401).json({ error: 'Missing or invalid Authorization header' });
      return false;
    }

    const apiKey = validator.validateKey(token);
    if (!apiKey) {
      res.status(401).json({ error: 'Invalid or expired API key' });
      return false;
    }

    // Attach userId to the request query for downstream handlers
    // (only if not already set)
    if (!req.query.userId) {
      req.query.userId = apiKey.userId;
    }

    return true;
  }

  /**
   * Apply per-user rate limiting if a rate limiter is configured.
   * Returns `true` if allowed, `false` if rate limited (response sent).
   */
  async #applyRateLimit(
    req: VertebraRequest,
    res: VertebraResponse,
  ): Promise<boolean> {
    const limiter = this.#config.rateLimiter;
    if (!limiter) return true;

    const userId = req.query.userId ?? 'anonymous';

    try {
      await limiter.enforce(userId, 'hub-api');
      await limiter.record(userId, 'hub-api');
      return true;
    } catch {
      res.status(429).json({ error: 'Rate limit exceeded' });
      return false;
    }
  }

  // -----------------------------------------------------------------------
  // Route handlers
  // -----------------------------------------------------------------------

  #healthCheck: VertebraHandler = async (_req, res) => {
    res.status(200).json({
      status: 'ok',
      timestamp: new Date().toISOString(),
    });
  };

  #listIntegrations: VertebraHandler = async (req, res) => {
    const registry = this.#config.integrationRegistry;
    const userId = req.query.userId ?? '';
    const names = registry.list();

    const integrations: HubIntegrationInfo[] = [];

    for (const name of names) {
      const definition = registry.get(name);
      if (!definition) continue;

      let connected = false;
      if (userId) {
        const token = await this.#config.storage.getIntegrationToken(
          userId,
          name,
        );
        connected = token !== null;
      }

      integrations.push({
        name: definition.name,
        displayName: definition.displayName,
        description: definition.description,
        icon: definition.icon,
        authType: definition.auth.type,
        scopes: definition.auth.config.scopes,
        connected,
      });
    }

    res.status(200).json({ data: integrations });
  };

  #getIntegration: VertebraHandler = async (req, res) => {
    const name = req.params.name!;
    const userId = req.query.userId ?? '';
    const registry = this.#config.integrationRegistry;

    const definition = registry.get(name);
    if (!definition) {
      res.status(404).json({ error: `Integration not found: ${name}` });
      return;
    }

    let connected = false;
    if (userId) {
      const token = await this.#config.storage.getIntegrationToken(
        userId,
        name,
      );
      connected = token !== null;
    }

    const info: HubIntegrationInfo = {
      name: definition.name,
      displayName: definition.displayName,
      description: definition.description,
      icon: definition.icon,
      authType: definition.auth.type,
      scopes: definition.auth.config.scopes,
      connected,
    };

    res.status(200).json(info);
  };

  #oauthInitiate: VertebraHandler = async (req, res) => {
    const name = req.params.name!;
    const userId = req.query.userId ?? '';
    const registry = this.#config.integrationRegistry;

    if (!userId) {
      res.status(400).json({ error: 'userId is required' });
      return;
    }

    const definition = registry.get(name);
    if (!definition) {
      res.status(404).json({ error: `Integration not found: ${name}` });
      return;
    }

    const { url, state } = await this.#config.oauthHandler.getAuthorizationUrl(
      definition.auth.config,
      userId,
      name,
      { usePKCE: true },
    );

    const response: OAuthInitiateResponse = {
      authorizationUrl: url,
      state,
    };

    res.status(200).json(response);
  };

  #oauthCallback: VertebraHandler = async (req, res) => {
    const name = req.params.name!;
    const { code, state, error: oauthError } = req.query;
    const registry = this.#config.integrationRegistry;

    // Handle OAuth error response from provider
    if (oauthError) {
      const result: OAuthCallbackResult = {
        success: false,
        integrationName: name,
        userId: '',
        error: `OAuth error: ${oauthError}`,
      };
      res.status(400).json(result);
      return;
    }

    if (!code || !state) {
      res.status(400).json({ error: 'Missing code or state parameter' });
      return;
    }

    const definition = registry.get(name);
    if (!definition) {
      res.status(404).json({ error: `Integration not found: ${name}` });
      return;
    }

    try {
      const token = await this.#config.oauthHandler.handleCallback(
        code,
        state,
        definition.auth.config,
      );

      // Persist the token
      await this.#config.storage.saveIntegrationToken(token);

      const result: OAuthCallbackResult = {
        success: true,
        integrationName: name,
        userId: token.userId,
      };

      res.status(200).json(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'OAuth callback failed';
      const result: OAuthCallbackResult = {
        success: false,
        integrationName: name,
        userId: '',
        error: message,
      };
      res.status(400).json(result);
    }
  };

  #oauthRefresh: VertebraHandler = async (req, res) => {
    const name = req.params.name!;
    const userId = req.query.userId ?? '';
    const registry = this.#config.integrationRegistry;

    if (!userId) {
      res.status(400).json({ error: 'userId is required' });
      return;
    }

    const definition = registry.get(name);
    if (!definition) {
      res.status(404).json({ error: `Integration not found: ${name}` });
      return;
    }

    const existingToken = await this.#config.storage.getIntegrationToken(
      userId,
      name,
    );
    if (!existingToken) {
      res.status(404).json({ error: `No token found for integration "${name}"` });
      return;
    }

    try {
      const refreshedToken = await this.#config.oauthHandler.refreshToken(
        existingToken,
        definition.auth.config,
      );

      await this.#config.storage.saveIntegrationToken(refreshedToken);

      res.status(200).json({
        success: true,
        integrationName: name,
        userId,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Token refresh failed';
      res.status(400).json({ error: message });
    }
  };

  #disconnect: VertebraHandler = async (req, res) => {
    const name = req.params.name!;
    const userId = req.query.userId ?? '';

    if (!userId) {
      res.status(400).json({ error: 'userId is required' });
      return;
    }

    const registry = this.#config.integrationRegistry;
    if (!registry.has(name)) {
      res.status(404).json({ error: `Integration not found: ${name}` });
      return;
    }

    await this.#config.storage.deleteIntegrationToken(userId, name);

    res.status(200).json({
      success: true,
      integrationName: name,
      userId,
    });
  };
}
