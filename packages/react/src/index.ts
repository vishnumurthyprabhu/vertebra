// @vertebra/react - entry point

// Types
export type {
  WorkflowDescription,
  ReviewAction,
  ReviewState,
  PermissionRequest,
  PermissionDecision,
  ChatMessage,
  VertebraChatTheme,
  WorkflowSummary,
  ExecutionSummary,
  StepStatus,
} from './types.js';

// Hooks
export {
  useWorkflowReview,
  type UseWorkflowReviewOptions,
  type UseWorkflowReviewReturn,
} from './hooks/useWorkflowReview.js';

export {
  usePermissionGrant,
  type UsePermissionGrantOptions,
  type UsePermissionGrantReturn,
} from './hooks/usePermissionGrant.js';

export {
  useChat,
  type UseChatOptions,
  type UseChatReturn,
} from './hooks/useChat.js';

export {
  useDashboard,
  type UseDashboardOptions,
  type UseDashboardReturn,
  type ExecutionDetail,
} from './hooks/useDashboard.js';

// Components
export {
  WorkflowReview,
  type WorkflowReviewProps,
} from './components/WorkflowReview.js';

export {
  PermissionGrant,
  type PermissionGrantProps,
} from './components/PermissionGrant.js';

export {
  VertebraChat,
  type VertebraChatProps,
} from './components/VertebraChat.js';

export {
  WorkflowDashboard,
  type WorkflowDashboardProps,
} from './components/WorkflowDashboard.js';
