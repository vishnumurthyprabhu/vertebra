/**
 * WorkflowExecutor — durable execution engine for Vertebra workflows.
 *
 * Provides step-by-step execution with event-sourced checkpointing and
 * crash recovery via event replay. Each step is checkpointed after
 * completion so that a crashed execution can be resumed from the last
 * successful checkpoint.
 *
 * State machine:
 *   PENDING -> RUNNING -> COMPLETED | FAILED | PAUSED
 *   (on crash recovery: RUNNING -> RECOVERING -> RUNNING -> ...)
 */

import type { StorageAdapter } from '../storage/interface.js';
import type { Execution, ExecutionEvent } from '../storage/types.js';
import type { ApiRegistry } from '../registry/apis.js';
import type { TriggerRegistry } from '../registry/triggers.js';
import type { ApiContext } from '../registry/types.js';
import type {
  Step,
  ApiCallStep,
  ConditionStep,
  IntegrationCallStep,
  WaitStep,
  InputObject,
  TemplateValue,
} from '../wdl/types.js';
import { parseWDL } from '../wdl/parser.js';
import { WDLValidator } from '../wdl/validator.js';
import type { EngineOptions, ExecutionContext, StepResult } from './types.js';
import type { RateLimiter } from '../permissions/rate-limiter.js';
import type { IntegrationActionExecutor } from './integration-executor.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Regex to match `{{ expression }}` template placeholders. */
const TEMPLATE_RE = /\{\{\s*(.*?)\s*\}\}/g;

/**
 * Generate a simple unique ID.
 * Uses crypto.randomUUID when available, otherwise falls back to a
 * timestamp + random suffix.
 */
function generateId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// ---------------------------------------------------------------------------
// WorkflowExecutor
// ---------------------------------------------------------------------------

/**
 * Durable workflow execution engine.
 *
 * Executes a workflow's steps in topological (dependency) order, checkpointing
 * each step via the storage adapter's event-sourcing interface. On crash or
 * restart, {@link recover} replays the event log to rebuild state and resumes
 * from the first incomplete step.
 *
 * @example
 * ```ts
 * const executor = new WorkflowExecutor({ storage, apiRegistry });
 * const execution = await executor.execute('my-workflow', { issue_id: 42 });
 * console.log(execution.status); // 'completed' or 'failed'
 * ```
 */
export class WorkflowExecutor {
  #storage: StorageAdapter;
  #apiRegistry: ApiRegistry;
  #triggerRegistry: TriggerRegistry | undefined;
  #rateLimiter: RateLimiter | undefined;
  #integrationExecutor: IntegrationActionExecutor | undefined;
  #hooks: {
    onStepStart?: EngineOptions['onStepStart'];
    onStepComplete?: EngineOptions['onStepComplete'];
    onExecutionComplete?: EngineOptions['onExecutionComplete'];
  };

  constructor(options: EngineOptions) {
    this.#storage = options.storage;
    this.#apiRegistry = options.apiRegistry;
    this.#triggerRegistry = options.triggerRegistry;
    this.#rateLimiter = options.rateLimiter;
    this.#integrationExecutor = options.integrationExecutor;
    this.#hooks = {
      onStepStart: options.onStepStart,
      onStepComplete: options.onStepComplete,
      onExecutionComplete: options.onExecutionComplete,
    };
  }

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  /**
   * Execute a workflow from the beginning.
   *
   * 1. Loads the workflow definition from storage.
   * 2. Parses & validates the WDL.
   * 3. Enforces rate limits (if a rate limiter is configured).
   * 4. Creates a new execution record (status: `'running'`).
   * 5. Runs every step in topological order, checkpointing each.
   * 6. Records rate-limit usage on completion.
   * 7. Marks the execution as `'completed'` or `'failed'`.
   *
   * @param workflowId  - ID of the stored workflow to execute.
   * @param triggerData - Arbitrary data from the trigger that initiated this run.
   * @param options     - Optional execution parameters.
   * @param options.userId - The user initiating this execution (used for rate
   *                         limiting and permission checks).
   * @returns The final {@link Execution} record.
   */
  async execute(
    workflowId: string,
    triggerData: Record<string, unknown>,
    options?: { userId?: string },
  ): Promise<Execution> {
    const userId = options?.userId;

    // 1. Load workflow
    const workflow = await this.#storage.getWorkflow(workflowId);
    if (!workflow) {
      throw new Error(`Workflow not found: ${workflowId}`);
    }

    // 2. Parse & validate
    const definition = parseWDL(workflow.definition);
    const validator = new WDLValidator({ apiRegistry: this.#apiRegistry, triggerRegistry: this.#triggerRegistry });
    const validation = validator.validate(definition);
    if (!validation.valid) {
      const messages = validation.errors.map((e) => e.message).join('; ');
      throw new Error(`Workflow validation failed: ${messages}`);
    }

    // 3. Enforce rate limits before execution
    if (this.#rateLimiter && userId) {
      // enforce() throws RateLimitExceededError if any window is breached
      await this.#rateLimiter.enforce(userId, workflowId);
    }

    // 4. Create execution record
    const executionId = generateId();
    const now = new Date().toISOString();
    const execution: Execution = {
      id: executionId,
      workflowId,
      status: 'running',
      input: JSON.stringify(triggerData),
      output: null,
      error: null,
      startedAt: now,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.#storage.createExecution(execution);

    // 5. Record rate-limit usage (record *before* running so that concurrent
    //    requests from the same user are counted against the window).
    if (this.#rateLimiter && userId) {
      await this.#rateLimiter.record(userId, workflowId);
    }

    // 6. Build context
    const ctx: ExecutionContext = {
      executionId,
      workflowId,
      userId,
      trigger: { type: definition.trigger.type, data: triggerData },
      stepOutputs: new Map(),
    };

    // 7. Topological sort
    const orderedSteps = this.#topologicalSort(definition.steps);

    // 8. Execute steps
    return this.#runSteps(orderedSteps, ctx);
  }

  /**
   * Recover a previously crashed or interrupted execution.
   *
   * 1. Loads the execution record and its workflow.
   * 2. Replays the event log to rebuild step outputs.
   * 3. Marks the execution as `'running'` (recovering).
   * 4. Resumes from the first incomplete step.
   *
   * @param executionId - ID of the execution to recover.
   * @returns The final {@link Execution} record.
   */
  async recover(executionId: string): Promise<Execution> {
    // 1. Load execution
    const execution = await this.#storage.getExecution(executionId);
    if (!execution) {
      throw new Error(`Execution not found: ${executionId}`);
    }

    // 2. Load workflow
    const workflow = await this.#storage.getWorkflow(execution.workflowId);
    if (!workflow) {
      throw new Error(`Workflow not found: ${execution.workflowId}`);
    }

    const definition = parseWDL(workflow.definition);

    // 3. Replay events to rebuild state
    const events = await this.#storage.getEvents(executionId);
    const completedStepIds = new Set<string>();
    const stepOutputs = new Map<string, unknown>();

    for (const event of events) {
      if (event.type === 'step_completed') {
        const payload = JSON.parse(event.payload) as { stepId: string; output?: unknown };
        completedStepIds.add(payload.stepId);
        if (payload.output !== undefined) {
          stepOutputs.set(payload.stepId, payload.output);
        }
      }
    }

    // 4. Mark as running (recovering)
    await this.#storage.updateExecution(executionId, {
      status: 'running',
      updatedAt: new Date().toISOString(),
    });

    // 5. Build context with recovered outputs
    const triggerData = JSON.parse(execution.input) as Record<string, unknown>;
    const ctx: ExecutionContext = {
      executionId,
      workflowId: execution.workflowId,
      trigger: { type: definition.trigger.type, data: triggerData },
      stepOutputs,
    };

    // 6. Compute topological order and filter to remaining steps
    const allSteps = this.#topologicalSort(definition.steps);
    const remainingSteps = allSteps.filter((step) => !completedStepIds.has(step.id));

    // 7. Resume execution
    return this.#runSteps(remainingSteps, ctx);
  }

  // -----------------------------------------------------------------------
  // Private — step execution loop
  // -----------------------------------------------------------------------

  /**
   * Run a sequence of steps, checkpointing each one.
   *
   * On success the execution is marked `'completed'`; on failure it is
   * marked `'failed'` with the error message.
   */
  async #runSteps(steps: Step[], ctx: ExecutionContext): Promise<Execution> {
    try {
      for (const step of steps) {
        // a. Emit step_started event
        await this.#emitEvent(ctx.executionId, 'step_started', { stepId: step.id });

        // b. Call onStepStart hook
        if (this.#hooks.onStepStart) {
          await this.#hooks.onStepStart(ctx, step.id);
        }

        // c–g. Execute the step based on type
        const result = await this.#executeStep(step, ctx);

        // h. Store step output in context
        if (result.output !== undefined) {
          ctx.stepOutputs.set(step.id, result.output);
        }

        // i. Emit step_completed event with output
        await this.#emitEvent(ctx.executionId, 'step_completed', {
          stepId: result.stepId,
          status: result.status,
          output: result.output,
          error: result.error,
        });

        // j. Call onStepComplete hook
        if (this.#hooks.onStepComplete) {
          await this.#hooks.onStepComplete(ctx, result);
        }

        // If a step failed, abort the execution
        if (result.status === 'failed') {
          throw new Error(`Step "${step.id}" failed: ${result.error ?? 'unknown error'}`);
        }
      }

      // 7. Success — update execution to 'completed'
      const completedAt = new Date().toISOString();
      const output = Object.fromEntries(ctx.stepOutputs);
      await this.#storage.updateExecution(ctx.executionId, {
        status: 'completed',
        output: JSON.stringify(output),
        completedAt,
        updatedAt: completedAt,
      });

      // 9. Call onExecutionComplete hook
      if (this.#hooks.onExecutionComplete) {
        await this.#hooks.onExecutionComplete(ctx, 'completed');
      }

      // 10. Return updated execution
      const finalExecution = await this.#storage.getExecution(ctx.executionId);
      return finalExecution!;
    } catch (err) {
      // 8. Failure — update execution to 'failed'
      const failedAt = new Date().toISOString();
      const errorMessage = err instanceof Error ? err.message : String(err);
      await this.#storage.updateExecution(ctx.executionId, {
        status: 'failed',
        error: errorMessage,
        completedAt: failedAt,
        updatedAt: failedAt,
      });

      // Emit error event
      await this.#emitEvent(ctx.executionId, 'error', { error: errorMessage });

      // 9. Call onExecutionComplete hook
      if (this.#hooks.onExecutionComplete) {
        await this.#hooks.onExecutionComplete(ctx, 'failed');
      }

      // 10. Return updated execution
      const failedExecution = await this.#storage.getExecution(ctx.executionId);
      return failedExecution!;
    }
  }

  // -----------------------------------------------------------------------
  // Private — individual step execution
  // -----------------------------------------------------------------------

  /**
   * Execute a single step based on its type.
   *
   * Dispatches to the appropriate handler:
   * - `api_call` — resolves inputs, invokes the API handler via the registry
   * - `condition` — evaluates the condition expression, returns branch info
   * - `integration_call` — placeholder (not yet implemented)
   * - `wait` — waits for a fixed duration or throws for event-based waits
   */
  async #executeStep(step: Step, ctx: ExecutionContext): Promise<StepResult> {
    try {
      switch (step.type) {
        case 'api_call':
          return await this.#executeApiCall(step, ctx);
        case 'condition':
          return this.#executeCondition(step, ctx);
        case 'integration_call':
          return await this.#executeIntegrationCall(step, ctx);
        case 'wait':
          return await this.#executeWait(step);
        default: {
          // Exhaustive check — should never happen with valid WDL
          const _exhaustive: never = step;
          throw new Error(`Unknown step type: ${(_exhaustive as Step).type}`);
        }
      }
    } catch (err) {
      return {
        stepId: step.id,
        status: 'failed',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /**
   * Execute an `api_call` step.
   *
   * Resolves template expressions in the step's input, looks up the API
   * handler in the registry, builds an {@link ApiContext}, and invokes the
   * handler.
   */
  async #executeApiCall(step: ApiCallStep, ctx: ExecutionContext): Promise<StepResult> {
    const apiDef = this.#apiRegistry.get(step.api);
    if (!apiDef) {
      throw new Error(`Unknown API: ${step.api}`);
    }

    // Resolve template expressions in inputs
    const resolvedInput = step.input
      ? this.#resolveInputs(step.input, ctx)
      : {};

    // Build API context
    const apiCtx: ApiContext = {
      userId: ctx.userId ?? 'system',
      workflowId: ctx.workflowId,
      executionId: ctx.executionId,
      stepId: step.id,
    };

    // Invoke the handler
    const rawOutput = await apiDef.handler(resolvedInput, apiCtx);

    // Map output variables if an output mapping is defined
    let output: unknown = rawOutput;
    if (step.output && typeof rawOutput === 'object' && rawOutput !== null) {
      const mapped: Record<string, unknown> = {};
      const rawRecord = rawOutput as Record<string, unknown>;
      for (const [varName, path] of Object.entries(step.output)) {
        mapped[varName] = this.#resolvePath(rawRecord, path);
      }
      output = mapped;
    }

    return {
      stepId: step.id,
      status: 'completed',
      output,
    };
  }

  /**
   * Execute a `condition` step.
   *
   * Evaluates the condition expression by resolving template placeholders
   * and interpreting the result as a boolean. Returns the evaluation result
   * as the step output.
   */
  #executeCondition(step: ConditionStep, ctx: ExecutionContext): StepResult {
    const result = this.#evaluateCondition(step.condition, ctx);

    return {
      stepId: step.id,
      status: 'completed',
      output: {
        result,
        branch: result ? step.if_true ?? null : step.if_false ?? null,
      },
    };
  }

  /**
   * Execute an `integration_call` step.
   *
   * Delegates to the configured {@link IntegrationActionExecutor}. If no
   * executor is configured, returns a descriptive failure result.
   */
  async #executeIntegrationCall(step: IntegrationCallStep, ctx: ExecutionContext): Promise<StepResult> {
    if (!this.#integrationExecutor) {
      return {
        stepId: step.id,
        status: 'failed',
        error: `integration_call steps require an IntegrationActionExecutor. Configure "integrationExecutor" in EngineOptions (step "${step.id}", integration "${step.integration}", action "${step.action}")`,
      };
    }

    // Resolve template expressions in inputs
    const resolvedInput = step.input
      ? this.#resolveInputs(step.input, ctx)
      : {};

    return this.#integrationExecutor.execute(step, ctx, resolvedInput);
  }

  /**
   * Execute a `wait` step.
   *
   * For `duration_ms` waits, uses a `setTimeout`-based promise.
   * For `wait_for_event` waits, throws (not yet implemented).
   */
  async #executeWait(step: WaitStep): Promise<StepResult> {
    if (step.wait_for_event) {
      throw new Error(
        `wait_for_event is not yet implemented (step "${step.id}", event "${step.wait_for_event}")`,
      );
    }

    if (step.duration_ms !== undefined && step.duration_ms > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, step.duration_ms));
    }

    return {
      stepId: step.id,
      status: 'completed',
      output: { waited_ms: step.duration_ms ?? 0 },
    };
  }

  // -----------------------------------------------------------------------
  // Private — topological sort (Kahn's algorithm)
  // -----------------------------------------------------------------------

  /**
   * Compute a topological ordering of the workflow steps using Kahn's
   * algorithm based on `depends_on` edges.
   *
   * @param steps - The workflow's step definitions.
   * @returns Steps in valid execution order.
   * @throws If a cycle is detected (should not happen if WDL validation passed).
   */
  #topologicalSort(steps: Step[]): Step[] {
    const stepMap = new Map<string, Step>();
    const inDegree = new Map<string, number>();
    const adjacency = new Map<string, string[]>();

    // Initialise
    for (const step of steps) {
      stepMap.set(step.id, step);
      inDegree.set(step.id, 0);
      adjacency.set(step.id, []);
    }

    // Build edges from depends_on
    for (const step of steps) {
      if (!step.depends_on) continue;
      for (const dep of step.depends_on) {
        if (adjacency.has(dep)) {
          adjacency.get(dep)!.push(step.id);
          inDegree.set(step.id, (inDegree.get(step.id) ?? 0) + 1);
        }
      }
    }

    // Kahn's algorithm
    const queue: string[] = [];
    for (const [id, deg] of inDegree) {
      if (deg === 0) queue.push(id);
    }

    const sorted: Step[] = [];
    while (queue.length > 0) {
      const current = queue.shift()!;
      sorted.push(stepMap.get(current)!);

      for (const neighbour of adjacency.get(current) ?? []) {
        const newDeg = (inDegree.get(neighbour) ?? 1) - 1;
        inDegree.set(neighbour, newDeg);
        if (newDeg === 0) queue.push(neighbour);
      }
    }

    if (sorted.length !== steps.length) {
      const remaining = steps
        .filter((s) => !sorted.some((ss) => ss.id === s.id))
        .map((s) => s.id);
      throw new Error(`Cycle detected among steps: ${remaining.join(', ')}`);
    }

    return sorted;
  }

  // -----------------------------------------------------------------------
  // Private — template resolution
  // -----------------------------------------------------------------------

  /**
   * Resolve all `{{ }}` template expressions in an {@link InputObject}.
   *
   * Walks the input tree recursively, replacing template placeholders with
   * values from the execution context (trigger data and step outputs).
   *
   * @param input - The raw input object with potential template expressions.
   * @param ctx   - The current execution context.
   * @returns A new object with all templates resolved.
   */
  #resolveInputs(input: InputObject, ctx: ExecutionContext): Record<string, unknown> {
    const resolved: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input)) {
      resolved[key] = this.#resolveValue(value, ctx);
    }
    return resolved;
  }

  /**
   * Recursively resolve a single {@link TemplateValue}.
   */
  #resolveValue(value: TemplateValue, ctx: ExecutionContext): unknown {
    if (typeof value === 'string') {
      return this.#resolveTemplateString(value, ctx);
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.#resolveValue(item, ctx));
    }
    if (value !== null && typeof value === 'object') {
      const resolved: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        resolved[k] = this.#resolveValue(v, ctx);
      }
      return resolved;
    }
    // Primitives (number, boolean, null)
    return value;
  }

  /**
   * Resolve template expressions within a string.
   *
   * If the entire string is a single `{{ expr }}` placeholder and the
   * resolved value is not a string, the raw value is returned (preserving
   * type). Otherwise all placeholders are replaced with their string
   * representations.
   */
  #resolveTemplateString(str: string, ctx: ExecutionContext): unknown {
    // Check if the entire string is a single template expression
    const singleMatch = /^\{\{\s*(.*?)\s*\}\}$/.exec(str);
    if (singleMatch) {
      return this.#resolveExpression(singleMatch[1]!, ctx);
    }

    // Multiple or embedded templates — resolve to string
    return str.replace(TEMPLATE_RE, (_match, expr: string) => {
      const resolved = this.#resolveExpression(expr.trim(), ctx);
      return String(resolved ?? '');
    });
  }

  /**
   * Resolve a single template expression (e.g. `trigger.data.issue_id`
   * or `step-1.result.name`).
   *
   * Supported roots:
   * - `trigger` — resolves against `ctx.trigger`
   * - `<stepId>` — resolves against `ctx.stepOutputs.get(stepId)`
   */
  #resolveExpression(expr: string, ctx: ExecutionContext): unknown {
    const parts = expr.split('.');
    if (parts.length === 0 || parts[0] === '') return undefined;

    const root = parts[0]!;

    if (root === 'trigger') {
      // Navigate from ctx.trigger
      let current: unknown = ctx.trigger;
      for (let i = 1; i < parts.length; i++) {
        if (current === null || current === undefined) return undefined;
        current = (current as Record<string, unknown>)[parts[i]!];
      }
      return current;
    }

    // Step output reference
    const stepOutput = ctx.stepOutputs.get(root);
    if (stepOutput === undefined) return undefined;

    let current: unknown = stepOutput;
    for (let i = 1; i < parts.length; i++) {
      if (current === null || current === undefined) return undefined;
      current = (current as Record<string, unknown>)[parts[i]!];
    }
    return current;
  }

  // -----------------------------------------------------------------------
  // Private — condition evaluation
  // -----------------------------------------------------------------------

  /**
   * Evaluate a condition expression string as a boolean.
   *
   * Template expressions within the condition string are resolved first.
   * The resulting value is then interpreted as truthy/falsy:
   * - `"true"` (string) -> `true`
   * - `"false"`, `""`, `"0"` (string) -> `false`
   * - Booleans are used directly
   * - Numbers: `0` -> `false`, anything else -> `true`
   * - `null` / `undefined` -> `false`
   */
  #evaluateCondition(condition: string, ctx: ExecutionContext): boolean {
    const resolved = this.#resolveTemplateString(condition, ctx);

    if (typeof resolved === 'boolean') return resolved;
    if (typeof resolved === 'number') return resolved !== 0;
    if (resolved === null || resolved === undefined) return false;

    const str = String(resolved).trim().toLowerCase();
    if (str === 'true') return true;
    if (str === 'false' || str === '' || str === '0') return false;

    // Any other non-empty string is truthy
    return str.length > 0;
  }

  // -----------------------------------------------------------------------
  // Private — path resolution (for output mapping)
  // -----------------------------------------------------------------------

  /**
   * Resolve a dot-separated path against an object (e.g. `"result.name"`).
   */
  #resolvePath(obj: Record<string, unknown>, path: string): unknown {
    const parts = path.split('.');
    let current: unknown = obj;
    for (const part of parts) {
      if (current === null || current === undefined) return undefined;
      current = (current as Record<string, unknown>)[part];
    }
    return current;
  }

  // -----------------------------------------------------------------------
  // Private — event emission
  // -----------------------------------------------------------------------

  /**
   * Append a checkpointing event to the storage event log.
   */
  async #emitEvent(
    executionId: string,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const event: ExecutionEvent = {
      id: generateId(),
      executionId,
      type,
      payload: JSON.stringify(payload),
      timestamp: new Date().toISOString(),
    };
    await this.#storage.appendEvent(event);
  }
}
