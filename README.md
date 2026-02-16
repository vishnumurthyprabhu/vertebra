# Vertebra

Embeddable durable workflow engine for AI-native SaaS. End users describe workflows in plain English through a chat interface, an LLM translates them into validated DAGs, and a durable execution engine runs them with crash recovery, permission enforcement, and integration support.

**Key Differentiator:** Unlike Temporal, Inngest, or Restate — which are developer tools for building backend workflows — Vertebra is an *end-user-facing* workflow platform that SaaS developers embed so their *customers* can create automations without code.

## Why Vertebra?

SaaS applications struggle to become AI-native. Common attempts fall short:

- **Bolted-on chat interfaces** — cosmetic AI that doesn't deeply integrate with app functionality
- **Manually designed workflow builders** — rigid, developer-maintained, doesn't scale to custom needs
- **Zapier/Make integrations** — external, fragmented, users leave the app

Vertebra solves this with an embeddable SDK that provides:

1. **Workflow Definition Language (WDL)** — JSON-based DSL for expressing workflows as DAGs
2. **API & Trigger Registries** — Declare your app's APIs and events in a template format
3. **Two-Phase LLM Pipeline** — Natural language → human description → validated WDL
4. **Durable Execution Engine** — SQLite-backed engine with crash recovery via event sourcing
5. **Permission System** — Android-style granular permissions for API access
6. **Integrations SDK** — OAuth connectors for third-party services (Slack, Email, Webhook)
7. **React UI Components** — Embeddable chat, dashboard, and permission prompts

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                    SaaS Application                  │
│                                                      │
│  ┌──────────────┐  ┌─────────────────────────────┐  │
│  │  Chat UI      │  │  Vertebra SDK (@vertebra/core)│ │
│  │  Component    │──│                              ││ │
│  │  (React)      │  │  ┌────────────┐ ┌─────────┐ ││ │
│  └──────────────┘  │  │ LLM Layer  │ │ API     │ ││ │
│                     │  │ (translate)│ │ Registry│ ││ │
│                     │  └─────┬──────┘ └────┬────┘ ││ │
│                     │        │              │      ││ │
│                     │  ┌─────▼──────────────▼────┐ ││ │
│                     │  │   Workflow Validator     │ ││ │
│                     │  │   (DAG check, perms)     │ ││ │
│                     │  └─────────┬───────────────┘ ││ │
│                     │            │                  ││ │
│                     │  ┌─────────▼───────────────┐ ││ │
│                     │  │  Durable Execution Engine│ ││ │
│                     │  │  ┌───────┐ ┌──────────┐ │ ││ │
│                     │  │  │Trigger│ │ Step     │ │ ││ │
│                     │  │  │Router │ │ Executor │ │ ││ │
│                     │  │  └───────┘ └──────────┘ │ ││ │
│                     │  │  ┌────────────────────┐ │ ││ │
│                     │  │  │  Storage (SQLite)   │ │ ││ │
│                     │  │  └────────────────────┘ │ ││ │
│                     │  └─────────────────────────┘ ││ │
│                     └──────────────────────────────┘│ │
└─────────────────────────────────────────────────────┘
         │                         │
         ▼                         ▼
┌──────────────────┐    ┌──────────────────┐
│ Vertebra Cloud    │    │  SaaS App APIs   │
│ (Integrations Hub)│    │  (registered)    │
└──────────────────┘    └──────────────────┘
```

**Two-phase LLM pipeline:**
1. Natural language to structured workflow description (human-reviewable)
2. Description to validated WDL JSON (with multi-turn refinement)

**Durable execution engine:**
- Event-sourced checkpointing per step
- Crash recovery via event replay — resumes from last checkpoint
- Conditional branching, parallel steps, wait steps
- Retry with exponential backoff, dead letter queue
- Integration calls with automatic OAuth token refresh

## Packages

| Package | Description |
|---------|-------------|
| `packages/core` | Engine, WDL schema/parser/validator, LLM pipeline, router, permissions, storage, protocol spec |
| `packages/integrations` | Built-in integrations (Slack, Email, Webhook) |
| `packages/react` | React components and hooks (Chat, WorkflowReview, PermissionGrant, Dashboard) |
| `packages/conformance` | Language-agnostic SDK conformance test suite |
| `packages/python` | Python SDK (async, aiohttp) |
| `packages/rust` | Rust SDK (async, reqwest/tokio) |
| `packages/java` | Java SDK (HttpClient, Spring Boot auto-configuration) |
| `packages/go` | Go SDK (net/http, zero dependencies) |
| `samples/` | Tutorial apps: Express server + Python, Rust, Java, Go clients |

## Setup

**Prerequisites:**
- Node.js >= 18
- npm

```bash
npm install
npm test           # 603 tests across 19 files
npm run typecheck  # TypeScript type checking
```

## Integration Guides

### JavaScript / TypeScript (Express)

```typescript
import {
  WorkflowExecutor,
  SQLiteStorageAdapter,
  defineAPIs,
  defineTriggers,
  LLMPipeline,
  VertebraRouter,
  createExpressAdapter,
} from '@vertebra/core';

// 1. Define your app's APIs
const apis = defineAPIs({
  sendEmail: {
    description: 'Send an email to a user',
    riskLevel: 'normal',
    handler: async (input, ctx) => {
      return { sent: true };
    },
    input: {
      type: 'object',
      properties: {
        to: { type: 'string' },
        subject: { type: 'string' },
        body: { type: 'string' },
      },
      required: ['to', 'subject', 'body'],
    },
  },
});

// 2. Define triggers (events your app emits)
const triggers = defineTriggers({
  'user.signup': {
    description: 'Fires when a new user signs up',
    schema: {
      type: 'object',
      properties: {
        email: { type: 'string' },
        name: { type: 'string' },
      },
    },
  },
});

// 3. Set up storage and execution engine
const storage = new SQLiteStorageAdapter(':memory:');
await storage.initialize();

const executor = new WorkflowExecutor({
  storage,
  apiRegistry: apis,
});

// 4. Mount the REST API
const router = new VertebraRouter({ storage, executor });
app.use('/api', createExpressAdapter(router));

// 5. Emit triggers from your app
app.post('/signup', async (req, res) => {
  // Your signup logic...
  await executor.handleTrigger('user.signup', {
    email: req.body.email,
    name: req.body.name,
  });
  res.json({ ok: true });
});
```

### Python

```bash
pip install vertebra
```

```python
from vertebra import VertebraClient

async with VertebraClient("http://localhost:3000", api_key="vbr_...") as client:
    # Generate a workflow from natural language
    result = await client.generate_workflow("Send welcome email on signup")

    # Refine iteratively
    refined = await client.refine_workflow(
        result.workflow_id,
        "Also notify the team on Slack"
    )

    # Accept and activate
    await client.accept_workflow(result.workflow_id)

    # Grant permissions
    await client.grant_permission(result.workflow_id, {
        "permission": "notification:send",
        "scope": {}
    })

    # List and manage workflows
    workflows = await client.list_workflows()

    # Execute a workflow manually
    execution = await client.execute_workflow("wf-123", trigger_data={"userId": "u1"})

    # Check execution status
    status = await client.get_execution(execution.id)
```

**Decorators for API/trigger registration:**

```python
from vertebra import define_api, define_trigger

@define_api(
    name="sendEmail",
    description="Send an email to a user",
    risk_level="low",
)
async def send_email(to: str, subject: str, body: str):
    ...

@define_trigger(
    name="user.signup",
    description="New user registration",
)
async def on_signup(email: str, name: str):
    ...
```

### Rust

Add to `Cargo.toml`:

```toml
[dependencies]
vertebra-rs = { path = "packages/rust" }
tokio = { version = "1", features = ["full"] }
```

```rust
use vertebra_rs::VertebraClient;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let client = VertebraClient::new(
        "http://localhost:3000",
        Some("vbr_my_api_key".into()),
    );

    // Health check
    let health = client.health_check().await?;
    println!("Status: {}", health.status);

    // Generate a workflow from natural language
    let result = client.generate_workflow(
        "Send welcome email on signup",
        None,
    ).await?;

    // List workflows
    let workflows = client.list_workflows(None).await?;
    for wf in &workflows.workflows {
        println!("{}: {}", wf.id, wf.name);
    }

    // Execute a workflow
    let execution = client.execute_workflow(
        "wf-123",
        Some(serde_json::json!({"userId": "u1"})),
    ).await?;

    Ok(())
}
```

**Macros for API/trigger registration:**

```rust
use vertebra_rs::{define_api, define_trigger};

define_api!("sendEmail", "Send an email", "low");
define_trigger!("user.signup", "New user registration");
```

### Go

```bash
go get github.com/vertebra-dev/vertebra-go
```

```go
package main

import (
	"encoding/json"
	"errors"
	"fmt"

	vertebra "github.com/vertebra-dev/vertebra-go"
)

func main() {
	client := vertebra.NewClient("http://localhost:3000/api", "vbr_my_api_key")

	// Health check
	health, _ := client.HealthCheck()
	fmt.Println(health.Status)

	// Create and execute a workflow
	wf, _ := client.CreateWorkflow(&vertebra.CreateWorkflowRequest{
		Name:       "My Workflow",
		Definition: json.RawMessage(`{"version":"1","id":"my-wf","name":"My Workflow","trigger":{"type":"manual"},"steps":[]}`),
		UserID:     "user-1",
	})

	exec, _ := client.ExecuteWorkflow(wf.ID, &vertebra.ExecuteWorkflowRequest{})
	fmt.Println(exec.Status)

	// Error handling
	_, err := client.GetWorkflow("nonexistent")
	var apiErr *vertebra.APIError
	if errors.As(err, &apiErr) {
		fmt.Printf("[%d] %s: %s\n", apiErr.StatusCode, apiErr.Code, apiErr.Message)
	}
}
```

### Java

Add to `pom.xml`:

```xml
<dependency>
    <groupId>io.vertebra</groupId>
    <artifactId>vertebra-java</artifactId>
    <version>0.1.0</version>
</dependency>
```

```java
import io.vertebra.client.VertebraClient;

var client = new VertebraClient("http://localhost:3000", "vbr_my_api_key");

// Health check
var health = client.healthCheck();

// Generate a workflow
var request = new GenerateWorkflowRequest("Send welcome email on signup");
var result = client.generateWorkflow(request);

// List workflows
var workflows = client.listWorkflows(null, null);
workflows.getWorkflows().forEach(wf ->
    System.out.printf("%s: %s%n", wf.getId(), wf.getName())
);

// Execute a workflow
var execRequest = new ExecuteWorkflowRequest(Map.of("userId", "u1"));
var execution = client.executeWorkflow("wf-123", execRequest);
```

**Spring Boot auto-configuration:**

Add to `application.properties`:

```properties
vertebra.base-url=http://localhost:3000
vertebra.api-key=vbr_my_api_key
```

Then inject `VertebraClient` directly:

```java
@RestController
public class WorkflowController {
    private final VertebraClient vertebra;

    public WorkflowController(VertebraClient vertebra) {
        this.vertebra = vertebra;
    }

    @PostMapping("/create-workflow")
    public GenerateWorkflowResponse create(@RequestBody String description) {
        return vertebra.generateWorkflow(
            new GenerateWorkflowRequest(description)
        );
    }
}
```

**Annotations for API/trigger registration:**

```java
@DefineApi(name = "sendEmail", description = "Send an email", riskLevel = "low")
public class SendEmailApi { }

@DefineTrigger(name = "user.signup", description = "New user registration")
public class UserSignupTrigger { }
```

## Developer Wiki

### WDL (Workflow Definition Language)

Workflows are JSON DAGs validated against a JSON Schema. The DAG structure guarantees termination — no infinite loops by construction.

**Step types:**

| Type | Description |
|------|-------------|
| `api_call` | Call a registered API with template-resolved inputs |
| `integration_call` | Call an external integration (Slack, Email, etc.) |
| `condition` | Branch based on a template expression |
| `wait` | Pause execution for a duration or until a signal |

**Full example — Order Fulfillment Workflow:**

```json
{
  "version": "1",
  "id": "order-fulfillment",
  "name": "Order Fulfillment Notification",
  "description": "Verify inventory, process payment, and notify the customer",
  "trigger": {
    "type": "event",
    "event": "order.checked_out"
  },
  "permissions": ["inventory:read", "payment:execute", "notification:send"],
  "steps": [
    {
      "id": "check_inventory",
      "type": "api_call",
      "api": "inventory.check",
      "input": {
        "items": "{{ trigger.order.items }}"
      }
    },
    {
      "id": "decide_fulfillment",
      "type": "condition",
      "depends_on": ["check_inventory"],
      "condition": "{{ steps.check_inventory.all_available }}",
      "if_true": "process_payment",
      "if_false": "notify_backorder"
    },
    {
      "id": "process_payment",
      "type": "api_call",
      "api": "payment.charge",
      "depends_on": ["decide_fulfillment"],
      "input": {
        "amount": "{{ trigger.order.total }}",
        "method": "{{ trigger.order.payment_method }}"
      },
      "retry": {
        "max_attempts": 3,
        "backoff": "exponential",
        "initial_delay_ms": 1000
      }
    },
    {
      "id": "notify_customer",
      "type": "api_call",
      "api": "notification.send",
      "depends_on": ["process_payment"],
      "input": {
        "to": "{{ trigger.order.customer_email }}",
        "template": "order_confirmed"
      }
    },
    {
      "id": "notify_team_slack",
      "type": "integration_call",
      "integration": "slack",
      "action": "send_message",
      "depends_on": ["process_payment"],
      "input": {
        "channel": "#orders",
        "text": "Order {{ trigger.order.id }} processed"
      }
    },
    {
      "id": "notify_backorder",
      "type": "api_call",
      "api": "notification.send",
      "depends_on": ["decide_fulfillment"],
      "input": {
        "to": "{{ trigger.order.customer_email }}",
        "template": "backorder_notice"
      }
    }
  ]
}
```

Template expressions (`{{ }}`) resolve against trigger data and previous step outputs at runtime.

### LLM Translation Pipeline

**Phase 1 — Natural Language to Description:**

```
User: "When someone checks out an order over $50, check if everything
is in stock. If yes, charge their card and send them a confirmation
email plus notify our team on Slack."

LLM Output:
  Workflow: Order Fulfillment & Notification
  Trigger: Order Checked Out event (orders over $50)
  Steps:
    1. Check inventory for all items
    2. If all available → process payment → send confirmation + notify Slack
    3. If unavailable → send backorder notice
  Permissions: inventory:read, payment:execute, notification:send
```

**Phase 2 — Description to WDL JSON (with validation):**

The LLM generates WDL JSON using the API registry as context. The system then validates:
1. JSON Schema compliance
2. DAG cycle detection (topological sort)
3. All referenced APIs exist in registry
4. All referenced integrations are available
5. All permissions are declared
6. Expression templates reference valid outputs

If ANY validation fails, it returns a structured error — no approximation.

### API Registry

Declare your app's APIs so Vertebra can use them in workflows:

```typescript
const apis = defineAPIs({
  'payment.charge': {
    description: 'Process a payment charge',
    riskLevel: 'critical',  // shown prominently in permission prompt
    handler: async (input, ctx) => {
      return await ctx.app.payments.charge(input.amount, input.method);
    },
    input: {
      type: 'object',
      properties: {
        amount: { type: 'number' },
        method: { type: 'string' },
      },
      required: ['amount', 'method'],
    },
  },
});
```

Risk levels: `normal`, `sensitive`, `critical`. Critical APIs require explicit user confirmation before granting permission.

### Trigger Registry

Declare events your app emits that can start workflows:

```typescript
const triggers = defineTriggers({
  'order.checked_out': {
    description: 'Fires when a customer completes checkout',
    schema: {
      type: 'object',
      properties: {
        order: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            total: { type: 'number' },
            items: { type: 'array' },
            customer_email: { type: 'string' },
          },
        },
      },
    },
  },
});
```

### Permission System

Android-style permissions — users explicitly grant access before a workflow can use sensitive APIs.

**Flow:**
1. Workflow declares required permissions
2. User sees a permission prompt listing all required access
3. Critical permissions require explicit confirmation
4. Grants are stored per-user per-workflow and can be revoked
5. At execution time, engine checks grants before each API call

### Durable Execution Engine

**Execution state machine:**

```
PENDING → RUNNING → COMPLETED
                  → FAILED (retries exhausted)
                  → PAUSED (waiting for signal)
           ↓
        RECOVERING (replaying from checkpoint)
```

**Design decisions:**
- **SQLite default** — Zero infrastructure, WAL mode for concurrent reads, pluggable interface for PostgreSQL/MySQL
- **Event sourcing** — Append-only execution log, deterministic replay on recovery
- **DAG-only** — Guarantees termination, simpler for LLM generation, cycles not allowed

### Storage Interface

Implement `StorageAdapter` to use a different backend:

```typescript
interface StorageAdapter {
  saveWorkflow(workflow: Workflow): Promise<void>;
  getWorkflow(id: string): Promise<Workflow | null>;
  listWorkflows(userId: string): Promise<Workflow[]>;
  createExecution(execution: Execution): Promise<void>;
  updateExecution(id: string, update: Partial<Execution>): Promise<void>;
  getExecution(id: string): Promise<Execution | null>;
  appendEvent(event: ExecutionEvent): Promise<void>;
  getEvents(executionId: string): Promise<ExecutionEvent[]>;
  grantPermission(grant: PermissionGrant): Promise<void>;
  checkPermission(userId: string, workflowId: string, permission: string): Promise<boolean>;
  revokePermission(userId: string, workflowId: string, permission: string): Promise<void>;
}
```

### Integrations

Define third-party connectors with OAuth support:

```typescript
import { defineIntegration } from '@vertebra/integrations';

export const slackIntegration = defineIntegration({
  name: 'slack',
  displayName: 'Slack',
  auth: {
    type: 'oauth2',
    authorizationUrl: 'https://slack.com/oauth/v2/authorize',
    tokenUrl: 'https://slack.com/api/oauth.v2.access',
    scopes: ['chat:write', 'channels:read'],
  },
  actions: {
    send_message: {
      description: 'Send a message to a Slack channel',
      input: {
        channel: { type: 'string', description: 'Channel name or ID' },
        text: { type: 'string', description: 'Message text' },
      },
      execute: async (input, auth) => {
        // Call Slack API with auth.accessToken
      },
    },
  },
});
```

Built-in integrations: Slack, Email (SMTP), Webhook.

## React Components

```tsx
import {
  VertebraChat,
  WorkflowDashboard,
  WorkflowReview,
  PermissionGrant,
} from '@vertebra/react';

// Embeddable chat for workflow creation
<VertebraChat endpoint="/api" onWorkflowAccepted={(wdl) => save(wdl)} />

// Workflow description review (accept/reject/refine)
<WorkflowReview
  workflow={workflow}
  onAccept={(wdl) => activate(wdl)}
  onRefine={(feedback) => refine(feedback)}
/>

// Android-style permission prompt
<PermissionGrant
  permissions={requested}
  onDecision={(decisions) => apply(decisions)}
/>

// Workflow management dashboard
<WorkflowDashboard endpoint="/api" />
```

## HTTP API

22 endpoints across three routers. Auth: `Authorization: Bearer vbr_<key>`

**VertebraRouter** (workflow CRUD + execution):
- `POST /workflows` | `GET /workflows` | `GET /workflows/:id` | `PATCH /workflows/:id` | `DELETE /workflows/:id`
- `POST /workflows/:id/execute` | `GET /executions` | `GET /executions/:id`

**WorkflowAPIRouter** (LLM-powered generation + permissions):
- `POST /workflows/generate` | `POST /workflows/generate/refine` | `POST /workflows/generate/accept`
- `GET /workflows/:id/permissions` | `POST /workflows/:id/permissions/grant` | `POST /workflows/:id/permissions/revoke`
- `GET /workflows/:id/executions`

**IntegrationHubRouter** (OAuth + integration management):
- `GET /health` | `GET /integrations` | `GET /integrations/:name`
- `POST /integrations/:name/oauth/initiate` | `GET /integrations/:name/oauth/callback`
- `POST /integrations/:name/oauth/refresh` | `DELETE /integrations/:name/disconnect`

Generate an OpenAPI 3.0.3 spec programmatically:

```typescript
import { ProtocolSpecification } from '@vertebra/core';
const spec = new ProtocolSpecification();
const openapi = spec.generateOpenAPISpec();
```

## SDK Conformance

The conformance suite validates any SDK implementation against the protocol:

```typescript
import { ConformanceTestRunner } from '@vertebra/conformance';

const runner = new ConformanceTestRunner(myAdapter);
const summary = await runner.runAll();
// summary.passed, summary.failed, summary.total
```

Implement the `SDKAdapter` interface for your language, then run the suite. Test categories: workflow-crud, execution, generation, permissions, integrations, error-handling.

## Security

- **Permission model**: Per-workflow grants with configurable scopes and expiry
- **Risk classification**: APIs classified as low/medium/high/critical — critical requires explicit confirmation
- **Rate limiting**: Sliding window rate limiter on all hub endpoints
- **Template sanitization**: Expression templates are sandboxed — whitelist-only variable access, no `eval()`
- **Encrypted token storage**: OAuth tokens stored with AES-256-GCM encryption
- **Audit logging**: All permission changes and workflow executions are logged

## Sample Apps

Five tutorial samples demonstrating Vertebra integration across languages. The JavaScript Express server is a prerequisite for all client samples.

### 1. JavaScript Express Server (required)

Embeds the Vertebra engine and exposes all 15 API endpoints.

```bash
cd samples/javascript-express
npm install
npm start
# Server starts on http://localhost:3000
```

### 2. Python Client

Async tutorial using the Python SDK (aiohttp). Covers the full workflow lifecycle.

```bash
cd samples/python-client
pip install -r requirements.txt
python main.py
```

### 3. Rust Client

Async tutorial using the Rust SDK (reqwest/tokio).

```bash
cd samples/rust-client
cargo run
```

### 4. Java Spring Boot Client

Spring Boot app with auto-configured `VertebraClient` and REST endpoints.

```bash
cd samples/java-spring-boot
mvn spring-boot:run
```

> **Note:** The Java SDK must be installed to the local Maven repository first:
> `cd packages/java && mvn install -DskipTests`

### 5. Go Client

Tutorial using the Go SDK (net/http, zero dependencies).

```bash
cd samples/go-client
VERTEBRA_API_KEY=vbr_demo go run .
```

Each sample walks through: health check, workflow CRUD, permission management, workflow execution, error handling, and cleanup.

## Testing

```bash
npm test           # 603 tests across 19 files
npm run typecheck  # TypeScript type checking
npm run lint       # ESLint
```

Python SDK:
```bash
cd packages/python && python -m pytest tests/ -v  # 43 tests
```

## License

MIT
