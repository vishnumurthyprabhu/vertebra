# @vertebra/conformance

Language-agnostic SDK conformance test suite for the Vertebra protocol.

## Usage

```typescript
import { ConformanceTestRunner } from '@vertebra/conformance';

const runner = new ConformanceTestRunner(myAdapter);
const summary = await runner.runAll();
console.log(`${summary.passed}/${summary.total} tests passed`);
```

## Test Categories

- `workflow-crud` — Create, read, update, list, delete workflows
- `execution` — Execute workflows, get execution details, list executions
- `generation` — LLM workflow generation, refinement, acceptance
- `permissions` — Grant, list, revoke permissions
- `integrations` — Integration listing and OAuth flows
- `error-handling` — Structured error responses and connection errors

## Writing an Adapter

Implement the `SDKAdapter` interface for your language, then run the conformance suite against it.
