/**
 * WorkflowAPIRouter — extends VertebraRouter with LLM-powered workflow
 * generation, refinement, and permission management endpoints.
 *
 * Additional routes (beyond base VertebraRouter):
 *   POST   /workflows/generate           — Generate workflow from NL description
 *   POST   /workflows/generate/refine    — Refine a generated description
 *   POST   /workflows/generate/accept    — Accept description and generate WDL
 *   GET    /workflows/:id/permissions    — List permissions for a workflow
 *   POST   /workflows/:id/permissions/grant  — Grant permission
 *   POST   /workflows/:id/permissions/revoke — Revoke permission
 *   GET    /workflows/:id/executions     — List executions for a workflow
 */

import type { StorageAdapter } from '../storage/interface.js';
import type { LLMPipeline } from '../llm/pipeline.js';
import type { ValidationPipeline } from '../llm/validation-pipeline.js';
import type { PermissionManager } from '../permissions/manager.js';
import type { PromptContext } from '../llm/prompts.js';
import { WorkflowRefinementSession } from '../llm/refinement.js';
import type {
  VertebraRequest,
  VertebraResponse,
  VertebraHandler,
  WorkflowAPIRouterOptions,
  RouteDefinition,
} from './types.js';
import { VertebraRouter } from './router.js';

// ---------------------------------------------------------------------------
// WorkflowAPIRouter
// ---------------------------------------------------------------------------

/**
 * Extends {@link VertebraRouter} with LLM-powered workflow generation,
 * iterative refinement, and permission management endpoints.
 *
 * The base router handles standard CRUD and execution endpoints. This class
 * wraps it and adds additional routes that are dispatched first (more-specific
 * patterns before less-specific ones).
 */
export class WorkflowAPIRouter {
  readonly #baseRouter: VertebraRouter;
  readonly #storage: StorageAdapter;
  readonly #pipeline: LLMPipeline | undefined;
  readonly #validationPipeline: ValidationPipeline | undefined;
  readonly #permissionManager: PermissionManager | undefined;
  readonly #promptContext: PromptContext;
  readonly #basePath: string;
  readonly #routes: RouteDefinition[];

  /**
   * Active refinement sessions keyed by a caller-provided session ID.
   * In a real deployment these would be persisted or stored in a cache;
   * for now they live in-memory.
   */
  readonly #sessions = new Map<string, WorkflowRefinementSession>();

  constructor(options: WorkflowAPIRouterOptions) {
    this.#baseRouter = new VertebraRouter(options);
    this.#storage = options.storage;
    this.#pipeline = options.pipeline;
    this.#validationPipeline = options.validationPipeline;
    this.#permissionManager = options.permissionManager;
    this.#promptContext = options.promptContext ?? { apis: [], triggers: [] };

    const raw = options.basePath ?? '/vertebra';
    this.#basePath = raw.endsWith('/') ? raw.slice(0, -1) : raw;

    // Routes are checked in order — more specific patterns first.
    this.#routes = [
      {
        method: 'POST',
        pattern: '/workflows/generate/refine',
        handler: this.#refineWorkflow,
      },
      {
        method: 'POST',
        pattern: '/workflows/generate/accept',
        handler: this.#acceptDescription,
      },
      {
        method: 'POST',
        pattern: '/workflows/generate',
        handler: this.#generateWorkflow,
      },
      {
        method: 'GET',
        pattern: '/workflows/:id/permissions',
        handler: this.#listPermissions,
      },
      {
        method: 'POST',
        pattern: '/workflows/:id/permissions/grant',
        handler: this.#grantPermission,
      },
      {
        method: 'POST',
        pattern: '/workflows/:id/permissions/revoke',
        handler: this.#revokePermission,
      },
      {
        method: 'GET',
        pattern: '/workflows/:id/executions',
        handler: this.#listWorkflowExecutions,
      },
    ];
  }

  // -----------------------------------------------------------------------
  // Public dispatch
  // -----------------------------------------------------------------------

  /**
   * Dispatch an incoming request. Tries the extended routes first, then
   * falls back to the base {@link VertebraRouter}.
   *
   * @returns `true` if a route matched and was handled, `false` otherwise.
   */
  async handle(req: VertebraRequest, res: VertebraResponse): Promise<boolean> {
    const method = req.method.toUpperCase();

    // Strip basePath prefix
    let relativePath = req.path;
    if (this.#basePath && relativePath.startsWith(this.#basePath)) {
      relativePath = relativePath.slice(this.#basePath.length) || '/';
    } else {
      // Not our basePath — delegate to base router (which will also return false)
      return this.#baseRouter.handle(req, res);
    }

    // Try extended routes first (more-specific patterns)
    for (const route of this.#routes) {
      if (route.method !== method) continue;
      const params = matchPath(route.pattern, relativePath);
      if (params !== null) {
        req.params = params;
        try {
          await route.handler(req, res);
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Internal server error';
          res.status(500).json({ error: message });
        }
        return true;
      }
    }

    // Fall back to the base router for standard CRUD routes
    return this.#baseRouter.handle(req, res);
  }

  // -----------------------------------------------------------------------
  // LLM-powered generation routes
  // -----------------------------------------------------------------------

  /**
   * POST /workflows/generate
   *
   * Accepts a natural language description, runs Phase 1 (NL -> structured
   * description), optionally validates, and returns the description along
   * with a session ID for further refinement.
   */
  #generateWorkflow: VertebraHandler = async (req, res) => {
    if (!this.#pipeline) {
      res.status(501).json({ error: 'LLM pipeline is not configured' });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Request body is required' });
      return;
    }

    const { description: naturalLanguage, sessionId } = body as {
      description?: string;
      sessionId?: string;
    };

    if (!naturalLanguage || typeof naturalLanguage !== 'string') {
      res.status(400).json({
        error: 'Field "description" is required and must be a string',
      });
      return;
    }

    // Create a new refinement session
    const session = new WorkflowRefinementSession(
      this.#pipeline,
      this.#promptContext,
    );

    const structuredDescription = await session.startNewWorkflow(naturalLanguage);

    // Store the session for future refinement
    const sid = sessionId ?? generateSessionId();
    this.#sessions.set(sid, session);

    res.status(200).json({
      sessionId: sid,
      description: structuredDescription,
      state: session.getState(),
    });
  };

  /**
   * POST /workflows/generate/refine
   *
   * Accepts feedback on a previously generated description and returns the
   * refined description.
   */
  #refineWorkflow: VertebraHandler = async (req, res) => {
    if (!this.#pipeline) {
      res.status(501).json({ error: 'LLM pipeline is not configured' });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Request body is required' });
      return;
    }

    const { sessionId, feedback } = body as {
      sessionId?: string;
      feedback?: string;
    };

    if (!sessionId || typeof sessionId !== 'string') {
      res.status(400).json({
        error: 'Field "sessionId" is required and must be a string',
      });
      return;
    }
    if (!feedback || typeof feedback !== 'string') {
      res.status(400).json({
        error: 'Field "feedback" is required and must be a string',
      });
      return;
    }

    const session = this.#sessions.get(sessionId);
    if (!session) {
      res.status(404).json({ error: `Session not found: ${sessionId}` });
      return;
    }

    const refined = await session.refineDescription(feedback);

    res.status(200).json({
      sessionId,
      description: refined,
      state: session.getState(),
    });
  };

  /**
   * POST /workflows/generate/accept
   *
   * Accepts the current description and generates WDL via Phase 2. Optionally
   * validates the generated WDL.
   */
  #acceptDescription: VertebraHandler = async (req, res) => {
    if (!this.#pipeline) {
      res.status(501).json({ error: 'LLM pipeline is not configured' });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Request body is required' });
      return;
    }

    const { sessionId } = body as { sessionId?: string };

    if (!sessionId || typeof sessionId !== 'string') {
      res.status(400).json({
        error: 'Field "sessionId" is required and must be a string',
      });
      return;
    }

    const session = this.#sessions.get(sessionId);
    if (!session) {
      res.status(404).json({ error: `Session not found: ${sessionId}` });
      return;
    }

    const wdl = await session.acceptDescription();

    // Optionally validate with the validation pipeline
    let validation: { valid: boolean; stage?: string; errors?: unknown[] } | undefined;
    if (this.#validationPipeline) {
      const result = this.#validationPipeline.validate(wdl);
      validation = result.valid
        ? { valid: true }
        : { valid: false, stage: result.stage, errors: result.errors };
    }

    res.status(200).json({
      sessionId,
      wdl,
      description: session.getCurrentDescription(),
      state: session.getState(),
      validation,
    });
  };

  // -----------------------------------------------------------------------
  // Permission management routes
  // -----------------------------------------------------------------------

  /**
   * GET /workflows/:id/permissions?userId=X
   *
   * List permission grants for a workflow, filtered by userId.
   */
  #listPermissions: VertebraHandler = async (req, res) => {
    if (!this.#permissionManager) {
      res.status(501).json({ error: 'Permission manager is not configured' });
      return;
    }

    const workflowId = req.params.id!;
    const userId = req.query.userId ?? '';

    // Verify the workflow exists
    const workflow = await this.#storage.getWorkflow(workflowId);
    if (!workflow) {
      res.status(404).json({ error: `Workflow not found: ${workflowId}` });
      return;
    }

    const grants = await this.#permissionManager.listForUser(userId, workflowId);

    res.status(200).json({ data: grants, workflowId });
  };

  /**
   * POST /workflows/:id/permissions/grant
   *
   * Grant a permission for a user on a workflow.
   */
  #grantPermission: VertebraHandler = async (req, res) => {
    if (!this.#permissionManager) {
      res.status(501).json({ error: 'Permission manager is not configured' });
      return;
    }

    const workflowId = req.params.id!;

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Request body is required' });
      return;
    }

    const { userId, permission, grantedBy } = body as {
      userId?: string;
      permission?: string;
      grantedBy?: string;
    };

    if (!userId || typeof userId !== 'string') {
      res.status(400).json({ error: 'Field "userId" is required and must be a string' });
      return;
    }
    if (!permission || typeof permission !== 'string') {
      res.status(400).json({ error: 'Field "permission" is required and must be a string' });
      return;
    }
    if (!grantedBy || typeof grantedBy !== 'string') {
      res.status(400).json({ error: 'Field "grantedBy" is required and must be a string' });
      return;
    }

    // Verify the workflow exists
    const workflow = await this.#storage.getWorkflow(workflowId);
    if (!workflow) {
      res.status(404).json({ error: `Workflow not found: ${workflowId}` });
      return;
    }

    const grant = await this.#permissionManager.grant({
      userId,
      workflowId,
      permission,
      grantedBy,
    });

    res.status(201).json(grant);
  };

  /**
   * POST /workflows/:id/permissions/revoke
   *
   * Revoke a permission for a user on a workflow.
   */
  #revokePermission: VertebraHandler = async (req, res) => {
    if (!this.#permissionManager) {
      res.status(501).json({ error: 'Permission manager is not configured' });
      return;
    }

    const workflowId = req.params.id!;

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Request body is required' });
      return;
    }

    const { userId, permission } = body as {
      userId?: string;
      permission?: string;
    };

    if (!userId || typeof userId !== 'string') {
      res.status(400).json({ error: 'Field "userId" is required and must be a string' });
      return;
    }
    if (!permission || typeof permission !== 'string') {
      res.status(400).json({ error: 'Field "permission" is required and must be a string' });
      return;
    }

    // Verify the workflow exists
    const workflow = await this.#storage.getWorkflow(workflowId);
    if (!workflow) {
      res.status(404).json({ error: `Workflow not found: ${workflowId}` });
      return;
    }

    await this.#permissionManager.revoke(userId, workflowId, permission);

    res.status(200).json({ revoked: true, userId, workflowId, permission });
  };

  // -----------------------------------------------------------------------
  // Execution listing by workflow
  // -----------------------------------------------------------------------

  /**
   * GET /workflows/:id/executions
   *
   * List executions for a specific workflow (with pagination).
   */
  #listWorkflowExecutions: VertebraHandler = async (req, res) => {
    const workflowId = req.params.id!;
    const limit = parseInt(req.query.limit ?? '50', 10);
    const offset = parseInt(req.query.offset ?? '0', 10);

    // Verify the workflow exists
    const workflow = await this.#storage.getWorkflow(workflowId);
    if (!workflow) {
      res.status(404).json({ error: `Workflow not found: ${workflowId}` });
      return;
    }

    const all = await this.#storage.listExecutions(workflowId);
    const page = all.slice(offset, offset + limit);

    res.status(200).json({
      data: page,
      total: all.length,
      limit,
      offset,
      workflowId,
    });
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function generateSessionId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `session-${globalThis.crypto.randomUUID()}`;
  }
  return `session-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Match a URL path against a pattern with `:param` segments.
 * Returns the extracted params or `null` on mismatch.
 */
function matchPath(
  pattern: string,
  path: string,
): Record<string, string> | null {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = path.split('/').filter(Boolean);

  if (patternParts.length !== pathParts.length) return null;

  const params: Record<string, string> = {};
  for (let i = 0; i < patternParts.length; i++) {
    const pp = patternParts[i]!;
    const up = pathParts[i]!;
    if (pp.startsWith(':')) {
      params[pp.slice(1)] = decodeURIComponent(up);
    } else if (pp !== up) {
      return null;
    }
  }
  return params;
}
