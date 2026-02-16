/**
 * Permission system types for the Vertebra workflow engine.
 */

import type { PermissionGrant } from '../storage/types.js';

/** Granularity levels for permissions. */
export type PermissionLevel = 'read' | 'write' | 'execute' | 'admin';

/** Risk classification for a permission request. */
export type RiskLevel = 'normal' | 'sensitive' | 'critical';

/**
 * Describes a permission that a workflow requires in order to run,
 * along with its risk classification and a human-readable description.
 */
export interface PermissionRequest {
  /** Permission string (e.g. "issues:write"). */
  permission: string;
  /** Risk level associated with this permission. */
  riskLevel: RiskLevel;
  /** Human-readable description of why this permission is needed. */
  description: string;
}

/**
 * Result of a single permission check, indicating whether the
 * permission was granted and optionally including the matching grant.
 */
export interface PermissionCheck {
  /** Whether the permission is currently granted. */
  granted: boolean;
  /** The permission string that was checked. */
  permission: string;
  /** The matching grant record, present only when `granted` is true. */
  grant?: PermissionGrant;
}
