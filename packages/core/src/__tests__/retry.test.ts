/**
 * Tests for RetryHandler, RetryableError, computeDelay, and DeadLetterQueue.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  RetryableError,
  computeDelay,
  DeadLetterQueue,
  RetryHandler,
} from '../engine/retry.js';
import type { RetryConfig } from '../wdl/types.js';

// ---------------------------------------------------------------------------
// RetryableError.isRetriable()
// ---------------------------------------------------------------------------

describe('RetryableError.isRetriable()', () => {
  it('returns true for a RetryableError with retriable=true', () => {
    const err = new RetryableError('temp failure', true);
    expect(RetryableError.isRetriable(err)).toBe(true);
  });

  it('returns false for a RetryableError with retriable=false', () => {
    const err = new RetryableError('permanent failure', false);
    expect(RetryableError.isRetriable(err)).toBe(false);
  });

  it('classifies 5xx HTTP status as retriable', () => {
    expect(RetryableError.isRetriable({ status: 500 })).toBe(true);
    expect(RetryableError.isRetriable({ status: 502 })).toBe(true);
    expect(RetryableError.isRetriable({ status: 503 })).toBe(true);
    expect(RetryableError.isRetriable({ statusCode: 599 })).toBe(true);
  });

  it('classifies 4xx HTTP status as not retriable', () => {
    expect(RetryableError.isRetriable({ status: 400 })).toBe(false);
    expect(RetryableError.isRetriable({ status: 401 })).toBe(false);
    expect(RetryableError.isRetriable({ status: 404 })).toBe(false);
    expect(RetryableError.isRetriable({ statusCode: 422 })).toBe(false);
  });

  it('classifies network error codes as retriable', () => {
    expect(RetryableError.isRetriable({ code: 'ECONNREFUSED' })).toBe(true);
    expect(RetryableError.isRetriable({ code: 'ETIMEDOUT' })).toBe(true);
    expect(RetryableError.isRetriable({ code: 'ECONNRESET' })).toBe(true);
  });

  it('returns false for a plain Error without status or code', () => {
    expect(RetryableError.isRetriable(new Error('generic'))).toBe(false);
  });

  it('returns false for non-object values', () => {
    expect(RetryableError.isRetriable(null)).toBe(false);
    expect(RetryableError.isRetriable(undefined)).toBe(false);
    expect(RetryableError.isRetriable('string error')).toBe(false);
    expect(RetryableError.isRetriable(42)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// computeDelay()
// ---------------------------------------------------------------------------

describe('computeDelay()', () => {
  // Use a seeded random to make jitter deterministic in range checks
  it('returns fixed delay for "fixed" backoff', () => {
    const config: RetryConfig = { max_attempts: 3, backoff: 'fixed', initial_delay_ms: 1000 };
    const delay = computeDelay(config, 1);
    // With jitter: 1000 * [0.8, 1.2] => [800, 1200]
    expect(delay).toBeGreaterThanOrEqual(800);
    expect(delay).toBeLessThanOrEqual(1200);

    // Same for attempt 5 (fixed doesn't change with attempt)
    const delay5 = computeDelay(config, 5);
    expect(delay5).toBeGreaterThanOrEqual(800);
    expect(delay5).toBeLessThanOrEqual(1200);
  });

  it('increases linearly for "linear" backoff', () => {
    const config: RetryConfig = { max_attempts: 5, backoff: 'linear', initial_delay_ms: 1000 };
    const delay1 = computeDelay(config, 1); // 1000 * 1 = 1000
    const delay3 = computeDelay(config, 3); // 1000 * 3 = 3000

    // delay3 base is 3x delay1 base, so with jitter the ranges should reflect that
    expect(delay1).toBeGreaterThanOrEqual(800);
    expect(delay1).toBeLessThanOrEqual(1200);
    expect(delay3).toBeGreaterThanOrEqual(2400);
    expect(delay3).toBeLessThanOrEqual(3600);
  });

  it('doubles for "exponential" backoff', () => {
    const config: RetryConfig = { max_attempts: 5, backoff: 'exponential', initial_delay_ms: 1000 };
    // Attempt 1: 1000 * 2^0 = 1000
    // Attempt 3: 1000 * 2^2 = 4000
    const delay1 = computeDelay(config, 1);
    const delay3 = computeDelay(config, 3);

    expect(delay1).toBeGreaterThanOrEqual(800);
    expect(delay1).toBeLessThanOrEqual(1200);
    expect(delay3).toBeGreaterThanOrEqual(3200);
    expect(delay3).toBeLessThanOrEqual(4800);
  });

  it('clamps to max_delay_ms', () => {
    const config: RetryConfig = {
      max_attempts: 10,
      backoff: 'exponential',
      initial_delay_ms: 1000,
      max_delay_ms: 5000,
    };
    // Attempt 10: 1000 * 2^9 = 512000, clamped to 5000
    const delay = computeDelay(config, 10);
    expect(delay).toBeLessThanOrEqual(6000); // 5000 * 1.2 jitter
  });

  it('uses defaults when initial_delay_ms and max_delay_ms are omitted', () => {
    const config: RetryConfig = { max_attempts: 3, backoff: 'fixed' };
    const delay = computeDelay(config, 1);
    // Default initial_delay_ms = 1000
    expect(delay).toBeGreaterThanOrEqual(800);
    expect(delay).toBeLessThanOrEqual(1200);
  });
});

// ---------------------------------------------------------------------------
// DeadLetterQueue
// ---------------------------------------------------------------------------

describe('DeadLetterQueue', () => {
  let dlq: DeadLetterQueue;

  const entry1 = {
    stepId: 'step-a',
    executionId: 'exec-1',
    error: 'failed',
    attempts: 3,
    lastAttemptAt: '2025-01-01T00:00:00Z',
    payload: { data: 1 },
  };

  const entry2 = {
    stepId: 'step-b',
    executionId: 'exec-2',
    error: 'timeout',
    attempts: 2,
    lastAttemptAt: '2025-01-01T00:01:00Z',
    payload: { data: 2 },
  };

  beforeEach(() => {
    dlq = new DeadLetterQueue();
  });

  it('starts empty', () => {
    expect(dlq.size()).toBe(0);
    expect(dlq.list()).toEqual([]);
  });

  it('add() and size() work correctly', () => {
    dlq.add(entry1);
    expect(dlq.size()).toBe(1);
    dlq.add(entry2);
    expect(dlq.size()).toBe(2);
  });

  it('list() returns all entries', () => {
    dlq.add(entry1);
    dlq.add(entry2);
    expect(dlq.list()).toEqual([entry1, entry2]);
  });

  it('list() filters by executionId', () => {
    dlq.add(entry1);
    dlq.add(entry2);
    expect(dlq.list('exec-1')).toEqual([entry1]);
    expect(dlq.list('exec-2')).toEqual([entry2]);
    expect(dlq.list('exec-none')).toEqual([]);
  });

  it('clear() removes all entries', () => {
    dlq.add(entry1);
    dlq.add(entry2);
    dlq.clear();
    expect(dlq.size()).toBe(0);
  });

  it('clear(executionId) removes only entries for that execution', () => {
    dlq.add(entry1);
    dlq.add(entry2);
    dlq.clear('exec-1');
    expect(dlq.size()).toBe(1);
    expect(dlq.list()).toEqual([entry2]);
  });
});

// ---------------------------------------------------------------------------
// RetryHandler
// ---------------------------------------------------------------------------

describe('RetryHandler', () => {
  it('returns the result on first success', async () => {
    const handler = new RetryHandler({
      defaultConfig: { max_attempts: 3, backoff: 'fixed', initial_delay_ms: 10 },
    });

    const result = await handler.executeWithRetry('step-1', 'exec-1', async () => 'ok');
    expect(result).toBe('ok');
  });

  it('retries on retriable errors and eventually succeeds', async () => {
    const dlq = new DeadLetterQueue();
    const handler = new RetryHandler({
      defaultConfig: { max_attempts: 3, backoff: 'fixed', initial_delay_ms: 1 },
      deadLetterQueue: dlq,
    });

    let attempts = 0;
    const result = await handler.executeWithRetry('step-1', 'exec-1', async () => {
      attempts++;
      if (attempts < 3) {
        throw new RetryableError('temp fail', true);
      }
      return 'success';
    });

    expect(result).toBe('success');
    expect(attempts).toBe(3);
    expect(dlq.size()).toBe(0); // No DLQ entry since it eventually succeeded
  });

  it('stops on non-retriable errors and adds to DLQ', async () => {
    const dlq = new DeadLetterQueue();
    const handler = new RetryHandler({
      defaultConfig: { max_attempts: 3, backoff: 'fixed', initial_delay_ms: 1 },
      deadLetterQueue: dlq,
    });

    await expect(
      handler.executeWithRetry('step-1', 'exec-1', async () => {
        const err = new Error('bad request') as Error & { status: number };
        err.status = 400;
        throw err;
      }),
    ).rejects.toThrow('bad request');

    expect(dlq.size()).toBe(1);
    expect(dlq.list()[0]!.stepId).toBe('step-1');
    expect(dlq.list()[0]!.attempts).toBe(1);
  });

  it('adds to DLQ when all retries exhausted', async () => {
    const dlq = new DeadLetterQueue();
    const handler = new RetryHandler({
      defaultConfig: { max_attempts: 2, backoff: 'fixed', initial_delay_ms: 1 },
      deadLetterQueue: dlq,
    });

    await expect(
      handler.executeWithRetry('step-1', 'exec-1', async () => {
        throw new RetryableError('server error', true);
      }),
    ).rejects.toThrow('server error');

    expect(dlq.size()).toBe(1);
    expect(dlq.list()[0]!.attempts).toBe(2);
  });

  it('invokes onRetry callback before each retry', async () => {
    const handler = new RetryHandler({
      defaultConfig: { max_attempts: 3, backoff: 'fixed', initial_delay_ms: 1 },
    });

    const retryCalls: Array<{ stepId: string; attempt: number }> = [];
    handler.onRetry = (stepId, attempt) => {
      retryCalls.push({ stepId, attempt });
    };

    let attempts = 0;
    await handler.executeWithRetry('step-1', 'exec-1', async () => {
      attempts++;
      if (attempts < 3) {
        throw new RetryableError('temp', true);
      }
      return 'done';
    });

    expect(retryCalls).toEqual([
      { stepId: 'step-1', attempt: 2 },
      { stepId: 'step-1', attempt: 3 },
    ]);
  });

  it('uses per-step config when provided', async () => {
    const handler = new RetryHandler({
      defaultConfig: { max_attempts: 1, backoff: 'fixed', initial_delay_ms: 1 },
    });

    let attempts = 0;
    const result = await handler.executeWithRetry(
      'step-1',
      'exec-1',
      async () => {
        attempts++;
        if (attempts < 2) throw new RetryableError('temp', true);
        return 'ok';
      },
      { max_attempts: 3, backoff: 'fixed', initial_delay_ms: 1 },
    );

    expect(result).toBe('ok');
    expect(attempts).toBe(2);
  });

  it('uses default config when constructed without options', async () => {
    const handler = new RetryHandler();
    // Should use default: max_attempts=3, exponential, 1000ms initial
    const result = await handler.executeWithRetry('step-1', 'exec-1', async () => 'ok');
    expect(result).toBe('ok');
  });

  it('does not add to DLQ when no DLQ is configured', async () => {
    const handler = new RetryHandler({
      defaultConfig: { max_attempts: 1, backoff: 'fixed', initial_delay_ms: 1 },
      // No deadLetterQueue provided
    });

    await expect(
      handler.executeWithRetry('step-1', 'exec-1', async () => {
        const err = new Error('fail') as Error & { status: number };
        err.status = 400;
        throw err;
      }),
    ).rejects.toThrow('fail');
    // No assertion on DLQ since it doesn't exist - just verify no crash
  });

  it('correctly classifies ENOTFOUND as retriable', () => {
    expect(RetryableError.isRetriable({ code: 'ENOTFOUND' })).toBe(true);
  });

  it('correctly classifies ECONNABORTED as retriable', () => {
    expect(RetryableError.isRetriable({ code: 'ECONNABORTED' })).toBe(true);
  });

  it('correctly classifies 429 as not retriable by default', () => {
    expect(RetryableError.isRetriable({ status: 429 })).toBe(false);
  });

  it('retry handler throws the original error after exhausting attempts', async () => {
    const handler = new RetryHandler({
      defaultConfig: { max_attempts: 2, backoff: 'fixed', initial_delay_ms: 1 },
    });

    const specificError = new RetryableError('specific retriable error', true);
    await expect(
      handler.executeWithRetry('step-1', 'exec-1', async () => {
        throw specificError;
      }),
    ).rejects.toThrow('specific retriable error');
  });
});
