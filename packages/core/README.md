# @vertebra/core

Core engine for the Vertebra embeddable workflow platform. Provides the WDL schema, parser/validator, durable execution engine, API/trigger registries, permission system, LLM pipeline, REST router, and SQLite storage.

## Key Exports

```typescript
import {
  // Registries
  defineAPIs,
  defineTriggers,

  // Storage
  SQLiteStorageAdapter,

  // Execution engine
  WorkflowExecutor,

  // Router (REST API)
  VertebraRouter,
  WorkflowAPIRouter,
  createExpressMiddleware,

  // Permissions
  PermissionManager,

  // LLM pipeline
  LLMPipeline,
  ValidationPipeline,

  // WDL
  WDLValidator,

  // Protocol spec
  ProtocolSpecification,
} from '@vertebra/core';
```

## Quick Start

```typescript
// 1. Define APIs and triggers
const apis = defineAPIs({ ... });
const triggers = defineTriggers({ ... });

// 2. Set up storage
const storage = new SQLiteStorageAdapter(':memory:');
await storage.initialize();

// 3. Create executor
const executor = new WorkflowExecutor({ storage, apiRegistry: apis });

// 4. Mount REST API (15 endpoints)
const router = new WorkflowAPIRouter({ storage, executor, permissionManager, basePath: '/api' });
```

## Architecture

- **WDL Schema** (`src/wdl/`) — JSON Schema v1, parser, validator (DAG, permissions, API existence)
- **Execution Engine** (`src/engine/`) — Durable executor with event sourcing and crash recovery
- **Router** (`src/router/`) — Framework-agnostic REST API (VertebraRouter + WorkflowAPIRouter)
- **Registries** (`src/registry/`) — API and trigger definition registries
- **Permissions** (`src/permissions/`) — Android-style per-workflow permission grants
- **LLM Pipeline** (`src/llm/`) — Two-phase NL-to-WDL with validation
- **Storage** (`src/storage/`) — Pluggable interface with SQLite default
- **Templates** (`src/template/`) — Expression engine for `{{ }}` resolution
