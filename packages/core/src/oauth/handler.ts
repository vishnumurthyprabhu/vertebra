/**
 * OAuth 2.0 authorization code grant flow handler.
 *
 * Manages the full OAuth lifecycle: generating authorization URLs,
 * handling callbacks with code exchange, and refreshing expired tokens.
 * Supports PKCE (RFC 7636) for public clients.
 *
 * Uses the global `fetch()` API (Node 18+) for HTTP requests.
 * Token values are never logged.
 *
 * @module
 */

import { randomUUID } from 'node:crypto';
import type { OAuthConfig } from '../integrations/types.js';
import type { IntegrationToken } from '../storage/types.js';
import type { TokenStore } from '../security/token-store.js';
import type { OAuthState, OAuthHandlerOptions, OAuthTokenResponse } from './types.js';
import { generateCodeVerifier, generateCodeChallenge } from './pkce.js';

/**
 * Handles the OAuth 2.0 authorization code grant flow.
 *
 * @example
 * ```ts
 * const handler = new OAuthHandler({
 *   tokenStore,
 *   callbackBaseUrl: 'https://app.example.com/oauth/callback',
 * });
 *
 * // Step 1: Generate authorization URL and redirect user
 * const { url, state } = await handler.getAuthorizationUrl(
 *   oauthConfig,
 *   'user-123',
 *   'github',
 *   { usePKCE: true },
 * );
 *
 * // Step 2: Handle the callback after user authorizes
 * const token = await handler.handleCallback(code, state, oauthConfig);
 *
 * // Step 3: Refresh when needed
 * const newToken = await handler.refreshToken(token, oauthConfig);
 * ```
 */
export class OAuthHandler {
  /** Token store for encrypting/decrypting tokens. */
  #tokenStore: TokenStore;

  /** Base URL for the OAuth callback endpoint. */
  #callbackBaseUrl: string;

  /** In-memory map of state parameter to OAuth flow context. */
  #pendingStates: Map<string, OAuthState> = new Map();

  /**
   * Creates a new OAuthHandler instance.
   *
   * @param options - Handler configuration including token store and callback URL.
   */
  constructor(options: OAuthHandlerOptions) {
    this.#tokenStore = options.tokenStore;
    this.#callbackBaseUrl = options.callbackBaseUrl;
  }

  /**
   * Generates an OAuth 2.0 authorization URL for the user to visit.
   *
   * Creates a unique state parameter for CSRF protection and optionally
   * generates PKCE code verifier/challenge for public clients.
   *
   * @param config - The OAuth provider configuration.
   * @param userId - The ID of the user initiating authorization.
   * @param integrationName - The name of the integration being authorized.
   * @param options - Optional settings, including whether to use PKCE.
   * @returns An object containing the authorization URL and the state parameter.
   */
  async getAuthorizationUrl(
    config: OAuthConfig,
    userId: string,
    integrationName: string,
    options?: { usePKCE?: boolean },
  ): Promise<{ url: string; state: string }> {
    const state = randomUUID();
    const redirectUri = this.#callbackBaseUrl;

    const oauthState: OAuthState = {
      integrationName,
      userId,
      redirectUri,
    };

    const url = new URL(config.authorizationUrl);
    url.searchParams.set('client_id', config.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', state);

    if (config.scopes.length > 0) {
      url.searchParams.set('scope', config.scopes.join(' '));
    }

    // PKCE support
    if (options?.usePKCE) {
      const codeVerifier = generateCodeVerifier();
      const codeChallenge = await generateCodeChallenge(codeVerifier);

      oauthState.codeVerifier = codeVerifier;

      url.searchParams.set('code_challenge', codeChallenge);
      url.searchParams.set('code_challenge_method', 'S256');
    }

    // Append any provider-specific additional parameters
    if (config.additionalParams) {
      for (const [key, value] of Object.entries(config.additionalParams)) {
        url.searchParams.set(key, value);
      }
    }

    this.#pendingStates.set(state, oauthState);

    return { url: url.toString(), state };
  }

  /**
   * Handles the OAuth callback by exchanging the authorization code for tokens.
   *
   * Validates the state parameter, exchanges the code at the token endpoint,
   * encrypts the tokens, and returns an IntegrationToken record.
   *
   * @param code - The authorization code received from the provider.
   * @param state - The state parameter received from the provider.
   * @param config - The OAuth provider configuration (needed for token exchange).
   * @returns An encrypted IntegrationToken record ready for persistence.
   * @throws {Error} If the state parameter is invalid or the token exchange fails.
   */
  async handleCallback(
    code: string,
    state: string,
    config: OAuthConfig,
  ): Promise<IntegrationToken> {
    const oauthState = this.#pendingStates.get(state);

    if (!oauthState) {
      throw new Error('Invalid or expired OAuth state parameter');
    }

    // Build token exchange request body
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: oauthState.redirectUri,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    });

    // Include PKCE code_verifier if this flow used PKCE
    if (oauthState.codeVerifier) {
      body.set('code_verifier', oauthState.codeVerifier);
    }

    const response = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json',
      },
      body: body.toString(),
    });

    if (!response.ok) {
      // Clean up state even on failure
      this.#pendingStates.delete(state);
      const errorBody = await response.text();
      throw new Error(
        `OAuth token exchange failed (${response.status}): ${errorBody}`,
      );
    }

    const tokenResponse = (await response.json()) as OAuthTokenResponse;

    const expiresAt = tokenResponse.expires_in
      ? new Date(Date.now() + tokenResponse.expires_in * 1000)
      : undefined;

    const integrationToken = this.#tokenStore.store({
      userId: oauthState.userId,
      provider: oauthState.integrationName,
      accessToken: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token,
      expiresAt,
    });

    // Clean up the pending state
    this.#pendingStates.delete(state);

    return integrationToken;
  }

  /**
   * Refreshes an expired or expiring integration token.
   *
   * Decrypts the current token to obtain the refresh token, exchanges it
   * at the provider's token endpoint, and returns a new encrypted token record.
   *
   * @param token - The current IntegrationToken record to refresh.
   * @param config - The OAuth provider configuration.
   * @returns A new encrypted IntegrationToken record with the refreshed tokens.
   * @throws {Error} If the token has no refresh token or the refresh request fails.
   */
  async refreshToken(
    token: IntegrationToken,
    config: OAuthConfig,
  ): Promise<IntegrationToken> {
    const decrypted = this.#tokenStore.decrypt(token);

    if (!decrypted.refreshToken) {
      throw new Error('Cannot refresh token: no refresh_token available');
    }

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: decrypted.refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret,
    });

    const response = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json',
      },
      body: body.toString(),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(
        `OAuth token refresh failed (${response.status}): ${errorBody}`,
      );
    }

    const tokenResponse = (await response.json()) as OAuthTokenResponse;

    const expiresAt = tokenResponse.expires_in
      ? new Date(Date.now() + tokenResponse.expires_in * 1000)
      : undefined;

    return this.#tokenStore.store({
      userId: token.userId,
      provider: token.provider,
      accessToken: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token ?? decrypted.refreshToken,
      expiresAt,
    });
  }
}
