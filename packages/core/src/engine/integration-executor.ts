/**
 * Integration action executor for the Vertebra workflow engine.
 *
 * Resolves OAuth tokens, invokes integration action handlers, handles
 * token refresh on 401 errors, and retries on transient failures with
 * exponential backoff.
 *
 * @module engine/integration-executor
 */

import type { IntegrationRegistry } from '../integrations/registry.js';
import type { IntegrationActionContext } from '../integrations/types.js';
import type { OAuthHandler } from '../oauth/handler.js';
import type { IntegrationToken } from '../storage/types.js';
import type { TokenStore } from '../security/token-store.js';
import type { IntegrationCallStep, InputObject } from '../wdl/types.js';
import type { ExecutionContext, StepResult } from './types.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Maximum number of retry attempts for transient failures. */
const MAX_TRANSIENT_RETRIES = 3;

/** Initial backoff delay in milliseconds for transient retries. */
const INITIAL_BACKOFF_MS = 500;

/** Maximum backoff delay in milliseconds. */
const MAX_BACKOFF_MS = 10_000;

// ---------------------------------------------------------------------------
// Error classes
// ---------------------------------------------------------------------------

/**
 * Typed error for integration execution failures.
 *
 * Carries structured information about the failure, including the
 * integration and action names, whether the error is retriable, and
 * an optional HTTP status code.
 */
export class IntegrationExecutionError extends Error {
  /** The integration that was being called. */
  readonly integration: string;
  /** The action that was being invoked. */
  readonly action: string;
  /** Whether this error represents a transient, retriable failure. */
  readonly retriable: boolean;
  /** HTTP status code, if the failure originated from an HTTP response. */
  readonly statusCode?: number;

  constructor(options: {
    message: string;
    integration: string;
    action: string;
    retriable?: boolean;
    statusCode?: number;
    cause?: unknown;
  }) {
    super(options.message, { cause: options.cause });
    this.name = 'IntegrationExecutionError';
    this.integration = options.integration;
    this.action = options.action;
    this.retriable = options.retriable ?? false;
    this.statusCode = options.statusCode;
  }
}

// ---------------------------------------------------------------------------
// Token provider interface
// ---------------------------------------------------------------------------

/**
 * Minimal interface for looking up and persisting integration tokens.
 *
 * Decouples the integration executor from any specific storage
 * implementation. Consumers provide an adapter that bridges to their
 * token persistence layer.
 */
export interface TokenProvider {
  /** Retrieve the stored token for a user + integration, or null if none. */
  getToken(userId: string, provider: string): Promise<IntegrationToken | null>;
  /** Persist an updated token (e.g. after refresh). */
  saveToken(token: IntegrationToken): Promise<void>;
}

// ---------------------------------------------------------------------------
// IntegrationActionExecutor
// ---------------------------------------------------------------------------

/** Options for constructing an {@link IntegrationActionExecutor}. */
export interface IntegrationActionExecutorOptions {
  /** Registry of integration definitions. */
  integrationRegistry: IntegrationRegistry;
  /** Provider for token lookup and persistence. */
  tokenProvider: TokenProvider;
  /** Token store for decrypting token values. */
  tokenStore: TokenStore;
  /** Optional OAuth handler for refreshing expired tokens. */
  oauthHandler?: OAuthHandler;
}

/**
 * Executes `integration_call` workflow steps.
 *
 * Looks up the integration and action from the registry, resolves the
 * user's OAuth token, invokes the action handler, and handles token
 * refresh on 401 errors and retries on transient (5xx / network) failures.
 *
 * @example
 * ```ts
 * const executor = new IntegrationActionExecutor({
 *   integrationRegistry,
 *   tokenProvider,
 *   tokenStore,
 *   oauthHandler,
 * });
 *
 * const result = await executor.execute(step, ctx, resolvedInput);
 * ```
 */
export class IntegrationActionExecutor {
  #registry: IntegrationRegistry;
  #tokenProvider: TokenProvider;
  #tokenStore: TokenStore;
  #oauthHandler: OAuthHandler | undefined;

  constructor(options: IntegrationActionExecutorOptions) {
    this.#registry = options.integrationRegistry;
    this.#tokenProvider = options.tokenProvider;
    this.#tokenStore = options.tokenStore;
    this.#oauthHandler = options.oauthHandler;
  }

  /**
   * Execute an `integration_call` step.
   *
   * @param step          - The integration call step definition.
   * @param ctx           - The current execution context.
   * @param resolvedInput - Pre-resolved input values (templates already expanded).
   * @returns A {@link StepResult} with the action output or error information.
   */
  async execute(
    step: IntegrationCallStep,
    ctx: ExecutionContext,
    resolvedInput: Record<string, unknown>,
  ): Promise<StepResult> {
    const { integration: integrationName, action: actionName } = step;

    // 1. Look up integration definition
    const integrationDef = this.#registry.get(integrationName);
    if (!integrationDef) {
      return {
        stepId: step.id,
        status: 'failed',
        error: `Unknown integration: "${integrationName}"`,
      };
    }

    // 2. Look up action
    const actionDef = integrationDef.actions[actionName];
    if (!actionDef) {
      return {
        stepId: step.id,
        status: 'failed',
        error: `Unknown action "${actionName}" on integration "${integrationName}"`,
      };
    }

    // 3. Get the user's OAuth token
    const userId = ctx.userId ?? 'system';
    let token = await this.#tokenProvider.getToken(userId, integrationName);
    if (!token) {
      return {
        stepId: step.id,
        status: 'failed',
        error: `No OAuth token found for user "${userId}" and integration "${integrationName}"`,
      };
    }

    // 4. Decrypt the token to get the access token
    let decrypted = this.#tokenStore.decrypt(token);

    // 5. Build action context
    const actionCtx: IntegrationActionContext = {
      userId,
      workflowId: ctx.workflowId,
      executionId: ctx.executionId,
      stepId: step.id,
      accessToken: decrypted.accessToken,
    };

    // 6. Execute with retry logic
    try {
      const output = await this.#executeWithRetry(
        step,
        actionDef.execute,
        resolvedInput,
        actionCtx,
        token,
        integrationName,
        actionName,
      );

      // 7. Map output variables if an output mapping is defined
      let mappedOutput: unknown = output;
      if (step.output && typeof output === 'object' && output !== null) {
        const mapped: Record<string, unknown> = {};
        const rawRecord = output as Record<string, unknown>;
        for (const [varName, path] of Object.entries(step.output)) {
          mapped[varName] = this.#resolvePath(rawRecord, path);
        }
        mappedOutput = mapped;
      }

      return {
        stepId: step.id,
        status: 'completed',
        output: mappedOutput,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        stepId: step.id,
        status: 'failed',
        error: message,
      };
    }
  }

  /**
   * Execute an integration action with token refresh on 401 and
   * exponential backoff retry on transient failures.
   */
  async #executeWithRetry(
    step: IntegrationCallStep,
    executeFn: (input: unknown, ctx: IntegrationActionContext) => Promise<unknown>,
    resolvedInput: Record<string, unknown>,
    actionCtx: IntegrationActionContext,
    token: IntegrationToken,
    integrationName: string,
    actionName: string,
  ): Promise<unknown> {
    let currentToken = token;
    let currentCtx = actionCtx;
    let tokenRefreshed = false;

    for (let attempt = 1; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
      try {
        return await executeFn(resolvedInput, currentCtx);
      } catch (err) {
        const isAuthError = this.#isAuthError(err);
        const isTransient = this.#isTransientError(err);

        // On 401: attempt token refresh once
        if (isAuthError && !tokenRefreshed && this.#oauthHandler) {
          tokenRefreshed = true;

          try {
            const authConfig = this.#registry.getAuthConfig(integrationName);
            if (!authConfig) {
              throw new IntegrationExecutionError({
                message: `No auth config found for integration "${integrationName}"`,
                integration: integrationName,
                action: actionName,
                retriable: false,
              });
            }

            const refreshedToken = await this.#oauthHandler.refreshToken(
              currentToken,
              authConfig.config,
            );

            // Persist the refreshed token
            await this.#tokenProvider.saveToken(refreshedToken);

            // Update context with new access token
            const decrypted = this.#tokenStore.decrypt(refreshedToken);
            currentToken = refreshedToken;
            currentCtx = { ...currentCtx, accessToken: decrypted.accessToken };

            // Retry immediately with the new token (don't count as a transient retry)
            continue;
          } catch (refreshErr) {
            throw new IntegrationExecutionError({
              message: `Token refresh failed for integration "${integrationName}": ${refreshErr instanceof Error ? refreshErr.message : String(refreshErr)}`,
              integration: integrationName,
              action: actionName,
              retriable: false,
              statusCode: 401,
              cause: refreshErr,
            });
          }
        }

        // On transient error: retry with backoff if attempts remain
        if (isTransient && attempt < MAX_TRANSIENT_RETRIES) {
          const delay = this.#computeBackoff(attempt);
          await this.#sleep(delay);
          continue;
        }

        // Non-retriable or exhausted retries: throw
        throw new IntegrationExecutionError({
          message: `Integration action "${integrationName}.${actionName}" failed: ${err instanceof Error ? err.message : String(err)}`,
          integration: integrationName,
          action: actionName,
          retriable: isTransient,
          statusCode: this.#extractStatusCode(err),
          cause: err,
        });
      }
    }

    // Should not be reachable
    /* istanbul ignore next */
    throw new IntegrationExecutionError({
      message: `Integration action "${integrationName}.${actionName}" failed after ${MAX_TRANSIENT_RETRIES} attempts`,
      integration: integrationName,
      action: actionName,
      retriable: false,
    });
  }

  /**
   * Check whether an error represents an authentication failure (HTTP 401).
   */
  #isAuthError(err: unknown): boolean {
    if (err != null && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      const status = typeof e['status'] === 'number'
        ? e['status']
        : typeof e['statusCode'] === 'number'
          ? e['statusCode']
          : undefined;
      if (status === 401) return true;
    }
    return false;
  }

  /**
   * Check whether an error is transient (5xx or network error).
   */
  #isTransientError(err: unknown): boolean {
    if (err != null && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      const status = typeof e['status'] === 'number'
        ? e['status']
        : typeof e['statusCode'] === 'number'
          ? e['statusCode']
          : undefined;

      if (typeof status === 'number' && status >= 500 && status < 600) return true;

      // Network error codes
      const RETRIABLE_CODES = new Set([
        'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNRESET',
        'ECONNABORTED', 'EPIPE', 'EAI_AGAIN',
      ]);
      if (typeof e['code'] === 'string' && RETRIABLE_CODES.has(e['code'])) return true;
    }
    return false;
  }

  /**
   * Extract an HTTP status code from an error, if present.
   */
  #extractStatusCode(err: unknown): number | undefined {
    if (err != null && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      if (typeof e['status'] === 'number') return e['status'];
      if (typeof e['statusCode'] === 'number') return e['statusCode'];
    }
    return undefined;
  }

  /**
   * Compute exponential backoff delay with jitter.
   */
  #computeBackoff(attempt: number): number {
    const delay = Math.min(INITIAL_BACKOFF_MS * Math.pow(2, attempt - 1), MAX_BACKOFF_MS);
    const jitter = 0.8 + Math.random() * 0.4;
    return Math.round(delay * jitter);
  }

  /**
   * Resolve a dot-separated path against an object.
   */
  #resolvePath(obj: Record<string, unknown>, path: string): unknown {
    const parts = path.split('.');
    let current: unknown = obj;
    for (const part of parts) {
      if (current === null || current === undefined) return undefined;
      current = (current as Record<string, unknown>)[part];
    }
    return current;
  }

  /**
   * Sleep for the given number of milliseconds.
   * Extracted to a method for testability.
   */
  #sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
