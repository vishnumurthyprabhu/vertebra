# Vertebra Express Server Sample — Task Manager

A complete server-side Vertebra integration using Express.js and TypeScript. This server embeds the Vertebra workflow engine and exposes all 15 API endpoints that the Python, Rust, and Java client samples connect to.

## What You'll Learn

- Define APIs with `defineAPIs()` — input schemas, risk levels, and handler functions
- Define triggers with `defineTriggers()` — event schemas for workflow activation
- Set up `SQLiteStorageAdapter` for workflow and execution persistence
- Create a `WorkflowExecutor` with lifecycle hooks
- Mount `WorkflowAPIRouter` on Express with bearer token authentication
- Build app routes that emit triggers for business events

## Prerequisites

- Node.js >= 18
- npm

## Setup

```bash
cd samples/javascript-express
npm install
npm start
```

The server starts on `http://localhost:3000`.

## Available Endpoints

### App Routes (no Vertebra auth required)

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/tasks` | Create a task (body: `{ title, assignee, priority? }`) |
| `POST` | `/tasks/:id/complete` | Mark a task as completed |
| `GET` | `/tasks` | List all tasks |
| `GET` | `/health` | Health check |

### Vertebra API (requires `Authorization: Bearer vbr_demo`)

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/workflows` | Create a workflow |
| `GET` | `/api/workflows` | List workflows |
| `GET` | `/api/workflows/:id` | Get a workflow |
| `PATCH` | `/api/workflows/:id` | Update a workflow |
| `DELETE` | `/api/workflows/:id` | Delete a workflow |
| `POST` | `/api/workflows/:id/execute` | Execute a workflow |
| `GET` | `/api/executions` | List executions |
| `GET` | `/api/executions/:id` | Get execution with events |
| `POST` | `/api/workflows/generate` | Generate workflow from NL (requires LLM) |
| `POST` | `/api/workflows/generate/refine` | Refine generated workflow (requires LLM) |
| `POST` | `/api/workflows/generate/accept` | Accept and produce WDL (requires LLM) |
| `GET` | `/api/workflows/:id/permissions` | List permissions |
| `POST` | `/api/workflows/:id/permissions/grant` | Grant permission |
| `POST` | `/api/workflows/:id/permissions/revoke` | Revoke permission |
| `GET` | `/api/workflows/:id/executions` | List workflow executions |

## Testing with curl

```bash
# Health check
curl http://localhost:3000/health

# Create a workflow
curl -X POST http://localhost:3000/api/workflows \
  -H "Authorization: Bearer vbr_demo" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Task Notification Workflow",
    "userId": "user-1",
    "definition": "{\"version\":\"1\",\"id\":\"task-notification\",\"name\":\"Task Notification Workflow\",\"trigger\":{\"type\":\"event\",\"event\":\"task.created\"},\"permissions\":[\"notifications:send\"],\"steps\":[{\"id\":\"notify-assignee\",\"type\":\"api_call\",\"api\":\"notifyUser\",\"input\":{\"to\":\"{{ trigger.data.assignee }}\",\"message\":\"New task assigned: {{ trigger.data.title }}\"}}]}"
  }'

# List workflows
curl http://localhost:3000/api/workflows \
  -H "Authorization: Bearer vbr_demo"
```

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | Server port |
| `VERTEBRA_API_KEY` | `vbr_demo` | Bearer token for API authentication |
| `ANTHROPIC_API_KEY` | (none) | Set to enable LLM workflow generation |

## Note

This server is required by the Python, Rust, and Java client samples. Start it before running any client sample:

```bash
cd samples/javascript-express && npm install && npm start
```
