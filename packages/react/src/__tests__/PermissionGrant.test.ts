/**
 * Tests for the permission grant state machine (usePermissionGrant hook logic)
 * and type-level correctness.
 *
 * These are pure unit tests that do not require a DOM environment — we exercise
 * the hook logic via a pure reducer model mirroring the hook's transitions.
 */
import { describe, it, expect, vi } from 'vitest';
import type { PermissionRequest, PermissionDecision } from '../types.js';

// ---------------------------------------------------------------------------
// Type-compilation tests
// ---------------------------------------------------------------------------

describe('PermissionGrant types compile correctly', () => {
  it('PermissionRequest accepts valid shape', () => {
    const perm: PermissionRequest = {
      permission: 'read:email',
      description: 'Read your email messages',
      riskLevel: 'normal',
      required: true,
    };
    expect(perm.permission).toBe('read:email');
    expect(perm.riskLevel).toBe('normal');
    expect(perm.required).toBe(true);
  });

  it('PermissionRequest riskLevel is a union of normal | sensitive | critical', () => {
    const levels: PermissionRequest['riskLevel'][] = [
      'normal',
      'sensitive',
      'critical',
    ];
    expect(levels).toHaveLength(3);
  });

  it('PermissionDecision accepts valid shape', () => {
    const decision: PermissionDecision = {
      permission: 'read:email',
      granted: true,
    };
    expect(decision.permission).toBe('read:email');
    expect(decision.granted).toBe(true);
  });

  it('PermissionDecision granted can be false', () => {
    const decision: PermissionDecision = {
      permission: 'write:files',
      granted: false,
    };
    expect(decision.granted).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// State machine tests (mirrors usePermissionGrant logic as pure functions)
// ---------------------------------------------------------------------------

/** Build initial grants: required = true, optional = false. */
function buildInitialGrants(
  permissions: PermissionRequest[],
): Record<string, boolean> {
  const grants: Record<string, boolean> = {};
  for (const p of permissions) {
    grants[p.permission] = p.required;
  }
  return grants;
}

function togglePermission(
  grants: Record<string, boolean>,
  permission: string,
): Record<string, boolean> {
  return { ...grants, [permission]: !grants[permission] };
}

function grantAll(grants: Record<string, boolean>): Record<string, boolean> {
  const next: Record<string, boolean> = {};
  for (const key of Object.keys(grants)) {
    next[key] = true;
  }
  return next;
}

function denyAll(
  permissions: PermissionRequest[],
): Record<string, boolean> {
  const next: Record<string, boolean> = {};
  for (const p of permissions) {
    next[p.permission] = p.required;
  }
  return next;
}

function getDecisions(
  permissions: PermissionRequest[],
  grants: Record<string, boolean>,
): PermissionDecision[] {
  return permissions.map((p) => ({
    permission: p.permission,
    granted: !!grants[p.permission],
  }));
}

function canSubmit(
  permissions: PermissionRequest[],
  grants: Record<string, boolean>,
): boolean {
  return permissions
    .filter((p) => p.required)
    .every((p) => grants[p.permission]);
}

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const samplePermissions: PermissionRequest[] = [
  {
    permission: 'read:email',
    description: 'Read your email messages',
    riskLevel: 'normal',
    required: true,
  },
  {
    permission: 'write:calendar',
    description: 'Create and modify calendar events',
    riskLevel: 'sensitive',
    required: true,
  },
  {
    permission: 'delete:files',
    description: 'Permanently delete files from your storage',
    riskLevel: 'critical',
    required: false,
  },
  {
    permission: 'read:contacts',
    description: 'Access your contact list',
    riskLevel: 'normal',
    required: false,
  },
];

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('permission grant state machine', () => {
  describe('initial state', () => {
    it('required permissions start granted', () => {
      const grants = buildInitialGrants(samplePermissions);
      expect(grants['read:email']).toBe(true);
      expect(grants['write:calendar']).toBe(true);
    });

    it('optional permissions start un-granted', () => {
      const grants = buildInitialGrants(samplePermissions);
      expect(grants['delete:files']).toBe(false);
      expect(grants['read:contacts']).toBe(false);
    });

    it('canSubmit is true when all required are granted initially', () => {
      const grants = buildInitialGrants(samplePermissions);
      expect(canSubmit(samplePermissions, grants)).toBe(true);
    });
  });

  describe('togglePermission', () => {
    it('toggles a permission from granted to un-granted', () => {
      const grants = buildInitialGrants(samplePermissions);
      const toggled = togglePermission(grants, 'read:email');
      expect(toggled['read:email']).toBe(false);
    });

    it('toggles a permission from un-granted to granted', () => {
      const grants = buildInitialGrants(samplePermissions);
      const toggled = togglePermission(grants, 'delete:files');
      expect(toggled['delete:files']).toBe(true);
    });

    it('does not affect other permissions', () => {
      const grants = buildInitialGrants(samplePermissions);
      const toggled = togglePermission(grants, 'read:email');
      expect(toggled['write:calendar']).toBe(true);
      expect(toggled['delete:files']).toBe(false);
      expect(toggled['read:contacts']).toBe(false);
    });

    it('double toggle returns to original state', () => {
      const grants = buildInitialGrants(samplePermissions);
      const toggled1 = togglePermission(grants, 'read:email');
      const toggled2 = togglePermission(toggled1, 'read:email');
      expect(toggled2['read:email']).toBe(true);
    });
  });

  describe('grantAll', () => {
    it('grants every permission', () => {
      const grants = buildInitialGrants(samplePermissions);
      const allGranted = grantAll(grants);
      for (const key of Object.keys(allGranted)) {
        expect(allGranted[key]).toBe(true);
      }
    });

    it('canSubmit is true after grantAll', () => {
      const grants = buildInitialGrants(samplePermissions);
      const allGranted = grantAll(grants);
      expect(canSubmit(samplePermissions, allGranted)).toBe(true);
    });
  });

  describe('denyAll', () => {
    it('denies optional permissions', () => {
      const grants = grantAll(buildInitialGrants(samplePermissions));
      const denied = denyAll(samplePermissions);
      expect(denied['delete:files']).toBe(false);
      expect(denied['read:contacts']).toBe(false);
    });

    it('keeps required permissions granted', () => {
      const denied = denyAll(samplePermissions);
      expect(denied['read:email']).toBe(true);
      expect(denied['write:calendar']).toBe(true);
    });

    it('canSubmit is still true after denyAll (required are kept)', () => {
      const denied = denyAll(samplePermissions);
      expect(canSubmit(samplePermissions, denied)).toBe(true);
    });
  });

  describe('required validation', () => {
    it('canSubmit is false when a required permission is un-granted', () => {
      const grants = buildInitialGrants(samplePermissions);
      const toggled = togglePermission(grants, 'read:email');
      expect(canSubmit(samplePermissions, toggled)).toBe(false);
    });

    it('canSubmit is false when multiple required permissions are un-granted', () => {
      let grants = buildInitialGrants(samplePermissions);
      grants = togglePermission(grants, 'read:email');
      grants = togglePermission(grants, 'write:calendar');
      expect(canSubmit(samplePermissions, grants)).toBe(false);
    });

    it('canSubmit is true with only optional permissions un-granted', () => {
      const grants = buildInitialGrants(samplePermissions);
      // Optional ones are already un-granted, required are granted
      expect(canSubmit(samplePermissions, grants)).toBe(true);
    });

    it('canSubmit is true when all permissions (including optional) are granted', () => {
      const grants = grantAll(buildInitialGrants(samplePermissions));
      expect(canSubmit(samplePermissions, grants)).toBe(true);
    });
  });

  describe('getDecisions', () => {
    it('returns a decision for each permission', () => {
      const grants = buildInitialGrants(samplePermissions);
      const decisions = getDecisions(samplePermissions, grants);
      expect(decisions).toHaveLength(4);
    });

    it('decisions reflect current grants', () => {
      const grants = buildInitialGrants(samplePermissions);
      const decisions = getDecisions(samplePermissions, grants);

      const emailDecision = decisions.find(
        (d) => d.permission === 'read:email',
      );
      expect(emailDecision?.granted).toBe(true);

      const deleteDecision = decisions.find(
        (d) => d.permission === 'delete:files',
      );
      expect(deleteDecision?.granted).toBe(false);
    });

    it('decisions update after toggle', () => {
      const grants = togglePermission(
        buildInitialGrants(samplePermissions),
        'delete:files',
      );
      const decisions = getDecisions(samplePermissions, grants);
      const deleteDecision = decisions.find(
        (d) => d.permission === 'delete:files',
      );
      expect(deleteDecision?.granted).toBe(true);
    });
  });

  describe('reset', () => {
    it('reset restores initial state', () => {
      // Start, grant all, then reset
      const initial = buildInitialGrants(samplePermissions);
      const allGranted = grantAll(initial);
      expect(allGranted['delete:files']).toBe(true);

      // Reset is equivalent to buildInitialGrants again
      const resetGrants = buildInitialGrants(samplePermissions);
      expect(resetGrants['delete:files']).toBe(false);
      expect(resetGrants['read:email']).toBe(true);
    });
  });
});

// ---------------------------------------------------------------------------
// Callback wiring smoke tests
// ---------------------------------------------------------------------------

describe('permission grant callback type contracts', () => {
  it('onGrant receives PermissionDecision array', () => {
    const onGrant = vi.fn();
    const decisions: PermissionDecision[] = [
      { permission: 'read:email', granted: true },
      { permission: 'delete:files', granted: false },
    ];
    onGrant(decisions);
    expect(onGrant).toHaveBeenCalledWith(decisions);
    expect(onGrant.mock.calls[0][0]).toHaveLength(2);
  });

  it('onDeny is callable with no arguments', () => {
    const onDeny = vi.fn();
    onDeny();
    expect(onDeny).toHaveBeenCalledWith();
  });

  it('onSubmit receives decisions matching permissions array length', () => {
    const onSubmit = vi.fn();
    const grants = buildInitialGrants(samplePermissions);
    const decisions = getDecisions(samplePermissions, grants);
    onSubmit(decisions);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toHaveLength(samplePermissions.length);
  });
});

// ---------------------------------------------------------------------------
// Edge cases
// ---------------------------------------------------------------------------

describe('edge cases', () => {
  it('handles empty permissions list', () => {
    const empty: PermissionRequest[] = [];
    const grants = buildInitialGrants(empty);
    expect(Object.keys(grants)).toHaveLength(0);
    expect(canSubmit(empty, grants)).toBe(true);
    expect(getDecisions(empty, grants)).toHaveLength(0);
  });

  it('handles all-required permissions', () => {
    const allRequired: PermissionRequest[] = [
      {
        permission: 'read:a',
        description: 'A',
        riskLevel: 'normal',
        required: true,
      },
      {
        permission: 'read:b',
        description: 'B',
        riskLevel: 'sensitive',
        required: true,
      },
    ];
    const grants = buildInitialGrants(allRequired);
    expect(grants['read:a']).toBe(true);
    expect(grants['read:b']).toBe(true);
    expect(canSubmit(allRequired, grants)).toBe(true);
  });

  it('handles all-optional permissions', () => {
    const allOptional: PermissionRequest[] = [
      {
        permission: 'read:a',
        description: 'A',
        riskLevel: 'normal',
        required: false,
      },
      {
        permission: 'read:b',
        description: 'B',
        riskLevel: 'sensitive',
        required: false,
      },
    ];
    const grants = buildInitialGrants(allOptional);
    expect(grants['read:a']).toBe(false);
    expect(grants['read:b']).toBe(false);
    // No required permissions => canSubmit is always true
    expect(canSubmit(allOptional, grants)).toBe(true);
  });

  it('handles all-critical permissions', () => {
    const allCritical: PermissionRequest[] = [
      {
        permission: 'delete:all',
        description: 'Delete everything',
        riskLevel: 'critical',
        required: true,
      },
      {
        permission: 'admin:root',
        description: 'Root access',
        riskLevel: 'critical',
        required: false,
      },
    ];
    const grants = buildInitialGrants(allCritical);
    expect(grants['delete:all']).toBe(true);
    expect(grants['admin:root']).toBe(false);
  });
});
