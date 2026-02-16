/**
 * Retry logic for the Vertebra durable execution engine.
 *
 * Provides exponential/linear/fixed backoff retry with configurable policies,
 * retriable vs permanent error classification, and an in-memory dead letter
 * queue for steps that have exhausted all retry attempts.
 *
 * @module engine/retry
 */

import type { RetryConfig } from '../wdl/types.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Default initial delay in milliseconds. */
const DEFAULT_INITIAL_DELAY_MS = 1000;

/** Default maximum delay in milliseconds. */
const DEFAULT_MAX_DELAY_MS = 30_000;

/**
 * Network error codes that are considered retriable.
 * These typically indicate transient connectivity issues.
 */
const RETRIABLE_NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'ECONNRESET',
  'ECONNABORTED',
  'EPIPE',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

// ---------------------------------------------------------------------------
// RetryableError
// ---------------------------------------------------------------------------

/**
 * An error that carries an explicit flag indicating whether the operation
 * that caused it may be retried.
 *
 * Use this class when you want to signal retriability from within an API
 * handler or integration call.
 *
 * @example
 * ```ts
 * throw new RetryableError('Service temporarily unavailable', true);
 * throw new RetryableError('Invalid API key', false);
 * ```
 */
export class RetryableError extends Error {
  /** Whether this error represents a transient, retriable failure. */
  readonly retriable: boolean;

  constructor(message: string, retriable: boolean) {
    super(message);
    this.name = 'RetryableError';
    this.retriable = retriable;
  }

  /**
   * Determine whether an unknown error is retriable.
   *
   * Classification rules (checked in order):
   * 1. If the error is a {@link RetryableError}, use its `.retriable` flag.
   * 2. If the error has a numeric `status` or `statusCode` property:
   *    - 5xx (500-599) is retriable (server error).
   *    - 4xx (400-499) is **not** retriable (client error).
   * 3. If the error has a `code` property matching a known network error
   *    code (e.g. `ECONNREFUSED`, `ETIMEDOUT`), it is retriable.
   * 4. Default: not retriable.
   *
   * @param error - The error to classify.
   * @returns `true` if the error should be retried.
   */
  static isRetriable(error: unknown): boolean {
    // 1. Explicit RetryableError
    if (error instanceof RetryableError) {
      return error.retriable;
    }

    // 2. HTTP status codes
    if (error != null && typeof error === 'object') {
      const err = error as Record<string, unknown>;
      const status = typeof err['status'] === 'number'
        ? err['status']
        : typeof err['statusCode'] === 'number'
          ? err['statusCode']
          : undefined;

      if (typeof status === 'number') {
        if (status >= 500 && status < 600) return true;
        if (status >= 400 && status < 500) return false;
      }

      // 3. Network error codes
      if (typeof err['code'] === 'string' && RETRIABLE_NETWORK_CODES.has(err['code'])) {
        return true;
      }
    }

    // 4. Default: not retriable
    return false;
  }
}

// ---------------------------------------------------------------------------
// computeDelay
// ---------------------------------------------------------------------------

/**
 * Compute the delay in milliseconds before the next retry attempt.
 *
 * Applies the backoff strategy from the given {@link RetryConfig} and clamps
 * the result to `max_delay_ms`. A small jitter factor (0.8x-1.2x) is
 * applied to avoid thundering-herd effects.
 *
 * @param config  - The retry configuration specifying the backoff strategy.
 * @param attempt - The current attempt number (1-based).
 * @returns Delay in milliseconds (with jitter applied).
 */
export function computeDelay(config: RetryConfig, attempt: number): number {
  const initialDelay = config.initial_delay_ms ?? DEFAULT_INITIAL_DELAY_MS;
  const maxDelay = config.max_delay_ms ?? DEFAULT_MAX_DELAY_MS;

  let delay: number;

  switch (config.backoff) {
    case 'fixed':
      delay = initialDelay;
      break;
    case 'linear':
      delay = initialDelay * attempt;
      break;
    case 'exponential':
      delay = initialDelay * Math.pow(2, attempt - 1);
      break;
    default: {
      // Fallback for unknown strategies — treat as fixed
      const _exhaustive: never = config.backoff;
      void _exhaustive;
      delay = initialDelay;
    }
  }

  // Clamp to max_delay_ms
  delay = Math.min(delay, maxDelay);

  // Add jitter: random factor between 0.8 and 1.2
  const jitter = 0.8 + Math.random() * 0.4;
  delay = Math.round(delay * jitter);

  return delay;
}

// ---------------------------------------------------------------------------
// DeadLetterEntry
// ---------------------------------------------------------------------------

/**
 * A record of a step execution that has permanently failed after exhausting
 * all retry attempts (or encountering a non-retriable error).
 */
export interface DeadLetterEntry {
  /** The identifier of the step that failed. */
  stepId: string;
  /** The execution run in which the failure occurred. */
  executionId: string;
  /** A human-readable description of the final error. */
  error: string;
  /** Total number of attempts made (including the initial attempt). */
  attempts: number;
  /** ISO-8601 timestamp of the last attempt. */
  lastAttemptAt: string;
  /** The input payload that was passed to the step. */
  payload: unknown;
}

// ---------------------------------------------------------------------------
// DeadLetterQueue
// ---------------------------------------------------------------------------

/**
 * In-memory dead letter queue for steps that have permanently failed.
 *
 * Stores {@link DeadLetterEntry} records so that operators can inspect,
 * replay, or discard failed work items. A production implementation would
 * back this with a durable store; this version is intentionally kept
 * simple for the initial engine.
 */
export class DeadLetterQueue {
  /** Internal list of dead letter entries. */
  #entries: DeadLetterEntry[] = [];

  /**
   * Add a failed step entry to the dead letter queue.
   *
   * @param entry - The dead letter entry to store.
   */
  add(entry: DeadLetterEntry): void {
    this.#entries.push(entry);
  }

  /**
   * List dead letter entries, optionally filtered by execution ID.
   *
   * @param executionId - If provided, only entries for this execution are returned.
   * @returns An array of matching {@link DeadLetterEntry} records.
   */
  list(executionId?: string): DeadLetterEntry[] {
    if (executionId !== undefined) {
      return this.#entries.filter((e) => e.executionId === executionId);
    }
    return [...this.#entries];
  }

  /**
   * Return the total number of entries in the dead letter queue.
   */
  size(): number {
    return this.#entries.length;
  }

  /**
   * Remove entries from the dead letter queue.
   *
   * @param executionId - If provided, only entries for this execution are
   *   removed. Otherwise **all** entries are cleared.
   */
  clear(executionId?: string): void {
    if (executionId !== undefined) {
      this.#entries = this.#entries.filter((e) => e.executionId !== executionId);
    } else {
      this.#entries = [];
    }
  }
}

// ---------------------------------------------------------------------------
// RetryHandler
// ---------------------------------------------------------------------------

/** Options for constructing a {@link RetryHandler}. */
export interface RetryHandlerOptions {
  /** Default retry configuration applied when a step does not specify its own. */
  defaultConfig?: RetryConfig;
  /** Dead letter queue for permanently failed steps. */
  deadLetterQueue?: DeadLetterQueue;
}

/**
 * Executes asynchronous operations with configurable retry logic.
 *
 * Wraps a function call in a retry loop that respects the backoff strategy,
 * distinguishes retriable from permanent failures, and routes permanently
 * failed work to a {@link DeadLetterQueue}.
 *
 * @example
 * ```ts
 * const dlq = new DeadLetterQueue();
 * const handler = new RetryHandler({
 *   defaultConfig: { max_attempts: 3, backoff: 'exponential', initial_delay_ms: 500 },
 *   deadLetterQueue: dlq,
 * });
 *
 * handler.onRetry = (stepId, attempt, max, delay, err) => {
 *   console.log(`Retrying ${stepId}: attempt ${attempt}/${max} in ${delay}ms`);
 * };
 *
 * const result = await handler.executeWithRetry(
 *   'fetch-data',
 *   'exec-123',
 *   () => fetchFromApi(),
 * );
 * ```
 */
export class RetryHandler {
  /** Default retry configuration. */
  readonly #defaultConfig: RetryConfig;
  /** Dead letter queue instance (may be undefined if not provided). */
  readonly #dlq: DeadLetterQueue | undefined;

  /**
   * Optional callback invoked before each retry attempt.
   *
   * Useful for logging, metrics, or emitting events.
   *
   * @param stepId      - The identifier of the step being retried.
   * @param attempt     - The upcoming attempt number (1-based).
   * @param maxAttempts - The maximum number of attempts configured.
   * @param delayMs     - The delay in milliseconds before the retry.
   * @param error       - The error that triggered the retry.
   */
  onRetry?: (
    stepId: string,
    attempt: number,
    maxAttempts: number,
    delayMs: number,
    error: Error,
  ) => void;

  constructor(options: RetryHandlerOptions = {}) {
    this.#defaultConfig = options.defaultConfig ?? {
      max_attempts: 3,
      backoff: 'exponential',
      initial_delay_ms: DEFAULT_INITIAL_DELAY_MS,
      max_delay_ms: DEFAULT_MAX_DELAY_MS,
    };
    this.#dlq = options.deadLetterQueue;
  }

  /**
   * Execute a function with retry logic.
   *
   * Attempts `fn()` up to `config.max_attempts` times. On each failure:
   * - If the error is **not retriable**, it is immediately sent to the DLQ
   *   and re-thrown.
   * - If the error **is retriable** and attempts remain, the handler waits
   *   for the computed backoff delay and tries again.
   * - If all attempts are exhausted, the error is sent to the DLQ and
   *   re-thrown.
   *
   * @typeParam T - The return type of the function being retried.
   * @param stepId      - Identifier of the step (used for DLQ entries and callbacks).
   * @param executionId - Identifier of the execution run.
   * @param fn          - The async function to execute.
   * @param config      - Optional per-step retry configuration override.
   * @returns The successful result of `fn()`.
   * @throws The last error encountered if all retries are exhausted or the
   *   error is not retriable.
   */
  async executeWithRetry<T>(
    stepId: string,
    executionId: string,
    fn: () => Promise<T>,
    config?: RetryConfig,
  ): Promise<T> {
    const effectiveConfig = config ?? this.#defaultConfig;
    const maxAttempts = effectiveConfig.max_attempts;

    let lastError: Error | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));

        const retriable = RetryableError.isRetriable(err);

        // Non-retriable error: go straight to DLQ
        if (!retriable) {
          this.#addToDeadLetterQueue(stepId, executionId, lastError, attempt);
          throw lastError;
        }

        // Retriable but no more attempts left
        if (attempt >= maxAttempts) {
          this.#addToDeadLetterQueue(stepId, executionId, lastError, attempt);
          throw lastError;
        }

        // Compute delay and wait before retrying
        const delayMs = computeDelay(effectiveConfig, attempt);

        // Invoke the onRetry callback if configured
        if (this.onRetry) {
          this.onRetry(stepId, attempt + 1, maxAttempts, delayMs, lastError);
        }

        await this.#sleep(delayMs);
      }
    }

    // Should not be reachable, but satisfy the type checker
    /* istanbul ignore next */
    throw lastError ?? new Error('executeWithRetry: unexpected state');
  }

  /**
   * Add a failed step to the dead letter queue (if one is configured).
   */
  #addToDeadLetterQueue(
    stepId: string,
    executionId: string,
    error: Error,
    attempts: number,
  ): void {
    if (!this.#dlq) return;

    this.#dlq.add({
      stepId,
      executionId,
      error: error.message,
      attempts,
      lastAttemptAt: new Date().toISOString(),
      payload: undefined,
    });
  }

  /**
   * Sleep for the given number of milliseconds.
   * Extracted to a method so it can be overridden in tests.
   */
  #sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
