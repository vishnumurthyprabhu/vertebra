/**
 * Framework-agnostic router types for the Vertebra REST API middleware.
 *
 * These types abstract over Express/Fastify request/response objects so that
 * the router implementation has zero framework dependencies.
 */

import type { StorageAdapter } from '../storage/interface.js';
import type { WorkflowExecutor } from '../engine/executor.js';

// ---------------------------------------------------------------------------
// Request / Response abstractions
// ---------------------------------------------------------------------------

/**
 * Framework-agnostic incoming request.
 */
export interface VertebraRequest {
  method: string;
  path: string;
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
  headers: Record<string, string | string[] | undefined>;
}

/**
 * Framework-agnostic outgoing response.
 */
export interface VertebraResponse {
  status(code: number): VertebraResponse;
  json(data: unknown): void;
  send(data: string): void;
}

/**
 * A handler function that processes a Vertebra request.
 */
export type VertebraHandler = (
  req: VertebraRequest,
  res: VertebraResponse,
) => Promise<void>;

// ---------------------------------------------------------------------------
// Router options
// ---------------------------------------------------------------------------

/**
 * Options for creating a VertebraRouter or framework adapter.
 */
export interface RouterOptions {
  /** Storage adapter for persisting workflows and executions. */
  storage: StorageAdapter;
  /** Optional workflow executor for triggering executions via API. */
  executor?: WorkflowExecutor;
  /** Base path prefix for all routes (default: `/vertebra`). */
  basePath?: string;
}

/**
 * Extended options for {@link WorkflowAPIRouter} that adds LLM pipeline,
 * validation pipeline, and permission management capabilities.
 */
export interface WorkflowAPIRouterOptions extends RouterOptions {
  /** LLM pipeline for workflow generation (Phase 1 + Phase 2). */
  pipeline?: import('../llm/pipeline.js').LLMPipeline;
  /** Validation pipeline for validating LLM-generated WDL. */
  validationPipeline?: import('../llm/validation-pipeline.js').ValidationPipeline;
  /** Permission manager for grant/revoke/list operations. */
  permissionManager?: import('../permissions/manager.js').PermissionManager;
  /** Prompt context for LLM pipeline calls. */
  promptContext?: import('../llm/prompts.js').PromptContext;
}

// ---------------------------------------------------------------------------
// Route definition (internal)
// ---------------------------------------------------------------------------

export interface RouteDefinition {
  method: string;
  /** Pattern like `/workflows/:id` */
  pattern: string;
  handler: VertebraHandler;
}
