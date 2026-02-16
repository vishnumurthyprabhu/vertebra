import { useEffect, type CSSProperties, type ReactNode } from 'react';
import type { ExecutionSummary, StepStatus } from '../types.js';
import {
  useDashboard,
  type ExecutionDetail,
} from '../hooks/useDashboard.js';

/* -------------------------------------------------------------------------- */
/*  Props                                                                     */
/* -------------------------------------------------------------------------- */

export interface WorkflowDashboardProps {
  /** Base URL for the Vertebra REST API. */
  endpoint: string;
  /** Called when a workflow is selected. */
  onSelectWorkflow?: (workflowId: string) => void;
  /** Called when an execution is selected (to view detail). */
  onExecutionSelect?: (executionId: string) => void;
  className?: string;
}

/* -------------------------------------------------------------------------- */
/*  Inline styles (minimal — no CSS dependency)                               */
/* -------------------------------------------------------------------------- */

const statusColors: Record<string, { background: string; color: string }> = {
  active: { background: '#c6f6d5', color: '#22543d' },
  paused: { background: '#fefcbf', color: '#744210' },
  archived: { background: '#e2e8f0', color: '#4a5568' },
  running: { background: '#bee3f8', color: '#2a4365' },
  completed: { background: '#c6f6d5', color: '#22543d' },
  failed: { background: '#fed7d7', color: '#9b2c2c' },
  pending: { background: '#e2e8f0', color: '#4a5568' },
};

const styles = {
  container: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
    padding: '24px',
  } satisfies CSSProperties,

  heading: {
    margin: '0 0 16px 0',
    fontSize: '20px',
    fontWeight: 600,
    color: '#2d3748',
  } satisfies CSSProperties,

  sectionLabel: {
    fontWeight: 600,
    fontSize: '16px',
    margin: '20px 0 8px 0',
    color: '#2d3748',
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

  loading: {
    padding: '12px 0',
    color: '#718096',
    fontStyle: 'italic',
  } satisfies CSSProperties,

  workflowRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '10px 12px',
    borderBottom: '1px solid #edf2f7',
    cursor: 'pointer',
  } satisfies CSSProperties,

  workflowRowSelected: {
    background: '#ebf8ff',
  } satisfies CSSProperties,

  workflowName: {
    flex: 1,
    fontWeight: 500,
    fontSize: '14px',
    color: '#2d3748',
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

  lastExecution: {
    fontSize: '12px',
    color: '#718096',
    minWidth: '140px',
    textAlign: 'right' as const,
  } satisfies CSSProperties,

  toggleBtn: {
    padding: '4px 10px',
    borderRadius: '4px',
    border: '1px solid #cbd5e0',
    background: '#fff',
    fontSize: '12px',
    fontWeight: 500,
    cursor: 'pointer',
    color: '#4a5568',
  } satisfies CSSProperties,

  table: {
    width: '100%',
    borderCollapse: 'collapse' as const,
    fontSize: '13px',
    marginTop: '8px',
  } satisfies CSSProperties,

  th: {
    textAlign: 'left' as const,
    padding: '8px 10px',
    borderBottom: '2px solid #e2e8f0',
    fontWeight: 600,
    color: '#4a5568',
    fontSize: '12px',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.5px',
  } satisfies CSSProperties,

  td: {
    padding: '8px 10px',
    borderBottom: '1px solid #edf2f7',
    color: '#2d3748',
  } satisfies CSSProperties,

  tdClickable: {
    cursor: 'pointer',
    color: '#3182ce',
    textDecoration: 'underline',
  } satisfies CSSProperties,

  timeline: {
    marginTop: '12px',
    paddingLeft: '16px',
    borderLeft: '2px solid #e2e8f0',
  } satisfies CSSProperties,

  timelineStep: {
    position: 'relative' as const,
    paddingLeft: '20px',
    paddingBottom: '16px',
    fontSize: '13px',
  } satisfies CSSProperties,

  timelineIndicator: {
    position: 'absolute' as const,
    left: '-9px',
    top: '2px',
    width: '16px',
    height: '16px',
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '10px',
    fontWeight: 700,
    color: '#fff',
  } satisfies CSSProperties,

  stepName: {
    fontWeight: 500,
    color: '#2d3748',
  } satisfies CSSProperties,

  stepMeta: {
    fontSize: '11px',
    color: '#718096',
    marginTop: '2px',
  } satisfies CSSProperties,

  emptyState: {
    padding: '24px',
    textAlign: 'center' as const,
    color: '#a0aec0',
    fontSize: '14px',
  } satisfies CSSProperties,
} as const;

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

function StatusBadge({ status }: { status: string }): ReactNode {
  const colors = statusColors[status] ?? statusColors['pending'];
  return (
    <span
      style={{
        ...styles.badge,
        background: colors.background,
        color: colors.color,
      }}
    >
      {status}
    </span>
  );
}

function formatDuration(startedAt: string, completedAt?: string): string {
  if (!completedAt) return 'running...';
  const ms = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  if (ms < 1000) return `${ms}ms`;
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}m ${remainingSeconds}s`;
}

function formatTime(dateStr?: string): string {
  if (!dateStr) return '-';
  try {
    return new Date(dateStr).toLocaleString();
  } catch {
    return dateStr;
  }
}

const stepIndicators: Record<string, { bg: string; symbol: string }> = {
  completed: { bg: '#38a169', symbol: '\u2713' },
  failed: { bg: '#e53e3e', symbol: '\u2717' },
  running: { bg: '#3182ce', symbol: '\u25CB' },
  pending: { bg: '#a0aec0', symbol: '\u25CB' },
};

function StepIndicator({ status }: { status: StepStatus['status'] }): ReactNode {
  const indicator = stepIndicators[status] ?? stepIndicators['pending'];
  return (
    <span
      style={{
        ...styles.timelineIndicator,
        background: indicator.bg,
      }}
    >
      {indicator.symbol}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*  Sub-components                                                            */
/* -------------------------------------------------------------------------- */

function ExecutionTimeline({ detail }: { detail: ExecutionDetail }): ReactNode {
  return (
    <div>
      <div style={styles.sectionLabel}>Execution Timeline</div>
      <div style={styles.timeline}>
        {detail.steps.map((step) => (
          <div key={step.stepId} style={styles.timelineStep}>
            <StepIndicator status={step.status} />
            <div style={styles.stepName}>
              {step.name ?? step.stepId}
            </div>
            <div style={styles.stepMeta}>
              {step.status}
              {step.startedAt && ` — started ${formatTime(step.startedAt)}`}
              {step.completedAt &&
                ` — completed ${formatTime(step.completedAt)}`}
              {step.error && ` — error: ${step.error}`}
            </div>
          </div>
        ))}
        {detail.steps.length === 0 && (
          <div style={styles.emptyState}>No steps recorded.</div>
        )}
      </div>
    </div>
  );
}

function ExecutionHistoryTable({
  executions,
  onSelect,
}: {
  executions: ExecutionSummary[];
  onSelect: (id: string) => void;
}): ReactNode {
  if (executions.length === 0) {
    return <div style={styles.emptyState}>No executions found.</div>;
  }

  return (
    <table style={styles.table}>
      <thead>
        <tr>
          <th style={styles.th}>Execution ID</th>
          <th style={styles.th}>Status</th>
          <th style={styles.th}>Started</th>
          <th style={styles.th}>Duration</th>
        </tr>
      </thead>
      <tbody>
        {executions.map((exec) => (
          <tr key={exec.id}>
            <td
              style={{ ...styles.td, ...styles.tdClickable }}
              onClick={() => onSelect(exec.id)}
            >
              {exec.id}
            </td>
            <td style={styles.td}>
              <StatusBadge status={exec.status} />
            </td>
            <td style={styles.td}>{formatTime(exec.startedAt)}</td>
            <td style={styles.td}>
              {formatDuration(exec.startedAt, exec.completedAt)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export function WorkflowDashboard({
  endpoint,
  onSelectWorkflow,
  onExecutionSelect,
  className,
}: WorkflowDashboardProps): ReactNode {
  const {
    workflows,
    selectedWorkflowId,
    executions,
    executionDetail,
    isLoading,
    error,
    fetchWorkflows,
    toggleWorkflow,
    selectWorkflow,
    fetchExecutionDetail,
    clearError,
  } = useDashboard({ endpoint });

  // Fetch workflows on mount
  useEffect(() => {
    void fetchWorkflows();
  }, [fetchWorkflows]);

  const handleSelectWorkflow = (id: string) => {
    void selectWorkflow(id);
    onSelectWorkflow?.(id);
  };

  const handleToggle = (
    e: React.MouseEvent,
    id: string,
    currentStatus: string,
  ) => {
    e.stopPropagation();
    const enabled = currentStatus !== 'active';
    void toggleWorkflow(id, enabled);
  };

  const handleSelectExecution = (id: string) => {
    void fetchExecutionDetail(id);
    onExecutionSelect?.(id);
  };

  const selectedWorkflow = workflows.find((w) => w.id === selectedWorkflowId);

  return (
    <div className={className} style={styles.container}>
      <h2 style={styles.heading}>Workflow Dashboard</h2>

      {/* Error banner */}
      {error && (
        <div style={styles.error}>
          <span>{error}</span>
          <button
            type="button"
            style={styles.dismissBtn}
            onClick={clearError}
            aria-label="Dismiss error"
          >
            x
          </button>
        </div>
      )}

      {/* Loading indicator */}
      {isLoading && <div style={styles.loading}>Loading...</div>}

      {/* Workflow list */}
      {workflows.length === 0 && !isLoading && (
        <div style={styles.emptyState}>No workflows found.</div>
      )}

      {workflows.map((workflow) => (
        <div
          key={workflow.id}
          style={{
            ...styles.workflowRow,
            ...(workflow.id === selectedWorkflowId
              ? styles.workflowRowSelected
              : {}),
          }}
          onClick={() => handleSelectWorkflow(workflow.id)}
        >
          <div style={styles.workflowName}>{workflow.name}</div>
          <StatusBadge status={workflow.status} />
          <div style={styles.lastExecution}>
            {workflow.lastExecutionAt
              ? formatTime(workflow.lastExecutionAt)
              : 'Never run'}
          </div>
          {workflow.status !== 'archived' && (
            <button
              type="button"
              style={styles.toggleBtn}
              onClick={(e) => handleToggle(e, workflow.id, workflow.status)}
            >
              {workflow.status === 'active' ? 'Pause' : 'Enable'}
            </button>
          )}
        </div>
      ))}

      {/* Selected workflow: execution history */}
      {selectedWorkflow && (
        <div>
          <div style={styles.sectionLabel}>
            Executions: {selectedWorkflow.name}
          </div>
          <ExecutionHistoryTable
            executions={executions}
            onSelect={handleSelectExecution}
          />
        </div>
      )}

      {/* Execution detail with timeline */}
      {executionDetail && (
        <ExecutionTimeline detail={executionDetail} />
      )}
    </div>
  );
}
