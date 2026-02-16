/**
 * VertebraRouter — framework-agnostic REST API router for managing workflows
 * and executions.
 *
 * Routes:
 *   POST   /workflows            — create a new workflow
 *   GET    /workflows            — list workflows (pagination via ?limit=N&offset=N)
 *   GET    /workflows/:id        — get a single workflow
 *   PATCH  /workflows/:id        — update workflow (status, definition)
 *   DELETE /workflows/:id        — delete workflow
 *   POST   /workflows/:id/execute — trigger execution
 *   GET    /executions           — list executions (?workflowId=X, pagination)
 *   GET    /executions/:id       — get a single execution with events
 */

import type { StorageAdapter } from '../storage/interface.js';
import type { WorkflowExecutor } from '../engine/executor.js';
import type { Workflow } from '../storage/types.js';
import type {
  VertebraRequest,
  VertebraResponse,
  VertebraHandler,
  RouterOptions,
  RouteDefinition,
} from './types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function generateId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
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

// ---------------------------------------------------------------------------
// VertebraRouter
// ---------------------------------------------------------------------------

export class VertebraRouter {
  readonly #storage: StorageAdapter;
  readonly #executor: WorkflowExecutor | undefined;
  readonly #basePath: string;
  readonly #routes: RouteDefinition[];

  constructor(options: RouterOptions) {
    this.#storage = options.storage;
    this.#executor = options.executor;
    // Normalise basePath: ensure leading slash, strip trailing slash
    const raw = options.basePath ?? '/vertebra';
    this.#basePath = raw.endsWith('/') ? raw.slice(0, -1) : raw;

    this.#routes = [
      { method: 'POST', pattern: '/workflows', handler: this.#createWorkflow },
      { method: 'GET', pattern: '/workflows', handler: this.#listWorkflows },
      { method: 'GET', pattern: '/workflows/:id', handler: this.#getWorkflow },
      {
        method: 'PATCH',
        pattern: '/workflows/:id',
        handler: this.#updateWorkflow,
      },
      {
        method: 'DELETE',
        pattern: '/workflows/:id',
        handler: this.#deleteWorkflow,
      },
      {
        method: 'POST',
        pattern: '/workflows/:id/execute',
        handler: this.#executeWorkflow,
      },
      {
        method: 'GET',
        pattern: '/executions',
        handler: this.#listExecutions,
      },
      {
        method: 'GET',
        pattern: '/executions/:id',
        handler: this.#getExecution,
      },
    ];
  }

  // -----------------------------------------------------------------------
  // Public dispatch
  // -----------------------------------------------------------------------

  /**
   * Dispatch an incoming request to the matching route handler.
   *
   * @returns `true` if a route matched and was handled, `false` otherwise.
   */
  async handle(req: VertebraRequest, res: VertebraResponse): Promise<boolean> {
    const method = req.method.toUpperCase();

    // Strip basePath prefix from the request path
    let relativePath = req.path;
    if (this.#basePath && relativePath.startsWith(this.#basePath)) {
      relativePath = relativePath.slice(this.#basePath.length) || '/';
    } else {
      // Path doesn't match basePath — not ours
      return false;
    }

    // Try each route (order matters — more specific patterns first)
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

    // No route matched
    return false;
  }

  // -----------------------------------------------------------------------
  // Route handlers
  // -----------------------------------------------------------------------

  #createWorkflow: VertebraHandler = async (req, res) => {
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Request body is required' });
      return;
    }

    const { name, description, definition, userId } = body as {
      name?: string;
      description?: string;
      definition?: unknown;
      userId?: string;
    };

    if (!name || typeof name !== 'string') {
      res.status(400).json({ error: 'Field "name" is required and must be a string' });
      return;
    }
    if (!userId || typeof userId !== 'string') {
      res.status(400).json({ error: 'Field "userId" is required and must be a string' });
      return;
    }
    if (definition === undefined || definition === null) {
      res.status(400).json({ error: 'Field "definition" is required' });
      return;
    }

    // Validate the definition is at least valid JSON / object
    let definitionStr: string;
    if (typeof definition === 'string') {
      try {
        JSON.parse(definition);
        definitionStr = definition;
      } catch {
        res.status(400).json({ error: 'Field "definition" is not valid JSON' });
        return;
      }
    } else if (typeof definition === 'object') {
      definitionStr = JSON.stringify(definition);
    } else {
      res.status(400).json({ error: 'Field "definition" must be an object or JSON string' });
      return;
    }

    const now = new Date().toISOString();
    const workflow: Workflow = {
      id: generateId(),
      userId,
      name,
      description: typeof description === 'string' ? description : '',
      definition: definitionStr,
      status: 'draft',
      createdAt: now,
      updatedAt: now,
    };

    await this.#storage.saveWorkflow(workflow);
    res.status(201).json(workflow);
  };

  #listWorkflows: VertebraHandler = async (req, res) => {
    const userId = (req.query.userId as string) || '';
    const limit = parseInt(req.query.limit ?? '50', 10);
    const offset = parseInt(req.query.offset ?? '0', 10);

    const all = await this.#storage.listWorkflows(userId);
    const page = all.slice(offset, offset + limit);

    res.status(200).json({
      data: page,
      total: all.length,
      limit,
      offset,
    });
  };

  #getWorkflow: VertebraHandler = async (req, res) => {
    const id = req.params.id!;
    const workflow = await this.#storage.getWorkflow(id);
    if (!workflow) {
      res.status(404).json({ error: `Workflow not found: ${id}` });
      return;
    }
    res.status(200).json(workflow);
  };

  #updateWorkflow: VertebraHandler = async (req, res) => {
    const id = req.params.id!;
    const workflow = await this.#storage.getWorkflow(id);
    if (!workflow) {
      res.status(404).json({ error: `Workflow not found: ${id}` });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Request body is required' });
      return;
    }

    // Apply allowed updates
    if (typeof body.status === 'string') {
      const validStatuses = ['draft', 'active', 'paused', 'archived'];
      if (!validStatuses.includes(body.status)) {
        res.status(400).json({
          error: `Invalid status "${body.status}". Must be one of: ${validStatuses.join(', ')}`,
        });
        return;
      }
      await this.#storage.updateWorkflowStatus(id, body.status);
      workflow.status = body.status as Workflow['status'];
    }

    if (body.definition !== undefined) {
      let definitionStr: string;
      if (typeof body.definition === 'string') {
        try {
          JSON.parse(body.definition);
          definitionStr = body.definition;
        } catch {
          res.status(400).json({ error: 'Field "definition" is not valid JSON' });
          return;
        }
      } else if (typeof body.definition === 'object' && body.definition !== null) {
        definitionStr = JSON.stringify(body.definition);
      } else {
        res.status(400).json({ error: 'Field "definition" must be an object or JSON string' });
        return;
      }
      workflow.definition = definitionStr;
    }

    if (typeof body.name === 'string') {
      workflow.name = body.name;
    }
    if (typeof body.description === 'string') {
      workflow.description = body.description;
    }

    workflow.updatedAt = new Date().toISOString();

    // Re-save the full workflow
    await this.#storage.saveWorkflow(workflow);
    res.status(200).json(workflow);
  };

  #deleteWorkflow: VertebraHandler = async (req, res) => {
    const id = req.params.id!;
    const workflow = await this.#storage.getWorkflow(id);
    if (!workflow) {
      res.status(404).json({ error: `Workflow not found: ${id}` });
      return;
    }
    await this.#storage.deleteWorkflow(id);
    res.status(200).json({ deleted: true, id });
  };

  #executeWorkflow: VertebraHandler = async (req, res) => {
    if (!this.#executor) {
      res.status(501).json({ error: 'Workflow executor is not configured' });
      return;
    }

    const id = req.params.id!;
    const workflow = await this.#storage.getWorkflow(id);
    if (!workflow) {
      res.status(404).json({ error: `Workflow not found: ${id}` });
      return;
    }

    const body = (req.body as Record<string, unknown>) ?? {};
    const triggerData =
      typeof body.triggerData === 'object' && body.triggerData !== null
        ? (body.triggerData as Record<string, unknown>)
        : {};
    const userId = typeof body.userId === 'string' ? body.userId : undefined;

    try {
      const execution = await this.#executor.execute(id, triggerData, {
        userId,
      });
      res.status(201).json(execution);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Execution failed';
      res.status(400).json({ error: message });
    }
  };

  #listExecutions: VertebraHandler = async (req, res) => {
    const workflowId = req.query.workflowId ?? '';
    const limit = parseInt(req.query.limit ?? '50', 10);
    const offset = parseInt(req.query.offset ?? '0', 10);

    const all = await this.#storage.listExecutions(workflowId);
    const page = all.slice(offset, offset + limit);

    res.status(200).json({
      data: page,
      total: all.length,
      limit,
      offset,
    });
  };

  #getExecution: VertebraHandler = async (req, res) => {
    const id = req.params.id!;
    const execution = await this.#storage.getExecution(id);
    if (!execution) {
      res.status(404).json({ error: `Execution not found: ${id}` });
      return;
    }

    // Include events for the detail view
    const events = await this.#storage.getEvents(id);
    res.status(200).json({ ...execution, events });
  };
}
