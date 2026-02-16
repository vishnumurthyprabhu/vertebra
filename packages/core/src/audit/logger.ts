/**
 * AuditLogger — append-only audit trail for the Vertebra engine.
 *
 * This implementation stores entries in memory. The interface is designed
 * so that a SQLite-backed (or other persistent) implementation can be
 * swapped in later without changing consumer code.
 */

import type { StorageAdapter } from '../storage/interface.js';
import type { AuditEntry, AuditEventType, AuditQuery } from './types.js';

/** Options accepted by the {@link AuditLogger} constructor. */
export interface AuditLoggerOptions {
  /** Storage adapter (reserved for future persistent backing). */
  storage: StorageAdapter;
}

/**
 * Append-only audit logger for permission grants, revocations,
 * workflow activations, execution failures, and security violations.
 *
 * Entries are queryable by userId, workflowId, time range, and more.
 */
export class AuditLogger {
  /** In-memory append-only log. */
  readonly #entries: AuditEntry[] = [];

  /** Retained for future use when persistence is added. */
  readonly #storage: StorageAdapter;

  /**
   * Create a new AuditLogger.
   *
   * @param options - Configuration including the storage adapter.
   */
  constructor(options: AuditLoggerOptions) {
    this.#storage = options.storage;
  }

  /**
   * Record a new audit event.
   *
   * Generates a unique id and ISO timestamp automatically, appends the
   * entry to the in-memory log, and returns the complete entry.
   *
   * @param entry - Event data (id and timestamp are generated).
   * @returns The complete {@link AuditEntry} with id and timestamp.
   */
  log(entry: Omit<AuditEntry, 'id' | 'timestamp'>): AuditEntry {
    const full: AuditEntry = {
      ...entry,
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    };
    this.#entries.push(full);
    return full;
  }

  /**
   * Query audit entries matching the given criteria.
   *
   * Results are sorted by timestamp descending (most recent first).
   * Supports filtering by userId, workflowId, executionId, eventType,
   * and time range (startTime / endTime inclusive). Pagination via
   * limit and offset.
   *
   * @param query - Filter and pagination parameters.
   * @returns Matching entries sorted by timestamp descending.
   */
  query(query: AuditQuery): AuditEntry[] {
    let results = this.#filter(query);

    // Sort descending by timestamp.
    results.sort((a, b) => (a.timestamp > b.timestamp ? -1 : a.timestamp < b.timestamp ? 1 : 0));

    // Pagination.
    const offset = query.offset ?? 0;
    if (offset > 0) {
      results = results.slice(offset);
    }
    if (query.limit !== undefined && query.limit >= 0) {
      results = results.slice(0, query.limit);
    }

    return results;
  }

  /**
   * Convenience method to retrieve audit entries for a specific user.
   *
   * @param userId - The user to look up.
   * @param limit  - Maximum entries to return.
   * @returns Matching entries sorted by timestamp descending.
   */
  getByUser(userId: string, limit?: number): AuditEntry[] {
    return this.query({ userId, limit });
  }

  /**
   * Convenience method to retrieve audit entries for a specific workflow.
   *
   * @param workflowId - The workflow to look up.
   * @param limit      - Maximum entries to return.
   * @returns Matching entries sorted by timestamp descending.
   */
  getByWorkflow(workflowId: string, limit?: number): AuditEntry[] {
    return this.query({ workflowId, limit });
  }

  /**
   * Retrieve all security-relevant events (security violations and
   * permission denials).
   *
   * @param limit - Maximum entries to return.
   * @returns Matching entries sorted by timestamp descending.
   */
  getSecurityViolations(limit?: number): AuditEntry[] {
    return this.query({
      eventType: ['security.violation', 'permission.denied'],
      limit,
    });
  }

  /**
   * Count entries matching the given query. If no query is provided,
   * returns the total number of entries in the log.
   *
   * @param query - Optional filter criteria.
   * @returns Number of matching entries.
   */
  count(query?: AuditQuery): number {
    if (!query) {
      return this.#entries.length;
    }
    return this.#filter(query).length;
  }

  // ── Private helpers ────────────────────────────────────────────────

  /**
   * Apply all query filters to the in-memory entry list.
   *
   * @param query - Filter criteria.
   * @returns Filtered (but unsorted, unpaginated) entries.
   */
  #filter(query: AuditQuery): AuditEntry[] {
    let results = [...this.#entries];

    if (query.userId !== undefined) {
      results = results.filter((e) => e.userId === query.userId);
    }

    if (query.workflowId !== undefined) {
      results = results.filter((e) => e.workflowId === query.workflowId);
    }

    if (query.executionId !== undefined) {
      results = results.filter((e) => e.executionId === query.executionId);
    }

    if (query.eventType !== undefined) {
      const types: AuditEventType[] = Array.isArray(query.eventType)
        ? query.eventType
        : [query.eventType];
      results = results.filter((e) => types.includes(e.eventType));
    }

    if (query.startTime !== undefined) {
      results = results.filter((e) => e.timestamp >= query.startTime!);
    }

    if (query.endTime !== undefined) {
      results = results.filter((e) => e.timestamp <= query.endTime!);
    }

    return results;
  }
}
