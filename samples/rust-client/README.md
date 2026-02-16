# Vertebra Rust Client Sample -- Task Manager

A hands-on tutorial that walks through every major feature of the
[vertebra-rs](../../packages/rust/) SDK by building a task notification
workflow from scratch.

## What You'll Learn

1. **Connect & Health Check** -- configure the client and verify the server is reachable.
2. **Create a Workflow** -- define a WDL workflow for task notifications.
3. **Workflow Lifecycle** -- update status (draft -> active) and list workflows.
4. **Grant Permissions** -- grant, list, and revoke per-user workflow permissions.
5. **Execute a Workflow** -- trigger an execution, inspect its status and events.
6. **Error Handling** -- match on `VertebraError::Api` for structured error responses.
7. **Cleanup** -- delete the workflow when finished.

> For LLM generation demo, see the Python client sample.

## Prerequisites

- **Rust 1.65+** (edition 2021) with Cargo
- The JavaScript Express server running (see `samples/javascript-express/`)

## Setup

1. Start the JavaScript Express server:

   ```bash
   cd samples/javascript-express
   npm install
   npm start
   ```

2. (Optional) Copy and edit the environment file:

   ```bash
   cp .env.example .env
   ```

3. Run the sample:

   ```bash
   cargo run
   ```

## Expected Output

```
Vertebra Rust Client Sample -- Task Manager
============================================
Server : http://localhost:3000/api
API Key: (none)

=== Step 1: Connect & Health Check ===

Status   : ok
Timestamp: 2025-01-15T10:30:00.000Z

=== Step 2: Create Workflow ===

Created workflow:
  ID         : wf-abc123
  Name       : Task Notification Workflow
  Status     : Draft
  Created At : 2025-01-15T10:30:01.000Z

=== Step 3: Workflow Lifecycle ===

Updated status: Active
User 'user-1' has 1 workflow(s) (total: 1)
  - Task Notification Workflow (wf-abc123): Active

=== Step 4: Grant Permissions ===

Granted permission: { ... }
Permissions for 'alice' on workflow wf-abc123: 1 permission(s)
  - { ... }
Revoked: true (user: alice)

=== Step 5: Execute Workflow ===

Execution started:
  ID     : exec-xyz789
  Status : pending
Execution detail:
  Status : completed
  Events : 2 event(s)
    - [workflow.started] 2025-01-15T10:30:02.000Z
    - [workflow.completed] 2025-01-15T10:30:03.000Z
Workflow wf-abc123 has 1 execution(s) (total: 1)

=== Step 6: Error Handling ===

Caught expected API error:
  Status : 404
  Code   : NOT_FOUND
  Message: Workflow not found

=== Step 7: Cleanup ===

Deleted workflow wf-abc123: true

All steps completed successfully!
```

> **Note:** Make sure the JavaScript Express server is running before executing
> this sample. The exact IDs and timestamps will differ on your machine.
