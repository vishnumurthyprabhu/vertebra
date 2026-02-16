/**
 * Type definitions for the Vertebra Cloud integration hub API.
 *
 * @module
 */

import type { IntegrationRegistry } from '../integrations/registry.js';
import type { OAuthHandler } from '../oauth/handler.js';
import type { TokenStore } from '../security/token-store.js';
import type { StorageAdapter } from '../storage/interface.js';
import type { RateLimiter } from '../permissions/rate-limiter.js';

// ---------------------------------------------------------------------------
// Hub configuration
// ---------------------------------------------------------------------------

/**
 * Configuration for the IntegrationHubRouter.
 */
export interface HubConfig {
  /** Registry of available integrations. */
  integrationRegistry: IntegrationRegistry;
  /** OAuth handler for managing authorization flows. */
  oauthHandler: OAuthHandler;
  /** Token store for encrypting/decrypting tokens. */
  tokenStore: TokenStore;
  /** Storage adapter for persisting integration tokens. */
  storage: HubStorage;
  /** Optional rate limiter for per-user request limiting. */
  rateLimiter?: RateLimiter;
  /** Optional API key validator for authenticating requests. */
  apiKeyValidator?: APIKeyValidator;
  /** Base path prefix for all hub routes (default: `/hub`). */
  basePath?: string;
}

// ---------------------------------------------------------------------------
// Hub storage interface (token-specific operations)
// ---------------------------------------------------------------------------

/**
 * Storage operations needed by the hub for integration tokens.
 */
export interface HubStorage {
  /** Retrieve a stored integration token for a user + provider. */
  getIntegrationToken(
    userId: string,
    provider: string,
  ): Promise<import('../storage/types.js').IntegrationToken | null>;
  /** Save an integration token. */
  saveIntegrationToken(
    token: import('../storage/types.js').IntegrationToken,
  ): Promise<void>;
  /** Delete an integration token for a user + provider. */
  deleteIntegrationToken(userId: string, provider: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Response types
// ---------------------------------------------------------------------------

/**
 * Information about a single integration available in the hub.
 */
export interface HubIntegrationInfo {
  /** Machine-readable integration name. */
  name: string;
  /** Human-readable display name. */
  displayName: string;
  /** Description of the integration. */
  description: string;
  /** Icon URL or identifier. */
  icon?: string;
  /** Authentication type (currently always 'oauth2'). */
  authType: string;
  /** OAuth scopes required by this integration. */
  scopes: string[];
  /** Whether the current user has a stored token for this integration. */
  connected: boolean;
}

/**
 * Response returned when initiating an OAuth flow.
 */
export interface OAuthInitiateResponse {
  /** The authorization URL the user should be redirected to. */
  authorizationUrl: string;
  /** The state parameter for CSRF protection. */
  state: string;
}

/**
 * Result of processing an OAuth callback.
 */
export interface OAuthCallbackResult {
  /** Whether the callback was processed successfully. */
  success: boolean;
  /** The integration that was connected. */
  integrationName: string;
  /** The user who authorized the integration. */
  userId: string;
  /** Error message if the callback failed. */
  error?: string;
}

/**
 * Represents an API key for hub authentication.
 */
export interface HubAPIKey {
  /** The API key string. */
  key: string;
  /** The user this key belongs to. */
  userId: string;
  /** Scopes granted to this key. */
  scopes: string[];
  /** Optional expiration date (ISO 8601). */
  expiresAt?: string;
}

// ---------------------------------------------------------------------------
// API key validator interface
// ---------------------------------------------------------------------------

/**
 * Interface for validating API keys on incoming requests.
 */
export interface APIKeyValidator {
  /** Validate an API key and return the associated key info, or null if invalid. */
  validateKey(key: string): HubAPIKey | null;
}
