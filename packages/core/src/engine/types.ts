/**
 * Types for the Vertebra durable execution engine.
 *
 * Defines the execution context, step results, engine status, and
 * configuration options used by {@link WorkflowExecutor}.
 */

import type { StorageAdapter } from '../storage/interface.js';
import type { ApiRegistry } from '../registry/apis.js';
import type { TriggerRegistry } from '../registry/triggers.js';
import type { IntegrationRegistry } from '../integrations/registry.js';
import type { ExecutionStatus } from '../storage/types.js';
import type { RateLimiter } from '../permissions/rate-limiter.js';
import type { IntegrationActionExecutor } from './integration-executor.js';

// ---------------------------------------------------------------------------
// Engine status
// ---------------------------------------------------------------------------

/** High-level status of the engine itself. */
export type EngineStatus = 'idle' | 'running';

// ---------------------------------------------------------------------------
// Execution context
// ---------------------------------------------------------------------------

/**
 * Runtime context passed through the execution pipeline.
 *
 * Carries identity information, trigger data, and the accumulated
 * outputs of previously completed steps so that template expressions
 * can be resolved at each stage.
 */
export interface ExecutionContext {
  /** Unique identifier of this execution run. */
  executionId: string;
  /** Identifier of the workflow being executed. */
  workflowId: string;
  /** Identifier of the user who initiated this execution. */
  userId?: string;
  /** The trigger that initiated this execution. */
  trigger: { type: string; data: Record<string, unknown> };
  /** Step outputs accumulated during execution, keyed by step ID. */
  stepOutputs: Map<string, unknown>;
}

// ---------------------------------------------------------------------------
// Step result
// ---------------------------------------------------------------------------

/** The outcome of executing a single workflow step. */
export interface StepResult {
  /** Identifier of the step that was executed. */
  stepId: string;
  /** Terminal status of the step. */
  status: 'completed' | 'failed' | 'skipped';
  /** The value produced by the step (if any). */
  output?: unknown;
  /** Error message when `status` is `'failed'`. */
  error?: string;
}

// ---------------------------------------------------------------------------
// Engine options
// ---------------------------------------------------------------------------

/** Configuration options for constructing a {@link WorkflowExecutor}. */
export interface EngineOptions {
  /** Storage adapter used for persistence and event sourcing. */
  storage: StorageAdapter;
  /** Registry of API definitions and their handlers. */
  apiRegistry: ApiRegistry;
  /** Optional trigger registry for trigger-related lookups. */
  triggerRegistry?: TriggerRegistry;
  /**
   * Optional rate limiter for enforcing per-workflow, per-user execution
   * limits at runtime.  When provided, the executor will call
   * `enforce()` before starting each execution and `record()` after each
   * successful execution.
   */
  rateLimiter?: RateLimiter;
  /**
   * Optional integration registry for resolving `integration_call` steps.
   * When provided along with `integrationExecutor`, the executor can
   * execute integration steps against third-party services.
   */
  integrationRegistry?: IntegrationRegistry;
  /**
   * Optional pre-configured integration action executor.
   * When provided, the executor uses this instance to execute
   * `integration_call` steps. If omitted but `integrationRegistry` is
   * set, a descriptive error is thrown at runtime.
   */
  integrationExecutor?: IntegrationActionExecutor;

  // -- Lifecycle hooks ------------------------------------------------------

  /** Called just before a step begins execution. */
  onStepStart?: (ctx: ExecutionContext, stepId: string) => void | Promise<void>;
  /** Called after a step finishes (regardless of outcome). */
  onStepComplete?: (ctx: ExecutionContext, result: StepResult) => void | Promise<void>;
  /** Called after the entire execution completes or fails. */
  onExecutionComplete?: (ctx: ExecutionContext, status: ExecutionStatus) => void | Promise<void>;
}
