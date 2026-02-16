import { useCallback, useState } from 'react';
import type {
  WorkflowSummary,
  ExecutionSummary,
  StepStatus,
} from '../types.js';

/**
 * Options supplied to {@link useDashboard}.
 */
export interface UseDashboardOptions {
  /** Base URL for the Vertebra REST API (e.g. "https://api.example.com"). */
  endpoint: string;
}

/**
 * Detail of a single execution including its step timeline.
 */
export interface ExecutionDetail {
  execution: ExecutionSummary;
  steps: StepStatus[];
}

export interface UseDashboardReturn {
  /** All fetched workflows. */
  workflows: WorkflowSummary[];
  /** Currently selected workflow ID. */
  selectedWorkflowId: string | null;
  /** Executions for the selected workflow. */
  executions: ExecutionSummary[];
  /** Detail (with steps) for a single execution. */
  executionDetail: ExecutionDetail | null;
  /** Whether any async operation is in progress. */
  isLoading: boolean;
  /** Last error message, or null. */
  error: string | null;
  /** Fetch all workflows from the API. */
  fetchWorkflows: () => Promise<void>;
  /** Toggle a workflow between active and paused. */
  toggleWorkflow: (id: string, enabled: boolean) => Promise<void>;
  /** Select a workflow and fetch its executions. */
  selectWorkflow: (id: string) => Promise<void>;
  /** Fetch execution detail including step events. */
  fetchExecutionDetail: (id: string) => Promise<void>;
  /** Clear any error. */
  clearError: () => void;
}

/**
 * Hook powering the workflow management dashboard.
 *
 * Manages workflows list, selection, execution history, and execution detail
 * with step-level timeline data.
 */
export function useDashboard(
  options: UseDashboardOptions,
): UseDashboardReturn {
  const { endpoint } = options;

  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(
    null,
  );
  const [executions, setExecutions] = useState<ExecutionSummary[]>([]);
  const [executionDetail, setExecutionDetail] =
    useState<ExecutionDetail | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const fetchWorkflows = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(`${endpoint}/workflows`);
      if (!res.ok) {
        throw new Error(`Failed to fetch workflows: ${res.status} ${res.statusText}`);
      }
      const data: WorkflowSummary[] = await res.json();
      setWorkflows(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }, [endpoint]);

  const toggleWorkflow = useCallback(
    async (id: string, enabled: boolean) => {
      setIsLoading(true);
      setError(null);
      try {
        const status = enabled ? 'active' : 'paused';
        const res = await fetch(`${endpoint}/workflows/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        });
        if (!res.ok) {
          throw new Error(`Failed to toggle workflow: ${res.status} ${res.statusText}`);
        }
        // Update local state optimistically
        setWorkflows((prev) =>
          prev.map((w) => (w.id === id ? { ...w, status } : w)),
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
      } finally {
        setIsLoading(false);
      }
    },
    [endpoint],
  );

  const selectWorkflow = useCallback(
    async (id: string) => {
      setSelectedWorkflowId(id);
      setExecutionDetail(null);
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch(`${endpoint}/workflows/${id}/executions`);
        if (!res.ok) {
          throw new Error(`Failed to fetch executions: ${res.status} ${res.statusText}`);
        }
        const data: ExecutionSummary[] = await res.json();
        setExecutions(data);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
      } finally {
        setIsLoading(false);
      }
    },
    [endpoint],
  );

  const fetchExecutionDetail = useCallback(
    async (id: string) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch(`${endpoint}/executions/${id}`);
        if (!res.ok) {
          throw new Error(`Failed to fetch execution detail: ${res.status} ${res.statusText}`);
        }
        const data: { execution: ExecutionSummary; steps: StepStatus[] } =
          await res.json();
        setExecutionDetail(data);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
      } finally {
        setIsLoading(false);
      }
    },
    [endpoint],
  );

  return {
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
  };
}
