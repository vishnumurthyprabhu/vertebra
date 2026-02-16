import { type CSSProperties, type ReactNode } from 'react';
import type { PermissionDecision, PermissionRequest } from '../types.js';
import { usePermissionGrant } from '../hooks/usePermissionGrant.js';

/* -------------------------------------------------------------------------- */
/*  Props                                                                     */
/* -------------------------------------------------------------------------- */

export interface PermissionGrantProps {
  permissions: PermissionRequest[];
  onSubmit: (decisions: PermissionDecision[]) => void;
  onCancel?: () => void;
  className?: string;
}

/* -------------------------------------------------------------------------- */
/*  Inline styles (minimal — no CSS dependency)                               */
/* -------------------------------------------------------------------------- */

const riskColors = {
  normal: { background: '#c6f6d5', color: '#22543d' },
  sensitive: { background: '#fefcbf', color: '#744210' },
  critical: { background: '#fed7d7', color: '#9b2c2c' },
} as const;

const styles = {
  container: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
    padding: '24px',
    maxWidth: '640px',
  } satisfies CSSProperties,

  heading: {
    margin: '0 0 16px 0',
    fontSize: '18px',
    fontWeight: 600,
    color: '#2d3748',
  } satisfies CSSProperties,

  sectionLabel: {
    fontWeight: 600,
    fontSize: '14px',
    margin: '20px 0 8px 0',
    color: '#2d3748',
  } satisfies CSSProperties,

  criticalSection: {
    border: '1px solid #fc8181',
    borderRadius: '6px',
    padding: '12px',
    marginBottom: '12px',
    background: '#fff5f5',
  } satisfies CSSProperties,

  criticalHeading: {
    margin: '0 0 8px 0',
    fontSize: '14px',
    fontWeight: 600,
    color: '#c53030',
  } satisfies CSSProperties,

  permissionRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '10px',
    padding: '8px 0',
    borderBottom: '1px solid #edf2f7',
  } satisfies CSSProperties,

  checkbox: {
    marginTop: '3px',
    cursor: 'pointer',
  } satisfies CSSProperties,

  permInfo: {
    flex: 1,
  } satisfies CSSProperties,

  permName: {
    fontWeight: 600,
    fontSize: '14px',
    color: '#2d3748',
  } satisfies CSSProperties,

  permDescription: {
    fontSize: '13px',
    color: '#718096',
    margin: '2px 0 0 0',
    lineHeight: 1.4,
  } satisfies CSSProperties,

  badge: {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: '10px',
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase' as const,
    letterSpacing: '0.5px',
  } satisfies CSSProperties,

  requiredTag: {
    fontSize: '11px',
    color: '#e53e3e',
    fontWeight: 500,
    marginLeft: '6px',
  } satisfies CSSProperties,

  actions: {
    display: 'flex',
    gap: '8px',
    marginTop: '20px',
  } satisfies CSSProperties,

  convenienceActions: {
    display: 'flex',
    gap: '8px',
    marginTop: '12px',
    marginBottom: '4px',
  } satisfies CSSProperties,

  btnBase: {
    padding: '8px 16px',
    borderRadius: '6px',
    border: 'none',
    fontWeight: 600,
    fontSize: '14px',
    cursor: 'pointer',
  } satisfies CSSProperties,

  btnSubmit: {
    background: '#38a169',
    color: '#fff',
  } satisfies CSSProperties,

  btnSubmitDisabled: {
    background: '#a0aec0',
    color: '#fff',
    cursor: 'not-allowed',
  } satisfies CSSProperties,

  btnCancel: {
    background: '#e2e8f0',
    color: '#4a5568',
  } satisfies CSSProperties,

  btnConvenience: {
    padding: '4px 12px',
    borderRadius: '4px',
    border: '1px solid #cbd5e0',
    background: '#fff',
    fontSize: '12px',
    fontWeight: 500,
    cursor: 'pointer',
    color: '#4a5568',
  } satisfies CSSProperties,
} as const;

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

function RiskBadge({ level }: { level: PermissionRequest['riskLevel'] }): ReactNode {
  const colors = riskColors[level];
  return (
    <span
      style={{
        ...styles.badge,
        background: colors.background,
        color: colors.color,
      }}
    >
      {level}
    </span>
  );
}

function PermissionRow({
  perm,
  granted,
  onToggle,
}: {
  perm: PermissionRequest;
  granted: boolean;
  onToggle: () => void;
}): ReactNode {
  return (
    <div style={styles.permissionRow}>
      <input
        type="checkbox"
        checked={granted}
        onChange={onToggle}
        style={styles.checkbox}
        aria-label={`Grant ${perm.permission}`}
      />
      <div style={styles.permInfo}>
        <div>
          <span style={styles.permName}>{perm.permission}</span>
          {perm.required && <span style={styles.requiredTag}>(required)</span>}
        </div>
        <p style={styles.permDescription}>{perm.description}</p>
      </div>
      <RiskBadge level={perm.riskLevel} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export function PermissionGrant({
  permissions,
  onSubmit,
  onCancel,
  className,
}: PermissionGrantProps): ReactNode {
  const {
    grants,
    togglePermission,
    grantAll,
    denyAll,
    canSubmit,
    getDecisions,
  } = usePermissionGrant({
    permissions,
    onGrant: onSubmit,
  });

  const criticalPerms = permissions.filter((p) => p.riskLevel === 'critical');
  const nonCriticalPerms = permissions.filter((p) => p.riskLevel !== 'critical');

  const handleSubmit = () => {
    if (!canSubmit) return;
    onSubmit(getDecisions());
  };

  return (
    <div className={className} style={styles.container}>
      <h2 style={styles.heading}>
        This workflow requires the following permissions
      </h2>

      {/* Convenience buttons */}
      <div style={styles.convenienceActions}>
        <button type="button" style={styles.btnConvenience} onClick={grantAll}>
          Grant All
        </button>
        <button type="button" style={styles.btnConvenience} onClick={denyAll}>
          Deny All
        </button>
      </div>

      {/* Critical permissions section */}
      {criticalPerms.length > 0 && (
        <div style={styles.criticalSection}>
          <div style={styles.criticalHeading}>
            Critical Permissions
          </div>
          {criticalPerms.map((perm) => (
            <PermissionRow
              key={perm.permission}
              perm={perm}
              granted={!!grants[perm.permission]}
              onToggle={() => togglePermission(perm.permission)}
            />
          ))}
        </div>
      )}

      {/* Non-critical permissions */}
      {nonCriticalPerms.length > 0 && (
        <>
          {criticalPerms.length > 0 && (
            <div style={styles.sectionLabel}>Other Permissions</div>
          )}
          {nonCriticalPerms.map((perm) => (
            <PermissionRow
              key={perm.permission}
              perm={perm}
              granted={!!grants[perm.permission]}
              onToggle={() => togglePermission(perm.permission)}
            />
          ))}
        </>
      )}

      {/* Action buttons */}
      <div style={styles.actions}>
        <button
          type="button"
          style={{
            ...styles.btnBase,
            ...(canSubmit ? styles.btnSubmit : styles.btnSubmitDisabled),
          }}
          onClick={handleSubmit}
          disabled={!canSubmit}
        >
          Grant Permissions
        </button>
        {onCancel && (
          <button
            type="button"
            style={{ ...styles.btnBase, ...styles.btnCancel }}
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
