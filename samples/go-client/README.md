# Go Client Sample

Tutorial app demonstrating the Vertebra Go SDK.

## Prerequisites

- Go 1.21+
- The JavaScript Express server running

## Setup

```bash
# 1. Start the Express server
cd samples/javascript-express
npm install && npm run build && npm start

# 2. Run the Go client (in another terminal)
cd samples/go-client
go run .
```

## What It Does

1. **Health Check** — Verify server connectivity
2. **Create Workflow** — Create a task notification workflow with WDL
3. **Workflow Lifecycle** — Activate workflow, list all workflows
4. **Permissions** — Grant, list, and revoke execute permissions
5. **Execute Workflow** — Trigger execution, inspect events
6. **Error Handling** — Handle 404s with `*vertebra.APIError`
7. **Cleanup** — Delete the test workflow

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `VERTEBRA_URL` | `http://localhost:3000/api` | Server base URL |
| `VERTEBRA_API_KEY` | _(none)_ | Optional Bearer token |
