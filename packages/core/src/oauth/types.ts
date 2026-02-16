/**
 * OAuth 2.0 flow type definitions.
 *
 * @module
 */

import type { TokenStore } from '../security/token-store.js';

/**
 * Internal state tracked during an in-progress OAuth authorization flow.
 * Stored in memory between the authorization redirect and the callback.
 */
export interface OAuthState {
  /** The integration this flow belongs to (e.g. "github", "slack"). */
  integrationName: string;
  /** The user initiating the authorization. */
  userId: string;
  /** The redirect URI used for this authorization request. */
  redirectUri: string;
  /** PKCE code verifier, present only when PKCE is used. */
  codeVerifier?: string;
}

/**
 * Standard OAuth 2.0 token endpoint response shape.
 *
 * @see https://datatracker.ietf.org/doc/html/rfc6749#section-5.1
 */
export interface OAuthTokenResponse {
  /** The access token issued by the authorization server. */
  access_token: string;
  /** The refresh token, if issued. */
  refresh_token?: string;
  /** Lifetime of the access token in seconds. */
  expires_in?: number;
  /** The token type (typically "Bearer"). */
  token_type: string;
  /** Space-delimited list of granted scopes. */
  scope?: string;
}

/**
 * Configuration options for the {@link OAuthHandler}.
 */
export interface OAuthHandlerOptions {
  /** TokenStore instance used to encrypt/decrypt tokens. */
  tokenStore: TokenStore;
  /** Base URL for the OAuth callback (e.g. 'https://app.example.com/oauth/callback'). */
  callbackBaseUrl: string;
}
