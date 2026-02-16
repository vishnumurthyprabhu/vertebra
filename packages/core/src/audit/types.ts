/**
 * Types for the Vertebra audit log subsystem.
 *
 * The audit log provides an append-only trail of permission changes,
 * workflow lifecycle events, execution outcomes, and security violations.
 */

/** Discriminated event types tracked by the audit log. */
export type AuditEventType =
  | 'permission.granted'
  | 'permission.revoked'
  | 'permission.denied'
  | 'workflow.activated'
  | 'workflow.deactivated'
  | 'execution.started'
  | 'execution.completed'
  | 'execution.failed'
  | 'security.violation'
  | 'token.stored'
  | 'token.refreshed'
  | 'token.revoked';

/** A single immutable record in the audit trail. */
export interface AuditEntry {
  /** Unique identifier (crypto.randomUUID). */
  id: string;
  /** ISO-8601 timestamp of when the event was recorded. */
  timestamp: string;
  /** The category of event that occurred. */
  eventType: AuditEventType;
  /** The user who performed or was affected by the action. */
  userId: string;
  /** Associated workflow, if applicable. */
  workflowId?: string;
  /** Associated execution run, if applicable. */
  executionId?: string;
  /** Arbitrary structured metadata about the event. */
  details: Record<string, unknown>;
  /** IP address or system identifier that originated the event. */
  source?: string;
}

/** Filtering criteria for querying audit entries. */
export interface AuditQuery {
  /** Filter by user. */
  userId?: string;
  /** Filter by workflow. */
  workflowId?: string;
  /** Filter by execution. */
  executionId?: string;
  /** Filter by one or more event types. */
  eventType?: AuditEventType | AuditEventType[];
  /** Inclusive lower bound (ISO-8601). */
  startTime?: string;
  /** Inclusive upper bound (ISO-8601). */
  endTime?: string;
  /** Maximum number of entries to return. */
  limit?: number;
  /** Number of entries to skip (for pagination). */
  offset?: number;
}
