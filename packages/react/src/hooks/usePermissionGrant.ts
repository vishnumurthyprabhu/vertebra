import { useCallback, useState } from 'react';
import type { PermissionDecision, PermissionRequest } from '../types.js';

/**
 * Callback options supplied to {@link usePermissionGrant}.
 */
export interface UsePermissionGrantOptions {
  permissions: PermissionRequest[];
  onGrant?: (decisions: PermissionDecision[]) => void;
  onDeny?: () => void;
}

export interface UsePermissionGrantReturn {
  /** Map of permission name -> granted (true/false). */
  grants: Record<string, boolean>;
  /** Toggle a single permission on or off. */
  togglePermission: (permission: string) => void;
  /** Grant all permissions. */
  grantAll: () => void;
  /** Deny (un-grant) all optional permissions; required ones stay granted. */
  denyAll: () => void;
  /** Submit the current decisions — calls onGrant if all required permissions are granted. */
  submit: () => void;
  /** Reset all grants to initial state (required = true, optional = false). */
  reset: () => void;
  /** Build the current PermissionDecision array. */
  getDecisions: () => PermissionDecision[];
  /** Whether all required permissions are currently granted. */
  canSubmit: boolean;
}

/**
 * Build the default grant map: required permissions start granted, optional
 * ones start un-granted.
 */
function buildInitialGrants(
  permissions: PermissionRequest[],
): Record<string, boolean> {
  const grants: Record<string, boolean> = {};
  for (const p of permissions) {
    grants[p.permission] = p.required;
  }
  return grants;
}

/**
 * Pure state-machine hook for the permission grant UI.
 *
 * Manages toggle state for each permission and validates that all required
 * permissions are granted before allowing submission.
 */
export function usePermissionGrant(
  options: UsePermissionGrantOptions,
): UsePermissionGrantReturn {
  const { permissions, onGrant, onDeny } = options;

  const [grants, setGrants] = useState<Record<string, boolean>>(() =>
    buildInitialGrants(permissions),
  );

  const togglePermission = useCallback((permission: string) => {
    setGrants((prev) => ({
      ...prev,
      [permission]: !prev[permission],
    }));
  }, []);

  const grantAll = useCallback(() => {
    setGrants((prev) => {
      const next: Record<string, boolean> = { ...prev };
      for (const key of Object.keys(next)) {
        next[key] = true;
      }
      return next;
    });
  }, []);

  const denyAll = useCallback(() => {
    setGrants(() => {
      const next: Record<string, boolean> = {};
      for (const p of permissions) {
        // Required permissions stay granted; optional ones are denied.
        next[p.permission] = p.required;
      }
      return next;
    });
  }, [permissions]);

  const getDecisions = useCallback((): PermissionDecision[] => {
    return permissions.map((p) => ({
      permission: p.permission,
      granted: !!grants[p.permission],
    }));
  }, [permissions, grants]);

  const canSubmit = permissions
    .filter((p) => p.required)
    .every((p) => grants[p.permission]);

  const submit = useCallback(() => {
    if (!canSubmit) return;
    const decisions = permissions.map((p) => ({
      permission: p.permission,
      granted: !!grants[p.permission],
    }));
    onGrant?.(decisions);
  }, [canSubmit, permissions, grants, onGrant]);

  const reset = useCallback(() => {
    setGrants(buildInitialGrants(permissions));
  }, [permissions]);

  return {
    grants,
    togglePermission,
    grantAll,
    denyAll,
    submit,
    reset,
    getDecisions,
    canSubmit,
  };
}
