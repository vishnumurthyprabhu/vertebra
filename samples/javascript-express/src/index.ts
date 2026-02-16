/**
 * Vertebra Express Server Sample — Task Manager
 *
 * This is a complete server-side Vertebra integration that demonstrates:
 * 1. Defining APIs and Triggers
 * 2. Setting up SQLite storage (in-memory)
 * 3. Creating a WorkflowExecutor
 * 4. Mounting WorkflowAPIRouter on Express (15 endpoints)
 * 5. Adding app routes that emit triggers
 * 6. Simple bearer token authentication
 *
 * Run: npm install && npm start
 * Server starts on http://localhost:3000
 *
 * This server is required by the Python, Rust, and Java client samples.
 */

import express from 'express';
import {
  SQLiteStorageAdapter,
  WorkflowExecutor,
  WorkflowAPIRouter,
  PermissionManager,
} from '@vertebra/core';
import type { VertebraRequest, VertebraResponse } from '@vertebra/core';
import { apiRegistry, tasks } from './apis.js';
import { triggerRegistry } from './triggers.js';

const PORT = parseInt(process.env.PORT ?? '3000', 10);
const API_KEY = process.env.VERTEBRA_API_KEY ?? 'vbr_demo';

async function main() {
  // ── Step 1: Initialize storage ──────────────────────────────────
  // Using in-memory SQLite for this sample. In production, use a file path
  // like './vertebra.db' for persistence across restarts.
  const storage = new SQLiteStorageAdapter(':memory:');
  await storage.initialize();
  console.log('[Vertebra] Storage initialized (in-memory SQLite)');

  // ── Step 2: Create the workflow executor ────────────────────────
  // The executor runs workflow steps, calling your APIs and checkpointing
  // progress via the storage adapter for crash recovery.
  const executor = new WorkflowExecutor({
    storage,
    apiRegistry,
    triggerRegistry,
    onStepStart: async (_ctx, stepId) => {
      console.log(`  [Executor] Step started: ${stepId}`);
    },
    onStepComplete: async (_ctx, result) => {
      console.log(`  [Executor] Step completed: ${result.stepId} (${result.status})`);
    },
    onExecutionComplete: async (ctx, status) => {
      console.log(`  [Executor] Execution ${ctx.executionId} finished: ${status}`);
    },
  });

  // ── Step 3: Create the permission manager ───────────────────────
  const permissionManager = new PermissionManager(storage);

  // ── Step 4: Create the WorkflowAPIRouter ────────────────────────
  // WorkflowAPIRouter extends VertebraRouter with 7 additional endpoints
  // for LLM generation, permissions, and per-workflow execution listing.
  // Total: 15 endpoints exposed under /api.
  const vertebraRouter = new WorkflowAPIRouter({
    storage,
    executor,
    permissionManager,
    basePath: '/api',
    // LLM pipeline is optional — omitted here since it requires an API key.
    // When clients call /api/workflows/generate, they'll get a 501 response
    // explaining that LLM is not configured.
    //
    // To enable: set ANTHROPIC_API_KEY and configure the pipeline:
    //   pipeline: new LLMPipeline(new AnthropicAdapter({ apiKey: ... })),

    // Prompt context tells the LLM what APIs and triggers are available
    promptContext: {
      apis: apiRegistry.list().map((api) => ({
        name: api.name,
        description: api.description,
        input: api.input,
        riskLevel: api.riskLevel ?? 'normal',
      })),
      triggers: triggerRegistry.list().map((trigger) => ({
        name: trigger.name,
        description: trigger.description,
        schema: trigger.schema,
      })),
    },
  });

  // ── Step 5: Create Express app ──────────────────────────────────
  const app = express();
  app.use(express.json());

  // ── Step 6: Health check endpoint under /api ─────────────────────
  // SDK clients call GET /health relative to the base URL, so we need
  // a health endpoint at /api/health. No auth required for health checks.
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // ── Step 7: Simple bearer token authentication ──────────────────
  // In production, use a proper auth middleware (JWT, OAuth, etc.)
  app.use('/api', (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Authorization header' });
      return;
    }
    const token = authHeader.slice(7);
    if (token !== API_KEY) {
      res.status(403).json({ error: 'Invalid API key' });
      return;
    }
    next();
  });

  // ── Step 8: Mount Vertebra API router ───────────────────────────
  // The WorkflowAPIRouter uses its own request/response types, so we
  // create a thin adapter to bridge Express and Vertebra.
  app.use('/api', (req, res, next) => {
    const vertebraReq: VertebraRequest = {
      method: req.method,
      path: (req.originalUrl ?? req.path).split('?')[0]!,
      params: req.params ?? {},
      query: (req.query ?? {}) as Record<string, string>,
      body: req.body ?? null,
      headers: req.headers as Record<string, string | string[] | undefined>,
    };

    const vertebraRes: VertebraResponse = {
      status(code: number) {
        res.status(code);
        return vertebraRes;
      },
      json(data: unknown) {
        res.json(data);
      },
      send(data: string) {
        res.send(data);
      },
    };

    vertebraRouter
      .handle(vertebraReq, vertebraRes)
      .then((handled) => {
        if (!handled) next();
      })
      .catch(() => next());
  });

  // ── Step 8: App routes that emit triggers ───────────────────────
  // These are your application's own endpoints. They use Vertebra's
  // executor to run workflows when business events occur.

  // Create a task and emit the task.created trigger
  app.post('/tasks', async (req, res) => {
    const { title, assignee, priority = 'medium', creator = 'system' } = req.body;
    if (!title || !assignee) {
      res.status(400).json({ error: 'title and assignee are required' });
      return;
    }

    // Create the task via the API handler directly
    const task = {
      id: `task-${tasks.length + 1}`,
      title,
      assignee,
      priority,
      status: 'open' as const,
      createdAt: new Date().toISOString(),
      completedAt: null,
    };
    tasks.push(task);

    console.log(`[App] Task created: "${title}" (${task.id})`);
    console.log(`[App] Emitting trigger: task.created`);

    // In a real app, you would find active workflows listening for task.created
    // and execute them. For this demo, we just log the trigger emission.
    // The client samples demonstrate triggering workflows via the API instead.

    res.status(201).json(task);
  });

  // Complete a task and emit the task.completed trigger
  app.post('/tasks/:id/complete', async (req, res) => {
    const task = tasks.find((t) => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ error: `Task not found: ${req.params.id}` });
      return;
    }

    task.status = 'completed';
    task.completedAt = new Date().toISOString();

    console.log(`[App] Task completed: "${task.title}" (${task.id})`);
    console.log(`[App] Emitting trigger: task.completed`);

    res.status(200).json(task);
  });

  // List all tasks
  app.get('/tasks', (_req, res) => {
    res.json({ data: tasks, total: tasks.length });
  });

  // Health check (no auth required)
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'vertebra-express-sample' });
  });

  // ── Step 9: Start server ────────────────────────────────────────
  app.listen(PORT, () => {
    console.log('');
    console.log('===========================================');
    console.log('  Vertebra Express Server — Task Manager');
    console.log('===========================================');
    console.log('');
    console.log(`  Server:    http://localhost:${PORT}`);
    console.log(`  API Base:  http://localhost:${PORT}/api`);
    console.log(`  API Key:   ${API_KEY}`);
    console.log('');
    console.log('  App Routes:');
    console.log(`    POST /tasks              — Create a task`);
    console.log(`    POST /tasks/:id/complete — Complete a task`);
    console.log(`    GET  /tasks              — List tasks`);
    console.log(`    GET  /health             — Health check`);
    console.log('');
    console.log('  Vertebra API (15 endpoints on /api):');
    console.log(`    POST   /api/workflows              — Create workflow`);
    console.log(`    GET    /api/workflows              — List workflows`);
    console.log(`    GET    /api/workflows/:id          — Get workflow`);
    console.log(`    PATCH  /api/workflows/:id          — Update workflow`);
    console.log(`    DELETE /api/workflows/:id          — Delete workflow`);
    console.log(`    POST   /api/workflows/:id/execute  — Execute workflow`);
    console.log(`    GET    /api/executions             — List executions`);
    console.log(`    GET    /api/executions/:id         — Get execution`);
    console.log(`    POST   /api/workflows/generate         — Generate workflow (LLM)`);
    console.log(`    POST   /api/workflows/generate/refine  — Refine workflow (LLM)`);
    console.log(`    POST   /api/workflows/generate/accept  — Accept workflow (LLM)`);
    console.log(`    GET    /api/workflows/:id/permissions       — List permissions`);
    console.log(`    POST   /api/workflows/:id/permissions/grant — Grant permission`);
    console.log(`    POST   /api/workflows/:id/permissions/revoke — Revoke permission`);
    console.log(`    GET    /api/workflows/:id/executions        — Workflow executions`);
    console.log('');
    console.log('  Ready for client connections!');
    console.log('');
  });

  // Graceful shutdown
  process.on('SIGINT', async () => {
    console.log('\n[Vertebra] Shutting down...');
    await storage.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
