/**
 * Vertebra durable execution engine.
 *
 * @module engine
 */

export { WorkflowExecutor } from './executor.js';
export {
  IntegrationActionExecutor,
  IntegrationExecutionError,
} from './integration-executor.js';
export type {
  TokenProvider,
  IntegrationActionExecutorOptions,
} from './integration-executor.js';
export type {
  EngineStatus,
  ExecutionContext,
  StepResult,
  EngineOptions,
} from './types.js';
export { EventStore } from './events.js';
export type {
  EventType,
  StepStartedPayload,
  StepCompletedPayload,
  StepFailedPayload,
  StepRetryingPayload,
  ExecutionStartedPayload,
  ExecutionCompletedPayload,
  ExecutionFailedPayload,
  EventPayloadMap,
  TypedExecutionEvent,
  ReplayState,
} from './events.js';
export {
  RetryableError,
  RetryHandler,
  DeadLetterQueue,
  computeDelay,
} from './retry.js';
export type { DeadLetterEntry } from './retry.js';
