// Integration registry and factory function

import type {
  IntegrationAction,
  IntegrationAuth,
  IntegrationDefinition,
} from './types.js';

/**
 * Validates an integration definition, throwing on invalid input.
 * Checks that name, auth, and at least one action are present.
 */
function validate(definition: IntegrationDefinition): void {
  if (!definition.name || typeof definition.name !== 'string') {
    throw new Error('Integration definition must have a non-empty "name".');
  }
  if (!definition.auth || definition.auth.type !== 'oauth2') {
    throw new Error(
      `Integration "${definition.name}" must have an auth config with type "oauth2".`,
    );
  }
  const actionKeys = Object.keys(definition.actions ?? {});
  if (actionKeys.length === 0) {
    throw new Error(
      `Integration "${definition.name}" must define at least one action.`,
    );
  }
}

/**
 * Factory function that validates and returns an {@link IntegrationDefinition}.
 *
 * Use this at the top level of an integration module to get type-checking and
 * runtime validation for the definition object.
 *
 * @example
 * ```ts
 * export const github = defineIntegration({
 *   name: 'github',
 *   displayName: 'GitHub',
 *   description: 'GitHub integration',
 *   auth: { type: 'oauth2', config: { ... } },
 *   actions: { createIssue: { ... } },
 * });
 * ```
 */
export function defineIntegration(
  definition: IntegrationDefinition,
): IntegrationDefinition {
  validate(definition);
  return definition;
}

/**
 * Registry that holds validated {@link IntegrationDefinition} instances keyed
 * by their unique name.
 */
export class IntegrationRegistry {
  #integrations: Map<string, IntegrationDefinition> = new Map();

  /**
   * Register an integration definition.
   *
   * @throws if an integration with the same name is already registered.
   */
  register(definition: IntegrationDefinition): void {
    if (this.#integrations.has(definition.name)) {
      throw new Error(
        `Integration "${definition.name}" is already registered.`,
      );
    }
    validate(definition);
    this.#integrations.set(definition.name, definition);
  }

  /** Return the integration definition for the given name, or `undefined`. */
  get(name: string): IntegrationDefinition | undefined {
    return this.#integrations.get(name);
  }

  /** Check whether an integration with the given name is registered. */
  has(name: string): boolean {
    return this.#integrations.has(name);
  }

  /** Return the names of all registered integrations. */
  list(): string[] {
    return [...this.#integrations.keys()];
  }

  /**
   * Return a specific action from a registered integration, or `undefined`
   * if the integration or action does not exist.
   */
  getAction(
    integrationName: string,
    actionName: string,
  ): IntegrationAction | undefined {
    return this.#integrations.get(integrationName)?.actions[actionName];
  }

  /** Return the auth configuration for a registered integration, or `undefined`. */
  getAuthConfig(name: string): IntegrationAuth | undefined {
    return this.#integrations.get(name)?.auth;
  }
}
