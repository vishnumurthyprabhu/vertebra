import { useCallback, useState } from 'react';
import type { ReviewState, WorkflowDescription } from '../types.js';

/**
 * Callback options supplied to {@link useWorkflowReview}.
 *
 * All callbacks are optional — the hook manages state transitions internally
 * and the consumer wires up side-effects (e.g. calling LLMPipeline) via these
 * callbacks.
 */
export interface UseWorkflowReviewOptions {
  onAccept?: (description: WorkflowDescription) => void | Promise<void>;
  onReject?: (description: WorkflowDescription, reason?: string) => void;
  onRefine?: (
    original: WorkflowDescription,
    editedDescription: string,
  ) => void | Promise<void>;
  onError?: (error: unknown) => void;
}

export interface UseWorkflowReviewReturn {
  state: ReviewState;
  /** Load / replace the description under review. */
  setDescription: (description: WorkflowDescription) => void;
  /** Accept the current workflow description — transitions to 'generating'. */
  accept: () => Promise<void>;
  /** Reject the workflow — transitions to 'rejected'. */
  reject: (reason?: string) => void;
  /** Begin or submit a refinement — transitions to 'refining'. */
  refine: (editedDescription: string) => Promise<void>;
  /** Reset state back to 'reviewing' (e.g. after error). */
  reset: () => void;
}

const initialState: ReviewState = {
  status: 'reviewing',
  description: null,
  wdl: null,
  error: null,
};

/**
 * Pure state-machine hook for the workflow review lifecycle.
 *
 * Does **not** import or depend on `LLMPipeline` — the consumer is responsible
 * for wiring up pipeline calls inside the provided callbacks.
 */
export function useWorkflowReview(
  options: UseWorkflowReviewOptions = {},
): UseWorkflowReviewReturn {
  const [state, setState] = useState<ReviewState>(initialState);

  const setDescription = useCallback((description: WorkflowDescription) => {
    setState({
      status: 'reviewing',
      description,
      wdl: null,
      error: null,
    });
  }, []);

  const accept = useCallback(async () => {
    if (!state.description) return;
    setState((prev) => ({ ...prev, status: 'generating', error: null }));
    try {
      await options.onAccept?.(state.description);
      setState((prev) => ({ ...prev, status: 'accepted' }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setState((prev) => ({ ...prev, status: 'error', error: message }));
      options.onError?.(err);
    }
  }, [state.description, options]);

  const reject = useCallback(
    (reason?: string) => {
      if (!state.description) return;
      setState((prev) => ({ ...prev, status: 'rejected', error: null }));
      options.onReject?.(state.description, reason);
    },
    [state.description, options],
  );

  const refine = useCallback(
    async (editedDescription: string) => {
      if (!state.description) return;
      setState((prev) => ({ ...prev, status: 'refining', error: null }));
      try {
        await options.onRefine?.(state.description, editedDescription);
        setState((prev) => ({ ...prev, status: 'reviewing' }));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setState((prev) => ({ ...prev, status: 'error', error: message }));
        options.onError?.(err);
      }
    },
    [state.description, options],
  );

  const reset = useCallback(() => {
    setState((prev) => ({
      ...prev,
      status: 'reviewing',
      error: null,
    }));
  }, []);

  return { state, setDescription, accept, reject, refine, reset };
}
