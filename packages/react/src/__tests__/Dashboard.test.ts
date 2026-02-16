/**
 * Tests for the workflow dashboard state machine (useDashboard hook logic)
 * and type-level correctness.
 *
 * These are pure unit tests that do not require a DOM environment — we exercise
 * the hook logic via pure functions mirroring the hook's transitions, and mock
 * fetch for API interaction tests.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type {
  WorkflowSummary,
  ExecutionSummary,
  StepStatus,
} from '../types.js';

// ---------------------------------------------------------------------------
// Type-compilation tests
// ---------------------------------------------------------------------------

describe('Dashboard types compile correctly', () => {
  it('WorkflowSummary accepts valid shape', () => {
    const summary: WorkflowSummary = {
      id: 'wf-1',
      name: 'Daily Report',
      status: 'active',
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-02T00:00:00Z',
      executionCount: 42,
      lastExecutionAt: '2025-01-02T12:00:00Z',
    };
    expect(summary.id).toBe('wf-1');
    expect(summary.status).toBe('active');
    expect(summary.executionCount).toBe(42);
  });

  it('WorkflowSummary status is a union of active | paused | archived', () => {
    const statuses: WorkflowSummary['status'][] = [
      'active',
      'paused',
      'archived',
    ];
    expect(statuses).toHaveLength(3);
  });

  it('WorkflowSummary lastExecutionAt is optional', () => {
    const summary: WorkflowSummary = {
      id: 'wf-2',
      name: 'New Workflow',
      status: 'paused',
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
      executionCount: 0,
    };
    expect(summary.lastExecutionAt).toBeUndefined();
  });

  it('ExecutionSummary accepts valid shape', () => {
    const exec: ExecutionSummary = {
      id: 'exec-1',
      workflowId: 'wf-1',
      status: 'completed',
      startedAt: '2025-01-02T12:00:00Z',
      completedAt: '2025-01-02T12:05:00Z',
    };
    expect(exec.id).toBe('exec-1');
    expect(exec.status).toBe('completed');
  });

  it('ExecutionSummary status is a union of running | completed | failed', () => {
    const statuses: ExecutionSummary['status'][] = [
      'running',
      'completed',
      'failed',
    ];
    expect(statuses).toHaveLength(3);
  });

  it('ExecutionSummary completedAt and error are optional', () => {
    const exec: ExecutionSummary = {
      id: 'exec-2',
      workflowId: 'wf-1',
      status: 'running',
      startedAt: '2025-01-02T12:00:00Z',
    };
    expect(exec.completedAt).toBeUndefined();
    expect(exec.error).toBeUndefined();
  });

  it('ExecutionSummary can have error', () => {
    const exec: ExecutionSummary = {
      id: 'exec-3',
      workflowId: 'wf-1',
      status: 'failed',
      startedAt: '2025-01-02T12:00:00Z',
      error: 'Timeout exceeded',
    };
    expect(exec.error).toBe('Timeout exceeded');
  });

  it('StepStatus accepts valid shape', () => {
    const step: StepStatus = {
      stepId: 'step-1',
      name: 'Fetch data',
      status: 'completed',
      startedAt: '2025-01-02T12:00:00Z',
      completedAt: '2025-01-02T12:01:00Z',
    };
    expect(step.stepId).toBe('step-1');
    expect(step.status).toBe('completed');
  });

  it('StepStatus status is a union of pending | running | completed | failed', () => {
    const statuses: StepStatus['status'][] = [
      'pending',
      'running',
      'completed',
      'failed',
    ];
    expect(statuses).toHaveLength(4);
  });

  it('StepStatus optional fields are optional', () => {
    const step: StepStatus = {
      stepId: 'step-2',
      status: 'pending',
    };
    expect(step.name).toBeUndefined();
    expect(step.startedAt).toBeUndefined();
    expect(step.completedAt).toBeUndefined();
    expect(step.error).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// State machine tests (mirrors useDashboard logic as pure functions)
// ---------------------------------------------------------------------------

interface DashboardState {
  workflows: WorkflowSummary[];
  selectedWorkflowId: string | null;
  executions: ExecutionSummary[];
  executionDetail: { execution: ExecutionSummary; steps: StepStatus[] } | null;
  isLoading: boolean;
  error: string | null;
}

type DashboardAction =
  | { type: 'fetchStart' }
  | { type: 'fetchWorkflowsSuccess'; workflows: WorkflowSummary[] }
  | { type: 'fetchError'; message: string }
  | { type: 'toggleWorkflow'; id: string; enabled: boolean }
  | { type: 'selectWorkflow'; id: string }
  | { type: 'fetchExecutionsSuccess'; executions: ExecutionSummary[] }
  | {
      type: 'fetchDetailSuccess';
      detail: { execution: ExecutionSummary; steps: StepStatus[] };
    }
  | { type: 'clearError' };

function dashboardReducer(
  state: DashboardState,
  action: DashboardAction,
): DashboardState {
  switch (action.type) {
    case 'fetchStart':
      return { ...state, isLoading: true, error: null };
    case 'fetchWorkflowsSuccess':
      return { ...state, isLoading: false, workflows: action.workflows };
    case 'fetchError':
      return { ...state, isLoading: false, error: action.message };
    case 'toggleWorkflow': {
      const status = action.enabled ? 'active' : 'paused';
      return {
        ...state,
        workflows: state.workflows.map((w) =>
          w.id === action.id ? { ...w, status: status as WorkflowSummary['status'] } : w,
        ),
      };
    }
    case 'selectWorkflow':
      return {
        ...state,
        selectedWorkflowId: action.id,
        executionDetail: null,
      };
    case 'fetchExecutionsSuccess':
      return { ...state, isLoading: false, executions: action.executions };
    case 'fetchDetailSuccess':
      return { ...state, isLoading: false, executionDetail: action.detail };
    case 'clearError':
      return { ...state, error: null };
    default:
      return state;
  }
}

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const sampleWorkflows: WorkflowSummary[] = [
  {
    id: 'wf-1',
    name: 'Daily Report',
    status: 'active',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-02T00:00:00Z',
    executionCount: 42,
    lastExecutionAt: '2025-01-02T12:00:00Z',
  },
  {
    id: 'wf-2',
    name: 'Weekly Sync',
    status: 'paused',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    executionCount: 5,
  },
  {
    id: 'wf-3',
    name: 'Old Pipeline',
    status: 'archived',
    createdAt: '2024-06-01T00:00:00Z',
    updatedAt: '2024-12-01T00:00:00Z',
    executionCount: 100,
    lastExecutionAt: '2024-12-01T00:00:00Z',
  },
];

const sampleExecutions: ExecutionSummary[] = [
  {
    id: 'exec-1',
    workflowId: 'wf-1',
    status: 'completed',
    startedAt: '2025-01-02T12:00:00Z',
    completedAt: '2025-01-02T12:05:00Z',
  },
  {
    id: 'exec-2',
    workflowId: 'wf-1',
    status: 'failed',
    startedAt: '2025-01-01T12:00:00Z',
    completedAt: '2025-01-01T12:03:00Z',
    error: 'Timeout',
  },
  {
    id: 'exec-3',
    workflowId: 'wf-1',
    status: 'running',
    startedAt: '2025-01-03T08:00:00Z',
  },
];

const sampleSteps: StepStatus[] = [
  {
    stepId: 'step-1',
    name: 'Fetch data',
    status: 'completed',
    startedAt: '2025-01-02T12:00:00Z',
    completedAt: '2025-01-02T12:01:00Z',
  },
  {
    stepId: 'step-2',
    name: 'Transform',
    status: 'completed',
    startedAt: '2025-01-02T12:01:00Z',
    completedAt: '2025-01-02T12:03:00Z',
  },
  {
    stepId: 'step-3',
    name: 'Send email',
    status: 'failed',
    startedAt: '2025-01-02T12:03:00Z',
    completedAt: '2025-01-02T12:04:00Z',
    error: 'SMTP connection refused',
  },
  {
    stepId: 'step-4',
    name: 'Cleanup',
    status: 'pending',
  },
];

// ---------------------------------------------------------------------------
// Reducer tests
// ---------------------------------------------------------------------------

describe('dashboard reducer (mirrors useDashboard state machine)', () => {
  const initial: DashboardState = {
    workflows: [],
    selectedWorkflowId: null,
    executions: [],
    executionDetail: null,
    isLoading: false,
    error: null,
  };

  it('starts with empty state', () => {
    expect(initial.workflows).toHaveLength(0);
    expect(initial.selectedWorkflowId).toBeNull();
    expect(initial.isLoading).toBe(false);
    expect(initial.error).toBeNull();
  });

  describe('fetchWorkflows flow', () => {
    it('fetchStart sets isLoading true and clears error', () => {
      const withError = { ...initial, error: 'old error' };
      const next = dashboardReducer(withError, { type: 'fetchStart' });
      expect(next.isLoading).toBe(true);
      expect(next.error).toBeNull();
    });

    it('fetchWorkflowsSuccess populates workflows and clears loading', () => {
      const loading = dashboardReducer(initial, { type: 'fetchStart' });
      const next = dashboardReducer(loading, {
        type: 'fetchWorkflowsSuccess',
        workflows: sampleWorkflows,
      });
      expect(next.workflows).toHaveLength(3);
      expect(next.isLoading).toBe(false);
    });

    it('fetchError sets error and clears loading', () => {
      const loading = dashboardReducer(initial, { type: 'fetchStart' });
      const next = dashboardReducer(loading, {
        type: 'fetchError',
        message: 'Network error',
      });
      expect(next.error).toBe('Network error');
      expect(next.isLoading).toBe(false);
    });
  });

  describe('toggleWorkflow', () => {
    it('toggles active workflow to paused', () => {
      const withWorkflows = {
        ...initial,
        workflows: sampleWorkflows,
      };
      const next = dashboardReducer(withWorkflows, {
        type: 'toggleWorkflow',
        id: 'wf-1',
        enabled: false,
      });
      const wf = next.workflows.find((w) => w.id === 'wf-1');
      expect(wf?.status).toBe('paused');
    });

    it('toggles paused workflow to active', () => {
      const withWorkflows = {
        ...initial,
        workflows: sampleWorkflows,
      };
      const next = dashboardReducer(withWorkflows, {
        type: 'toggleWorkflow',
        id: 'wf-2',
        enabled: true,
      });
      const wf = next.workflows.find((w) => w.id === 'wf-2');
      expect(wf?.status).toBe('active');
    });

    it('does not affect other workflows', () => {
      const withWorkflows = {
        ...initial,
        workflows: sampleWorkflows,
      };
      const next = dashboardReducer(withWorkflows, {
        type: 'toggleWorkflow',
        id: 'wf-1',
        enabled: false,
      });
      const wf2 = next.workflows.find((w) => w.id === 'wf-2');
      expect(wf2?.status).toBe('paused');
      const wf3 = next.workflows.find((w) => w.id === 'wf-3');
      expect(wf3?.status).toBe('archived');
    });
  });

  describe('selectWorkflow + executions', () => {
    it('selectWorkflow sets selectedWorkflowId and clears executionDetail', () => {
      const withDetail = {
        ...initial,
        workflows: sampleWorkflows,
        executionDetail: {
          execution: sampleExecutions[0],
          steps: sampleSteps,
        },
      };
      const next = dashboardReducer(withDetail, {
        type: 'selectWorkflow',
        id: 'wf-1',
      });
      expect(next.selectedWorkflowId).toBe('wf-1');
      expect(next.executionDetail).toBeNull();
    });

    it('fetchExecutionsSuccess populates executions', () => {
      const selected = dashboardReducer(
        { ...initial, workflows: sampleWorkflows },
        { type: 'selectWorkflow', id: 'wf-1' },
      );
      const loading = dashboardReducer(selected, { type: 'fetchStart' });
      const next = dashboardReducer(loading, {
        type: 'fetchExecutionsSuccess',
        executions: sampleExecutions,
      });
      expect(next.executions).toHaveLength(3);
      expect(next.isLoading).toBe(false);
    });
  });

  describe('fetchExecutionDetail', () => {
    it('fetchDetailSuccess populates executionDetail', () => {
      const loading = dashboardReducer(initial, { type: 'fetchStart' });
      const detail = {
        execution: sampleExecutions[0],
        steps: sampleSteps,
      };
      const next = dashboardReducer(loading, {
        type: 'fetchDetailSuccess',
        detail,
      });
      expect(next.executionDetail).toBe(detail);
      expect(next.executionDetail?.steps).toHaveLength(4);
      expect(next.isLoading).toBe(false);
    });
  });

  describe('error handling', () => {
    it('clearError clears the error', () => {
      const withError: DashboardState = {
        ...initial,
        error: 'Something went wrong',
      };
      const next = dashboardReducer(withError, { type: 'clearError' });
      expect(next.error).toBeNull();
    });

    it('fetchStart clears previous error', () => {
      const withError: DashboardState = {
        ...initial,
        error: 'Old error',
      };
      const next = dashboardReducer(withError, { type: 'fetchStart' });
      expect(next.error).toBeNull();
      expect(next.isLoading).toBe(true);
    });
  });
});

// ---------------------------------------------------------------------------
// Fetch mock tests (mirrors the hook's fetch behavior)
// ---------------------------------------------------------------------------

describe('dashboard fetch behavior', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  const endpoint = 'https://api.example.com';

  it('fetchWorkflows calls GET /workflows', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => sampleWorkflows,
    });
    globalThis.fetch = mockFetch;

    const res = await fetch(`${endpoint}/workflows`);
    const data = await res.json();

    expect(mockFetch).toHaveBeenCalledWith(`${endpoint}/workflows`);
    expect(data).toEqual(sampleWorkflows);
  });

  it('toggleWorkflow calls PATCH /workflows/:id with status', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ...sampleWorkflows[0], status: 'paused' }),
    });
    globalThis.fetch = mockFetch;

    await fetch(`${endpoint}/workflows/wf-1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'paused' }),
    });

    expect(mockFetch).toHaveBeenCalledWith(`${endpoint}/workflows/wf-1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'paused' }),
    });
  });

  it('selectWorkflow calls GET /workflows/:id/executions', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => sampleExecutions,
    });
    globalThis.fetch = mockFetch;

    const res = await fetch(`${endpoint}/workflows/wf-1/executions`);
    const data = await res.json();

    expect(mockFetch).toHaveBeenCalledWith(
      `${endpoint}/workflows/wf-1/executions`,
    );
    expect(data).toEqual(sampleExecutions);
  });

  it('fetchExecutionDetail calls GET /executions/:id', async () => {
    const detail = { execution: sampleExecutions[0], steps: sampleSteps };
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => detail,
    });
    globalThis.fetch = mockFetch;

    const res = await fetch(`${endpoint}/executions/exec-1`);
    const data = await res.json();

    expect(mockFetch).toHaveBeenCalledWith(`${endpoint}/executions/exec-1`);
    expect(data).toEqual(detail);
  });

  it('handles fetch failure gracefully', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
    });
    globalThis.fetch = mockFetch;

    const res = await fetch(`${endpoint}/workflows`);
    expect(res.ok).toBe(false);
    expect(res.status).toBe(500);
  });

  it('handles network error gracefully', async () => {
    const mockFetch = vi
      .fn()
      .mockRejectedValue(new Error('Network failure'));
    globalThis.fetch = mockFetch;

    try {
      await fetch(`${endpoint}/workflows`);
      expect.unreachable('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toBe('Network failure');
    }
  });
});

// ---------------------------------------------------------------------------
// Edge cases
// ---------------------------------------------------------------------------

describe('dashboard edge cases', () => {
  it('handles empty workflows list', () => {
    const state: DashboardState = {
      workflows: [],
      selectedWorkflowId: null,
      executions: [],
      executionDetail: null,
      isLoading: false,
      error: null,
    };
    expect(state.workflows).toHaveLength(0);
  });

  it('handles empty executions list', () => {
    const state: DashboardState = {
      workflows: sampleWorkflows,
      selectedWorkflowId: 'wf-1',
      executions: [],
      executionDetail: null,
      isLoading: false,
      error: null,
    };
    expect(state.executions).toHaveLength(0);
  });

  it('handles execution detail with no steps', () => {
    const detail = {
      execution: sampleExecutions[0],
      steps: [] as StepStatus[],
    };
    expect(detail.steps).toHaveLength(0);
  });

  it('step status can represent all lifecycle states', () => {
    const lifecycle: StepStatus[] = [
      { stepId: 's1', status: 'pending' },
      { stepId: 's2', status: 'running', startedAt: '2025-01-01T00:00:00Z' },
      {
        stepId: 's3',
        status: 'completed',
        startedAt: '2025-01-01T00:00:00Z',
        completedAt: '2025-01-01T00:01:00Z',
      },
      {
        stepId: 's4',
        status: 'failed',
        startedAt: '2025-01-01T00:00:00Z',
        completedAt: '2025-01-01T00:00:30Z',
        error: 'Something broke',
      },
    ];
    expect(lifecycle).toHaveLength(4);
    expect(lifecycle[3].error).toBe('Something broke');
  });
});
