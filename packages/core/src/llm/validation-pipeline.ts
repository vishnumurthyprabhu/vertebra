/**
 * Validation Pipeline — chains LLM output through a series of validation
 * stages, returning structured errors at the first failing stage.
 *
 * Stages (in order):
 * 1. `json_parse` — JSON.parse the raw LLM output
 * 2. `schema_validate` — JSON Schema / structural validation
 * 3. `dag_check` — DAG cycle detection
 * 4. `api_check` — API existence check
 * 5. `integration_check` — integration availability check
 * 6. `permission_check` — permission completeness check
 * 7. `template_check` — template expression validation
 *
 * The pipeline delegates the heavy lifting to {@link WDLValidator} from the
 * `wdl/` package and categorises its errors by stage.
 */

import type { ApiRegistry } from '../registry/apis.js';
import type { TriggerRegistry } from '../registry/triggers.js';
import type { WorkflowDefinition } from '../wdl/types.js';
import { WDLValidator } from '../wdl/validator.js';
import type { ValidationError } from '../wdl/validator.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * The validation stages, in pipeline order.
 *
 * - `json_parse` — raw string to parsed JSON
 * - `schema_validate` — structural / JSON Schema checks
 * - `dag_check` — DAG acyclicity
 * - `api_check` — API existence
 * - `integration_check` — integration availability
 * - `permission_check` — permission completeness
 * - `template_check` — template expression validity
 */
export type ValidationStage =
  | 'json_parse'
  | 'schema_validate'
  | 'dag_check'
  | 'api_check'
  | 'integration_check'
  | 'permission_check'
  | 'template_check';

/** A single pipeline error entry. */
export interface PipelineError {
  /** Human-readable error message. */
  message: string;
  /** JSON-path-style location of the error (e.g. "steps[2].api"). */
  path?: string;
}

/**
 * Error thrown by {@link ValidationPipeline.validateAndThrow} when validation
 * fails at any stage.
 */
export class ValidationPipelineError extends Error {
  /** The pipeline stage at which validation failed. */
  readonly stage: ValidationStage;
  /** Structured error details for the failing stage. */
  readonly errors: PipelineError[];

  constructor(stage: ValidationStage, errors: PipelineError[]) {
    const summary = errors.map((e) => e.message).join('; ');
    super(`Validation failed at stage "${stage}": ${summary}`);
    this.name = 'ValidationPipelineError';
    this.stage = stage;
    this.errors = errors;
  }
}

/** Options accepted by the {@link ValidationPipeline} constructor. */
export interface ValidationPipelineOptions {
  /** Optional API registry used for API existence and permission checks. */
  apiRegistry?: ApiRegistry;
  /** Optional trigger registry (reserved for future trigger validation). */
  triggerRegistry?: TriggerRegistry;
  /** List of integrations currently available / connected for the user. */
  availableIntegrations?: string[];
  /**
   * When `true` (default), fail if the workflow requires permissions not
   * covered by the available APIs.
   */
  strictPermissions?: boolean;
}

// ---------------------------------------------------------------------------
// Success / failure result types
// ---------------------------------------------------------------------------

/** Returned when validation passes all stages. */
export interface ValidationSuccess {
  valid: true;
  definition: WorkflowDefinition;
}

/** Returned when validation fails at a stage. */
export interface ValidationFailure {
  valid: false;
  stage: ValidationStage;
  errors: PipelineError[];
}

/** Discriminated union returned by {@link ValidationPipeline.validate}. */
export type ValidationPipelineResult = ValidationSuccess | ValidationFailure;

// ---------------------------------------------------------------------------
// Error code -> stage mapping
// ---------------------------------------------------------------------------

/**
 * Maps {@link ValidationError.code} values produced by {@link WDLValidator}
 * to the corresponding pipeline stage.
 */
const CODE_TO_STAGE: Record<string, ValidationStage> = {
  // Schema / structural
  SCHEMA_INVALID: 'schema_validate',
  DUPLICATE_STEP_ID: 'schema_validate',

  // DAG
  CYCLE_DETECTED: 'dag_check',

  // API existence
  UNKNOWN_API: 'api_check',

  // Integration existence
  UNKNOWN_INTEGRATION: 'integration_check',

  // Permission completeness
  MISSING_PERMISSION: 'permission_check',

  // Condition targets and depends_on are structural concerns
  INVALID_CONDITION_TARGET: 'dag_check',
  INVALID_DEPENDS_ON: 'dag_check',

  // Template expressions
  INVALID_TEMPLATE_EXPR: 'template_check',
};

/** Pipeline stage ordering (lower index = earlier stage). */
const STAGE_ORDER: readonly ValidationStage[] = [
  'json_parse',
  'schema_validate',
  'dag_check',
  'api_check',
  'integration_check',
  'permission_check',
  'template_check',
];

// ---------------------------------------------------------------------------
// ValidationPipeline
// ---------------------------------------------------------------------------

/**
 * Chains LLM-generated JSON output through a multi-stage validation pipeline.
 *
 * Each stage is evaluated in order and the pipeline hard-fails at the first
 * stage that produces errors.
 *
 * @example
 * ```ts
 * import { ValidationPipeline } from '@vertebra/core';
 *
 * const pipeline = new ValidationPipeline({ apiRegistry, availableIntegrations: ['slack'] });
 * const result = pipeline.validate(llmOutputString);
 *
 * if (!result.valid) {
 *   console.error(`Failed at ${result.stage}:`, result.errors);
 * } else {
 *   console.log('Valid workflow:', result.definition);
 * }
 * ```
 */
export class ValidationPipeline {
  readonly #validator: WDLValidator;
  readonly #availableIntegrations: Set<string> | undefined;
  readonly #strictPermissions: boolean;

  constructor(options: ValidationPipelineOptions = {}) {
    this.#validator = new WDLValidator({
      apiRegistry: options.apiRegistry,
      triggerRegistry: options.triggerRegistry,
    });
    this.#availableIntegrations = options.availableIntegrations
      ? new Set(options.availableIntegrations)
      : undefined;
    this.#strictPermissions = options.strictPermissions ?? true;
  }

  /**
   * Run the full validation pipeline on raw LLM output.
   *
   * Returns a discriminated union: either `{ valid: true, definition }` or
   * `{ valid: false, stage, errors }` indicating the first failing stage.
   *
   * @param llmOutput - The raw string produced by the LLM (expected to be JSON).
   */
  validate(llmOutput: string): ValidationPipelineResult {
    // --- Stage 1: json_parse -----------------------------------------------
    let parsed: unknown;
    try {
      parsed = JSON.parse(llmOutput);
    } catch (err) {
      return {
        valid: false,
        stage: 'json_parse',
        errors: [
          {
            message: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
      };
    }

    // Ensure we have a non-null object (anything else would fail schema
    // validation, but we surface it as a json_parse error for clarity).
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        valid: false,
        stage: 'json_parse',
        errors: [
          {
            message: `Expected a JSON object, got ${parsed === null ? 'null' : Array.isArray(parsed) ? 'array' : typeof parsed}`,
          },
        ],
      };
    }

    // --- Stages 2-7: delegate to WDLValidator and categorise ---------------
    const result = this.#validator.validate(parsed);

    if (!result.valid) {
      const firstFailure = this.#categoriseErrors(result.errors);
      if (firstFailure) {
        return firstFailure;
      }
    }

    // --- Additional check: available integrations --------------------------
    // WDLValidator checks that integration_call steps reference integrations
    // declared in the workflow's `integrations` array. Here we additionally
    // verify that those declared integrations are actually available.
    const def = parsed as WorkflowDefinition;
    const integrationErrors = this.#checkAvailableIntegrations(def);
    if (integrationErrors.length > 0) {
      return {
        valid: false,
        stage: 'integration_check',
        errors: integrationErrors,
      };
    }

    return { valid: true, definition: def };
  }

  /**
   * Run the full validation pipeline and throw a {@link ValidationPipelineError}
   * if validation fails at any stage.
   *
   * @param llmOutput - The raw string produced by the LLM (expected to be JSON).
   * @returns The validated {@link WorkflowDefinition}.
   * @throws {ValidationPipelineError} When validation fails.
   */
  validateAndThrow(llmOutput: string): WorkflowDefinition {
    const result = this.validate(llmOutput);
    if (!result.valid) {
      throw new ValidationPipelineError(result.stage, result.errors);
    }
    return result.definition;
  }

  // -----------------------------------------------------------------------
  // Internal helpers
  // -----------------------------------------------------------------------

  /**
   * Categorise {@link ValidationError}s from {@link WDLValidator} into
   * pipeline stages and return the first failing stage (by pipeline order).
   */
  #categoriseErrors(errors: ValidationError[]): ValidationFailure | null {
    // Group errors by stage
    const grouped = new Map<ValidationStage, PipelineError[]>();

    for (const err of errors) {
      const stage = CODE_TO_STAGE[err.code] ?? 'schema_validate';

      // When strictPermissions is disabled, skip permission errors
      if (stage === 'permission_check' && !this.#strictPermissions) {
        continue;
      }

      let bucket = grouped.get(stage);
      if (!bucket) {
        bucket = [];
        grouped.set(stage, bucket);
      }
      bucket.push({ message: err.message, path: err.path });
    }

    // Return the earliest stage that has errors
    for (const stage of STAGE_ORDER) {
      const stageErrors = grouped.get(stage);
      if (stageErrors && stageErrors.length > 0) {
        return { valid: false, stage, errors: stageErrors };
      }
    }

    return null;
  }

  /**
   * Check that every integration declared by the workflow is in the set of
   * available integrations (if configured).
   */
  #checkAvailableIntegrations(def: WorkflowDefinition): PipelineError[] {
    if (!this.#availableIntegrations) return [];

    const errors: PipelineError[] = [];
    const declared = def.integrations ?? [];

    for (let i = 0; i < declared.length; i++) {
      const name = declared[i]!;
      if (!this.#availableIntegrations.has(name)) {
        errors.push({
          message: `Integration "${name}" is not available. Available integrations: ${[...this.#availableIntegrations].join(', ')}`,
          path: `integrations[${i}]`,
        });
      }
    }

    return errors;
  }
}
