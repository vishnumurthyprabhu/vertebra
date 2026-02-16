/**
 * Event sourcing system for the Vertebra execution engine.
 *
 * Provides typed event definitions and an {@link EventStore} class that wraps
 * the {@link StorageAdapter} for type-safe, append-only event logging with
 * deterministic replay support for crash recovery.
 *
 * @module engine/events
 */

import type { StorageAdapter } from '../storage/interface.js';
import type { ExecutionEvent } from '../storage/types.js';

// ---------------------------------------------------------------------------
// Event types
// ---------------------------------------------------------------------------

/** All supported event types in the execution event log. */
export type EventType =
  | 'step_started'
  | 'step_completed'
  | 'step_failed'
  | 'step_retrying'
  | 'execution_started'
  | 'execution_completed'
  | 'execution_failed';

// ---------------------------------------------------------------------------
// Event payloads
// ---------------------------------------------------------------------------

/** Payload emitted when a step begins execution. */
export interface StepStartedPayload {
  stepId: string;
}

/** Payload emitted when a step completes successfully. */
export interface StepCompletedPayload {
  stepId: string;
  output?: unknown;
}

/** Payload emitted when a step fails. */
export interface StepFailedPayload {
  stepId: string;
  error: string;
  retriable: boolean;
}

/** Payload emitted when a step is about to be retried. */
export interface StepRetryingPayload {
  stepId: string;
  attempt: number;
  maxAttempts: number;
  nextDelayMs: number;
}

/** Payload emitted when a workflow execution starts. */
export interface ExecutionStartedPayload {
  workflowId: string;
  triggerData: Record<string, unknown>;
}

/** Payload emitted when a workflow execution completes successfully. */
export interface ExecutionCompletedPayload {
  output: Record<string, unknown>;
}

/** Payload emitted when a workflow execution fails. */
export interface ExecutionFailedPayload {
  error: string;
}

// ---------------------------------------------------------------------------
// Event type -> payload mapping
// ---------------------------------------------------------------------------

/** Maps each {@link EventType} to its corresponding payload interface. */
export interface EventPayloadMap {
  step_started: StepStartedPayload;
  step_completed: StepCompletedPayload;
  step_failed: StepFailedPayload;
  step_retrying: StepRetryingPayload;
  execution_started: ExecutionStartedPayload;
  execution_completed: ExecutionCompletedPayload;
  execution_failed: ExecutionFailedPayload;
}

// ---------------------------------------------------------------------------
// Typed execution event
// ---------------------------------------------------------------------------

/**
 * A fully typed execution event that extends the storage-level
 * {@link ExecutionEvent} with a parsed, type-safe payload.
 *
 * The generic parameter `T` constrains which {@link EventType} the event
 * represents, ensuring the `payload` field carries the correct shape.
 */
export interface TypedExecutionEvent<T extends EventType = EventType> {
  /** Unique identifier for this event. */
  id: string;
  /** The execution this event belongs to. */
  executionId: string;
  /** Discriminated event type. */
  type: T;
  /** Strongly typed payload for this event type. */
  payload: EventPayloadMap[T];
  /** ISO 8601 timestamp of when the event was recorded. */
  timestamp: string;
}

// ---------------------------------------------------------------------------
// Replay state
// ---------------------------------------------------------------------------

/**
 * The reconstructed state from replaying an execution's event log.
 *
 * Used during crash recovery to determine which steps have already
 * completed and what their outputs were, enabling the executor to
 * resume from the last checkpoint.
 */
export interface ReplayState {
  /** Set of step IDs that completed successfully. */
  completedStepIds: Set<string>;
  /** Map of step ID to its output value. */
  stepOutputs: Map<string, unknown>;
  /** ISO 8601 timestamp of the last event, or null if no events exist. */
  lastEventTimestamp: string | null;
}

// ---------------------------------------------------------------------------
// EventStore
// ---------------------------------------------------------------------------

/**
 * Type-safe wrapper around {@link StorageAdapter} for event sourcing operations.
 *
 * Provides methods to append typed events, query events by type, and
 * replay the event log to reconstruct execution state for deterministic
 * crash recovery.
 *
 * @example
 * ```ts
 * const store = new EventStore(storageAdapter);
 *
 * // Append a typed event
 * await store.append(executionId, 'step_started', { stepId: 'fetch-data' });
 *
 * // Replay to get recovery state
 * const state = await store.replay(executionId);
 * console.log(state.completedStepIds); // Set { 'fetch-data' }
 * ```
 */
export class EventStore {
  #storage: StorageAdapter;

  constructor(storage: StorageAdapter) {
    this.#storage = storage;
  }

  /**
   * Append a typed event to the execution's event log.
   *
   * Creates a new {@link ExecutionEvent} with a generated ID and the
   * current timestamp, serialises the payload to JSON, and persists it
   * via the storage adapter.
   *
   * @param executionId - The execution to append the event to.
   * @param type        - The event type.
   * @param payload     - The typed payload for this event type.
   * @returns The created {@link TypedExecutionEvent}.
   */
  async append<T extends EventType>(
    executionId: string,
    type: T,
    payload: EventPayloadMap[T],
  ): Promise<TypedExecutionEvent<T>> {
    const id = crypto.randomUUID();
    const timestamp = new Date().toISOString();

    const event: ExecutionEvent = {
      id,
      executionId,
      type,
      payload: JSON.stringify(payload),
      timestamp,
    };

    await this.#storage.appendEvent(event);

    return { id, executionId, type, payload, timestamp };
  }

  /**
   * Retrieve all events for an execution, parsed into typed events.
   *
   * Events are returned in the order stored by the storage adapter
   * (typically insertion order).
   *
   * @param executionId - The execution to retrieve events for.
   * @returns An array of {@link TypedExecutionEvent} instances.
   */
  async getAll(executionId: string): Promise<TypedExecutionEvent[]> {
    const rawEvents = await this.#storage.getEvents(executionId);
    return rawEvents
      .filter((e) => isEventType(e.type))
      .map((e) => toTypedEvent(e));
  }

  /**
   * Retrieve events for an execution filtered by a specific event type.
   *
   * @param executionId - The execution to retrieve events for.
   * @param type        - The event type to filter by.
   * @returns An array of {@link TypedExecutionEvent} instances of the given type.
   */
  async getByType<T extends EventType>(
    executionId: string,
    type: T,
  ): Promise<TypedExecutionEvent<T>[]> {
    const rawEvents = await this.#storage.getEvents(executionId);
    return rawEvents
      .filter((e) => e.type === type)
      .map((e) => toTypedEvent(e) as TypedExecutionEvent<T>);
  }

  /**
   * Replay the event log to reconstruct execution state.
   *
   * Iterates through all events in order, building up the set of
   * completed steps and their outputs. This provides the minimal state
   * needed for deterministic crash recovery: the executor can skip
   * completed steps and resume from the first incomplete one.
   *
   * @param executionId - The execution to replay events for.
   * @returns A {@link ReplayState} representing the reconstructed state.
   */
  async replay(executionId: string): Promise<ReplayState> {
    const rawEvents = await this.#storage.getEvents(executionId);

    const completedStepIds = new Set<string>();
    const stepOutputs = new Map<string, unknown>();
    let lastEventTimestamp: string | null = null;

    for (const event of rawEvents) {
      lastEventTimestamp = event.timestamp;

      if (event.type === 'step_completed') {
        const payload = JSON.parse(event.payload) as StepCompletedPayload;
        completedStepIds.add(payload.stepId);
        if (payload.output !== undefined) {
          stepOutputs.set(payload.stepId, payload.output);
        }
      }
    }

    return { completedStepIds, stepOutputs, lastEventTimestamp };
  }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** The set of valid event types for fast lookup. */
const VALID_EVENT_TYPES = new Set<string>([
  'step_started',
  'step_completed',
  'step_failed',
  'step_retrying',
  'execution_started',
  'execution_completed',
  'execution_failed',
]);

/** Type guard to check if a string is a valid {@link EventType}. */
function isEventType(type: string): type is EventType {
  return VALID_EVENT_TYPES.has(type);
}

/**
 * Convert a raw {@link ExecutionEvent} into a {@link TypedExecutionEvent}.
 *
 * Parses the JSON payload string into the appropriate typed payload object.
 */
function toTypedEvent(event: ExecutionEvent): TypedExecutionEvent {
  return {
    id: event.id,
    executionId: event.executionId,
    type: event.type as EventType,
    payload: JSON.parse(event.payload) as EventPayloadMap[EventType],
    timestamp: event.timestamp,
  };
}
