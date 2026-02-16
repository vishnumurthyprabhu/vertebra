import { useState, type CSSProperties, type ReactNode } from 'react';
import type { WorkflowDescription } from '../types.js';

/* -------------------------------------------------------------------------- */
/*  Props                                                                     */
/* -------------------------------------------------------------------------- */

export interface WorkflowReviewProps {
  description: WorkflowDescription;
  onAccept: () => void | Promise<void>;
  onReject: (reason?: string) => void;
  onRefine: (editedDescription: string) => void;
  isLoading?: boolean;
  error?: string | null;
  className?: string;
}

/* -------------------------------------------------------------------------- */
/*  Inline styles (minimal — no CSS dependency)                               */
/* -------------------------------------------------------------------------- */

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
    margin: '0 0 8px 0',
    fontSize: '20px',
    fontWeight: 600,
  } satisfies CSSProperties,

  description: {
    margin: '0 0 16px 0',
    color: '#4a5568',
    lineHeight: 1.5,
  } satisfies CSSProperties,

  sectionLabel: {
    fontWeight: 600,
    fontSize: '14px',
    margin: '12px 0 4px 0',
    color: '#2d3748',
  } satisfies CSSProperties,

  stepList: {
    margin: '0 0 12px 0',
    paddingLeft: '20px',
    lineHeight: 1.6,
  } satisfies CSSProperties,

  badgeContainer: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '6px',
    marginBottom: '12px',
  } satisfies CSSProperties,

  badge: {
    display: 'inline-block',
    padding: '2px 10px',
    borderRadius: '12px',
    fontSize: '12px',
    fontWeight: 500,
    background: '#edf2f7',
    color: '#4a5568',
  } satisfies CSSProperties,

  actions: {
    display: 'flex',
    gap: '8px',
    marginTop: '20px',
  } satisfies CSSProperties,

  btnBase: {
    padding: '8px 16px',
    borderRadius: '6px',
    border: 'none',
    fontWeight: 600,
    fontSize: '14px',
    cursor: 'pointer',
  } satisfies CSSProperties,

  btnAccept: {
    background: '#38a169',
    color: '#fff',
  } satisfies CSSProperties,

  btnReject: {
    background: '#e53e3e',
    color: '#fff',
  } satisfies CSSProperties,

  btnRefine: {
    background: '#3182ce',
    color: '#fff',
  } satisfies CSSProperties,

  btnCancel: {
    background: '#a0aec0',
    color: '#fff',
  } satisfies CSSProperties,

  textarea: {
    width: '100%',
    minHeight: '100px',
    padding: '8px',
    borderRadius: '6px',
    border: '1px solid #cbd5e0',
    fontFamily: 'inherit',
    fontSize: '14px',
    resize: 'vertical' as const,
    boxSizing: 'border-box' as const,
  } satisfies CSSProperties,

  loading: {
    padding: '12px 0',
    color: '#718096',
    fontStyle: 'italic',
  } satisfies CSSProperties,

  error: {
    padding: '8px 12px',
    background: '#fff5f5',
    color: '#c53030',
    borderRadius: '6px',
    marginBottom: '12px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  } satisfies CSSProperties,

  dismissBtn: {
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    fontSize: '16px',
    color: '#c53030',
    padding: '0 0 0 12px',
  } satisfies CSSProperties,
} as const;

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export function WorkflowReview({
  description,
  onAccept,
  onReject,
  onRefine,
  isLoading = false,
  error = null,
  className,
}: WorkflowReviewProps): ReactNode {
  const [isRefining, setIsRefining] = useState(false);
  const [refineText, setRefineText] = useState('');
  const [dismissedError, setDismissedError] = useState(false);

  const handleRefineStart = () => {
    setRefineText(description.description);
    setIsRefining(true);
  };

  const handleRefineSubmit = () => {
    onRefine(refineText);
    setIsRefining(false);
  };

  const handleRefineCancel = () => {
    setIsRefining(false);
  };

  const displayError = !dismissedError && error;

  return (
    <div className={className} style={styles.container}>
      {/* Error banner */}
      {displayError && (
        <div style={styles.error}>
          <span>{error}</span>
          <button
            type="button"
            style={styles.dismissBtn}
            onClick={() => setDismissedError(true)}
            aria-label="Dismiss error"
          >
            x
          </button>
        </div>
      )}

      {/* Loading state */}
      {isLoading && (
        <div style={styles.loading}>Generating workflow definition...</div>
      )}

      {/* Heading + description */}
      <h2 style={styles.heading}>{description.name}</h2>
      <p style={styles.description}>{description.description}</p>

      {/* Steps */}
      {description.steps.length > 0 && (
        <>
          <div style={styles.sectionLabel}>Steps</div>
          <ol style={styles.stepList}>
            {description.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </>
      )}

      {/* Permissions */}
      {description.permissions.length > 0 && (
        <>
          <div style={styles.sectionLabel}>Permissions</div>
          <div style={styles.badgeContainer}>
            {description.permissions.map((perm) => (
              <span key={perm} style={styles.badge}>
                {perm}
              </span>
            ))}
          </div>
        </>
      )}

      {/* Integrations */}
      {description.integrations.length > 0 && (
        <>
          <div style={styles.sectionLabel}>Integrations</div>
          <div style={styles.badgeContainer}>
            {description.integrations.map((integ) => (
              <span key={integ} style={styles.badge}>
                {integ}
              </span>
            ))}
          </div>
        </>
      )}

      {/* Refine textarea */}
      {isRefining && (
        <div style={{ marginTop: '16px' }}>
          <div style={styles.sectionLabel}>Refine description</div>
          <textarea
            style={styles.textarea}
            value={refineText}
            onChange={(e) => setRefineText(e.target.value)}
          />
          <div style={{ ...styles.actions, marginTop: '8px' }}>
            <button
              type="button"
              style={{ ...styles.btnBase, ...styles.btnRefine }}
              onClick={handleRefineSubmit}
              disabled={isLoading}
            >
              Submit
            </button>
            <button
              type="button"
              style={{ ...styles.btnBase, ...styles.btnCancel }}
              onClick={handleRefineCancel}
              disabled={isLoading}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Action buttons */}
      {!isRefining && (
        <div style={styles.actions}>
          <button
            type="button"
            style={{ ...styles.btnBase, ...styles.btnAccept }}
            onClick={onAccept}
            disabled={isLoading}
          >
            Accept
          </button>
          <button
            type="button"
            style={{ ...styles.btnBase, ...styles.btnReject }}
            onClick={() => onReject()}
            disabled={isLoading}
          >
            Reject
          </button>
          <button
            type="button"
            style={{ ...styles.btnBase, ...styles.btnRefine }}
            onClick={handleRefineStart}
            disabled={isLoading}
          >
            Refine
          </button>
        </div>
      )}
    </div>
  );
}
