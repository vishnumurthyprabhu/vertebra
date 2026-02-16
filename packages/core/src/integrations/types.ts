// Integration type definitions for third-party service integrations

import type { ApiContext, JsonSchema } from '../registry/types.js';

/** OAuth 2.0 configuration for the authorization_code grant flow. */
export interface OAuthConfig {
  /** The OAuth client ID issued by the provider. */
  clientId: string;
  /** The OAuth client secret issued by the provider. */
  clientSecret: string;
  /** The provider's authorization endpoint URL. */
  authorizationUrl: string;
  /** The provider's token exchange endpoint URL. */
  tokenUrl: string;
  /** OAuth scopes to request during authorization. */
  scopes: string[];
  /** Additional parameters to include in the authorization request. */
  additionalParams?: Record<string, string>;
}

/** Authentication configuration for an integration. Currently supports OAuth 2.0 only. */
export interface IntegrationAuth {
  /** The authentication strategy type. */
  type: 'oauth2';
  /** OAuth 2.0 configuration details. */
  config: OAuthConfig;
}

/** Execution context passed to integration action handlers. */
export interface IntegrationActionContext extends ApiContext {
  /** The decrypted OAuth access token for the current user + integration. */
  accessToken: string;
}

/** Definition of a single action that an integration exposes. */
export interface IntegrationAction {
  /** Human-readable description of what this action does. */
  description: string;
  /** JSON Schema describing the expected input payload. */
  input: JsonSchema;
  /** JSON Schema describing the output payload (informational). */
  output?: JsonSchema;
  /** The handler that executes the action. */
  execute: (input: unknown, ctx: IntegrationActionContext) => Promise<unknown>;
}

/** Complete definition of a third-party service integration. */
export interface IntegrationDefinition {
  /** Unique machine-readable name for this integration (e.g. "github", "slack"). */
  name: string;
  /** Human-readable display name (e.g. "GitHub", "Slack"). */
  displayName: string;
  /** Human-readable description of the integration. */
  description: string;
  /** Icon URL or identifier for the integration. */
  icon?: string;
  /** Authentication configuration. */
  auth: IntegrationAuth;
  /** Map of action names to their definitions. Must contain at least one action. */
  actions: Record<string, IntegrationAction>;
}
