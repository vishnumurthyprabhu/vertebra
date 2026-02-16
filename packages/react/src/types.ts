/**
 * @vertebra/react - Shared types for workflow review UI components.
 */

/** Human-readable description of a workflow, presented for review. */
export interface WorkflowDescription {
  name: string;
  description: string;
  /** Human-readable step summaries (shown as a numbered list). */
  steps: string[];
  /** Permissions the workflow requires (e.g. "read:calendar"). */
  permissions: string[];
  /** External integrations the workflow connects to (e.g. "Slack", "GitHub"). */
  integrations: string[];
}

/* -------------------------------------------------------------------------- */
/*  Permission grant types                                                    */
/* -------------------------------------------------------------------------- */

/** A single permission requested by a workflow, with metadata for the UI. */
export interface PermissionRequest {
  permission: string;
  description: string;
  riskLevel: 'normal' | 'sensitive' | 'critical';
  required: boolean;
}

/** The user's decision on a single permission (granted or denied). */
export interface PermissionDecision {
  permission: string;
  granted: boolean;
}

/* -------------------------------------------------------------------------- */
/*  Workflow review types                                                     */
/* -------------------------------------------------------------------------- */

/** The three actions a reviewer can take. */
export type ReviewAction = 'accept' | 'reject' | 'refine';

/** State machine for the workflow review lifecycle. */
export interface ReviewState {
  status:
    | 'reviewing'
    | 'refining'
    | 'generating'
    | 'accepted'
    | 'rejected'
    | 'error';
  description: WorkflowDescription | null;
  /** WDL output produced after acceptance (populated by consumer). */
  wdl: string | null;
  error: string | null;
}

/* -------------------------------------------------------------------------- */
/*  Chat types                                                                */
/* -------------------------------------------------------------------------- */

/** A single message in the chat conversation. */
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
}

/** Theming options for the VertebraChat component. */
export interface VertebraChatTheme {
  primaryColor?: string;
  backgroundColor?: string;
  textColor?: string;
  fontFamily?: string;
  borderRadius?: string;
}

/* -------------------------------------------------------------------------- */
/*  Dashboard types                                                           */
/* -------------------------------------------------------------------------- */

/** Summary of a workflow, as returned by the dashboard listing endpoint. */
export interface WorkflowSummary {
  id: string;
  name: string;
  status: 'active' | 'paused' | 'archived';
  createdAt: string;
  updatedAt: string;
  executionCount: number;
  lastExecutionAt?: string;
}

/** Summary of a single execution, as shown in the execution history table. */
export interface ExecutionSummary {
  id: string;
  workflowId: string;
  status: 'running' | 'completed' | 'failed';
  startedAt: string;
  completedAt?: string;
  error?: string;
}

/** Status of a single step within an execution timeline. */
export interface StepStatus {
  stepId: string;
  name?: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  startedAt?: string;
  completedAt?: string;
  error?: string;
}
