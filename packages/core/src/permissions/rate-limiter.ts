/**
 * Rate limiter for workflow executions — configurable per-workflow,
 * per-user limits enforced at execution time.
 *
 * Supports three built-in windows (per-run, per-hour, per-day) as well as
 * an arbitrary custom window.  Uses a sliding-window algorithm that
 * automatically evicts expired entries.
 *
 * Two modes of operation:
 * 1. **In-memory** (default) — timestamps are held in a Map; fast but lost
 *    on restart.
 * 2. **Persistent** — when a {@link StorageAdapter} is provided, counters
 *    are persisted to durable storage, surviving restarts and supporting
 *    multi-instance deployments.
 */

import type { StorageAdapter } from '../storage/interface.js';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/**
 * Rate limit thresholds for a single workflow (or workflow + permission).
 */
export interface RateLimitConfig {
  /** Maximum API calls allowed within a single workflow run. */
  maxPerRun?: number;
  /** Maximum executions per hour, per user, per workflow. */
  maxPerHour?: number;
  /** Maximum executions per day, per user, per workflow. */
  maxPerDay?: number;
  /** Custom window size in milliseconds (alternative to hour/day). */
  windowMs?: number;
  /** Maximum executions within the custom window. */
  maxPerWindow?: number;
}

// ---------------------------------------------------------------------------
// Result
// ---------------------------------------------------------------------------

/**
 * Outcome of a single rate-limit check against one window.
 */
export interface RateLimitResult {
  /** Whether the action is allowed under this window's limit. */
  allowed: boolean;
  /** Number of remaining actions before the limit is reached. */
  remaining: number;
  /** ISO-8601 timestamp indicating when the window resets. */
  resetAt: string;
  /** The configured limit for this window. */
  limit: number;
}

// ---------------------------------------------------------------------------
// Error
// ---------------------------------------------------------------------------

/**
 * Thrown when a user exceeds the configured rate limit for a workflow.
 */
export class RateLimitExceededError extends Error {
  /** The user whose limit was exceeded. */
  readonly userId: string;
  /** The workflow that was being executed. */
  readonly workflowId: string;
  /** The limit that was exceeded. */
  readonly limit: number;
  /** The window that was exceeded (e.g. "hour", "day", "run"). */
  readonly window: string;
  /** ISO-8601 timestamp when the limit resets. */
  readonly resetAt: string;

  constructor(params: {
    userId: string;
    workflowId: string;
    limit: number;
    window: string;
    resetAt: string;
  }) {
    super(
      `Rate limit exceeded: user "${params.userId}" exceeded ${params.limit} ` +
        `per ${params.window} for workflow "${params.workflowId}" ` +
        `(resets at ${params.resetAt})`,
    );
    this.name = 'RateLimitExceededError';
    this.userId = params.userId;
    this.workflowId = params.workflowId;
    this.limit = params.limit;
    this.window = params.window;
    this.resetAt = params.resetAt;
  }
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** One hour in milliseconds. */
const ONE_HOUR_MS = 60 * 60 * 1000;

/** One day in milliseconds. */
const ONE_DAY_MS = 24 * ONE_HOUR_MS;

/** Window durations keyed by window name. */
const WINDOW_DURATIONS: Record<string, number> = {
  run: 0, // "run" is a special case — not time-based
  hour: ONE_HOUR_MS,
  day: ONE_DAY_MS,
};

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

/**
 * Constructor options for {@link RateLimiter}.
 */
export interface RateLimiterOptions {
  /**
   * Default rate limit config applied to all workflows that do not have
   * an explicit entry in `configs`.
   */
  defaultConfig?: RateLimitConfig;
  /**
   * Per-workflow (or per-workflow-permission) rate limit configs.
   * Keys are either a plain `workflowId` or `${workflowId}:${permission}`.
   */
  configs?: Map<string, RateLimitConfig>;
  /**
   * Optional storage adapter for persisting rate-limit counters.
   * When omitted, counters are held in memory only.
   */
  storage?: StorageAdapter;
  /**
   * Interval in milliseconds between automatic cleanup sweeps of stale
   * in-memory entries. Only applies to in-memory mode.
   * Defaults to 0 (cleanup runs inline on every `record()` call).
   */
  cleanupIntervalMs?: number;
}

// ---------------------------------------------------------------------------
// RateLimiter
// ---------------------------------------------------------------------------

/**
 * Sliding-window rate limiter for Vertebra workflow executions.
 *
 * SaaS developers configure limits per permission / per workflow and the
 * limiter enforces them at execution time, preventing abuse from runaway
 * workflows.
 *
 * @example
 * ```ts
 * // In-memory mode:
 * const limiter = new RateLimiter({
 *   defaultConfig: { maxPerHour: 100, maxPerDay: 1000 },
 * });
 *
 * // Persistent mode (survives restarts):
 * const limiter = new RateLimiter({
 *   defaultConfig: { maxPerHour: 100, maxPerDay: 1000 },
 *   storage: sqliteAdapter,
 * });
 *
 * // Before executing a workflow:
 * await limiter.enforce('user-1', 'wf-abc');
 * await limiter.record('user-1', 'wf-abc');
 * ```
 */
export class RateLimiter {
  /** Default config used when no workflow-specific config is found. */
  readonly #defaultConfig: RateLimitConfig;

  /** Workflow-specific (or workflow:permission) configs. */
  readonly #configs: Map<string, RateLimitConfig>;

  /** Optional persistent storage adapter. */
  readonly #storage: StorageAdapter | undefined;

  /**
   * In-memory recorded action timestamps keyed by `${userId}:${workflowId}`.
   * Each value is an array of Unix-epoch timestamps (ms).
   * Only used when no storage adapter is provided.
   */
  readonly #records: Map<string, number[]> = new Map();

  /** Tracks when the last in-memory cleanup ran. */
  #lastCleanup: number = 0;

  /** Minimum interval between cleanup sweeps (ms). */
  readonly #cleanupIntervalMs: number;

  constructor(options: RateLimiterOptions = {}) {
    this.#defaultConfig = options.defaultConfig ?? {};
    this.#configs = options.configs ?? new Map();
    this.#storage = options.storage;
    this.#cleanupIntervalMs = options.cleanupIntervalMs ?? 0;
  }

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  /**
   * Check whether a new action would be allowed under a specific window.
   *
   * @param userId     - The user performing the action.
   * @param workflowId - The workflow being executed.
   * @param window     - The rate-limit window to check.
   * @returns The rate-limit check result.
   */
  async check(
    userId: string,
    workflowId: string,
    window: 'run' | 'hour' | 'day',
  ): Promise<RateLimitResult> {
    const config = this.getConfig(workflowId);
    const limit = this.#limitForWindow(config, window);

    // If no limit is configured for this window, always allow.
    if (limit === undefined) {
      return {
        allowed: true,
        remaining: Infinity,
        resetAt: new Date(0).toISOString(),
        limit: Infinity,
      };
    }

    const now = Date.now();
    const durationMs = WINDOW_DURATIONS[window]!;

    let count: number;
    let oldestInWindow: number | null;
    let resetAt: Date;

    if (window === 'run') {
      // For "run" window, count all recorded timestamps (the caller is
      // expected to call `reset()` between runs).
      if (this.#storage) {
        // Use 0 as windowStart to count all events
        count = await this.#storage.countRateLimitEvents(userId, workflowId, 0);
      } else {
        const timestamps = this.#records.get(`${userId}:${workflowId}`) ?? [];
        count = timestamps.length;
      }
      resetAt = new Date(0); // run windows have no time-based reset
    } else {
      const windowStart = now - durationMs;

      if (this.#storage) {
        count = await this.#storage.countRateLimitEvents(
          userId,
          workflowId,
          windowStart,
        );
        oldestInWindow = await this.#storage.getOldestRateLimitEvent(
          userId,
          workflowId,
          windowStart,
        );
      } else {
        const timestamps = this.#records.get(`${userId}:${workflowId}`) ?? [];
        const inWindow = timestamps.filter((t) => t > windowStart);
        count = inWindow.length;
        oldestInWindow = inWindow.length > 0 ? Math.min(...inWindow) : null;
      }

      // Reset when the oldest in-window entry falls out.
      resetAt = oldestInWindow
        ? new Date(oldestInWindow + durationMs)
        : new Date(now + durationMs);
    }

    const remaining = Math.max(0, limit - count);
    const allowed = count < limit;

    return {
      allowed,
      remaining,
      resetAt: resetAt.toISOString(),
      limit,
    };
  }

  /**
   * Record a new action timestamp for the given user + workflow.
   *
   * @param userId     - The user performing the action.
   * @param workflowId - The workflow being executed.
   */
  async record(userId: string, workflowId: string): Promise<void> {
    const now = Date.now();

    if (this.#storage) {
      await this.#storage.recordRateLimitEvent(userId, workflowId, now);
      // Periodically clean up stale entries in storage.
      if (
        this.#cleanupIntervalMs === 0 ||
        now - this.#lastCleanup > this.#cleanupIntervalMs
      ) {
        const cutoff = now - ONE_DAY_MS;
        await this.#storage.cleanupRateLimitEvents(cutoff);
        this.#lastCleanup = now;
      }
    } else {
      const key = `${userId}:${workflowId}`;
      let timestamps = this.#records.get(key);
      if (!timestamps) {
        timestamps = [];
        this.#records.set(key, timestamps);
      }
      timestamps.push(now);

      // Periodically clean up stale entries.
      if (
        this.#cleanupIntervalMs === 0 ||
        now - this.#lastCleanup > this.#cleanupIntervalMs
      ) {
        this.#cleanup();
        this.#lastCleanup = now;
      }
    }
  }

  /**
   * Enforce all configured rate-limit windows for a user + workflow.
   *
   * Checks the `run`, `hour`, and `day` windows (plus any custom window)
   * in order and throws {@link RateLimitExceededError} on the first
   * exceeded limit.
   *
   * @param userId     - The user performing the action.
   * @param workflowId - The workflow being executed.
   * @throws {RateLimitExceededError} If any window limit is exceeded.
   */
  async enforce(userId: string, workflowId: string): Promise<void> {
    const config = this.getConfig(workflowId);

    // Check built-in windows in order of granularity.
    const windows: Array<'run' | 'hour' | 'day'> = ['run', 'hour', 'day'];

    for (const window of windows) {
      const limit = this.#limitForWindow(config, window);
      if (limit === undefined) {
        continue;
      }

      const result = await this.check(userId, workflowId, window);
      if (!result.allowed) {
        throw new RateLimitExceededError({
          userId,
          workflowId,
          limit: result.limit,
          window,
          resetAt: result.resetAt,
        });
      }
    }

    // Check custom window if configured.
    if (config.windowMs !== undefined && config.maxPerWindow !== undefined) {
      const result = await this.#checkCustomWindow(userId, workflowId, config);
      if (!result.allowed) {
        throw new RateLimitExceededError({
          userId,
          workflowId,
          limit: result.limit,
          window: `${config.windowMs}ms`,
          resetAt: result.resetAt,
        });
      }
    }
  }

  /**
   * Clear rate-limit state.
   *
   * - No arguments: clears everything.
   * - `userId` only: clears all records for that user.
   * - `userId` + `workflowId`: clears the specific key.
   * - `workflowId` only: clears all records matching the workflow.
   *
   * @param userId     - Optional user filter.
   * @param workflowId - Optional workflow filter.
   */
  async reset(userId?: string, workflowId?: string): Promise<void> {
    if (this.#storage) {
      await this.#storage.resetRateLimitEvents(userId, workflowId);
      return;
    }

    if (!userId && !workflowId) {
      this.#records.clear();
      return;
    }

    if (userId && workflowId) {
      this.#records.delete(`${userId}:${workflowId}`);
      return;
    }

    // Partial match — iterate and remove matching keys.
    const prefix = userId ? `${userId}:` : undefined;
    const suffix = workflowId ? `:${workflowId}` : undefined;

    for (const key of [...this.#records.keys()]) {
      if (prefix && key.startsWith(prefix)) {
        this.#records.delete(key);
      } else if (suffix && key.endsWith(suffix)) {
        this.#records.delete(key);
      }
    }
  }

  /**
   * Retrieve the rate-limit configuration for a workflow.
   *
   * Returns the workflow-specific config if one exists, otherwise falls
   * back to the default config.
   *
   * @param workflowId - The workflow to look up.
   * @returns The resolved rate-limit configuration.
   */
  getConfig(workflowId: string): RateLimitConfig {
    return this.#configs.get(workflowId) ?? this.#defaultConfig;
  }

  /**
   * Dynamically set or update the rate-limit configuration for a workflow.
   *
   * This allows SaaS developers to change rate limits at runtime, for
   * example when adjusting limits per permission or per plan tier.
   *
   * @param key    - Either a plain `workflowId` or `${workflowId}:${permission}`.
   * @param config - The rate-limit configuration to apply.
   */
  setConfig(key: string, config: RateLimitConfig): void {
    this.#configs.set(key, config);
  }

  /**
   * Remove a workflow-specific rate-limit configuration so that the
   * default config is used instead.
   *
   * @param key - Either a plain `workflowId` or `${workflowId}:${permission}`.
   * @returns `true` if a config was removed, `false` if none existed.
   */
  removeConfig(key: string): boolean {
    return this.#configs.delete(key);
  }

  /**
   * Get a summary of the current rate-limit status for a user + workflow
   * across all configured windows.
   *
   * Useful for dashboards and monitoring.
   *
   * @param userId     - The user to check.
   * @param workflowId - The workflow to check.
   * @returns An object mapping window names to their rate-limit results.
   */
  async getStatus(
    userId: string,
    workflowId: string,
  ): Promise<Record<string, RateLimitResult>> {
    const config = this.getConfig(workflowId);
    const status: Record<string, RateLimitResult> = {};

    const windows: Array<'run' | 'hour' | 'day'> = ['run', 'hour', 'day'];
    for (const window of windows) {
      const limit = this.#limitForWindow(config, window);
      if (limit !== undefined) {
        status[window] = await this.check(userId, workflowId, window);
      }
    }

    if (config.windowMs !== undefined && config.maxPerWindow !== undefined) {
      status[`custom_${config.windowMs}ms`] = await this.#checkCustomWindow(
        userId,
        workflowId,
        config,
      );
    }

    return status;
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  /**
   * Evict recorded timestamps older than 24 hours from all keys, and
   * remove keys that have no remaining entries.
   */
  #cleanup(): void {
    const cutoff = Date.now() - ONE_DAY_MS;

    for (const [key, timestamps] of this.#records) {
      const filtered = timestamps.filter((t) => t > cutoff);
      if (filtered.length === 0) {
        this.#records.delete(key);
      } else {
        this.#records.set(key, filtered);
      }
    }
  }

  /**
   * Return the configured limit for a built-in window, or `undefined` if
   * no limit is set.
   */
  #limitForWindow(
    config: RateLimitConfig,
    window: 'run' | 'hour' | 'day',
  ): number | undefined {
    switch (window) {
      case 'run':
        return config.maxPerRun;
      case 'hour':
        return config.maxPerHour;
      case 'day':
        return config.maxPerDay;
    }
  }

  /**
   * Check a custom window defined by `windowMs` and `maxPerWindow`.
   */
  async #checkCustomWindow(
    userId: string,
    workflowId: string,
    config: RateLimitConfig,
  ): Promise<RateLimitResult> {
    const windowMs = config.windowMs!;
    const limit = config.maxPerWindow!;
    const now = Date.now();
    const windowStart = now - windowMs;

    let count: number;
    let oldestInWindow: number | null;

    if (this.#storage) {
      count = await this.#storage.countRateLimitEvents(
        userId,
        workflowId,
        windowStart,
      );
      oldestInWindow = await this.#storage.getOldestRateLimitEvent(
        userId,
        workflowId,
        windowStart,
      );
    } else {
      const timestamps = this.#records.get(`${userId}:${workflowId}`) ?? [];
      const inWindow = timestamps.filter((t) => t > windowStart);
      count = inWindow.length;
      oldestInWindow = inWindow.length > 0 ? Math.min(...inWindow) : null;
    }

    const remaining = Math.max(0, limit - count);
    const allowed = count < limit;

    const resetAt = oldestInWindow
      ? new Date(oldestInWindow + windowMs)
      : new Date(now + windowMs);

    return {
      allowed,
      remaining,
      resetAt: resetAt.toISOString(),
      limit,
    };
  }
}
