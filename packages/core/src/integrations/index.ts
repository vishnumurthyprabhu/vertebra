// Barrel export for integrations module
export type {
  IntegrationAction,
  IntegrationActionContext,
  IntegrationAuth,
  IntegrationDefinition,
  OAuthConfig,
} from './types.js';

export { defineIntegration, IntegrationRegistry } from './registry.js';
