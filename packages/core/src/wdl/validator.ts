/**
 * WDL Validator — validates a WorkflowDefinition against the WDL v1 schema,
 * checks DAG integrity, API/integration existence, permission completeness,
 * condition target validity, depends_on references, and template expressions.
 *
 * Hard-fails on any validation error (returns `valid: false` with all errors).
 */

import type { ApiRegistry } from '../registry/apis.js';
import type { TriggerRegistry } from '../registry/triggers.js';
import type {
  WorkflowDefinition,
  Step,
  ApiCallStep,
  ConditionStep,
  IntegrationCallStep,
  TemplateValue,
} from './types.js';
import wdlSchema from './schema.json' with { type: 'json' };

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** A single validation error with a machine-readable code and optional JSON-path. */
export interface ValidationError {
  /** Machine-readable error code (e.g. "DUPLICATE_STEP_ID", "CYCLE_DETECTED"). */
  code: string;
  /** Human-readable error message. */
  message: string;
  /** JSON-path-style location of the error (e.g. "steps[2].api"). */
  path?: string;
}

/** The result of validating a WDL workflow definition. */
export interface ValidationResult {
  /** `true` when the definition passes all validation checks. */
  valid: boolean;
  /** List of errors found during validation. Empty when `valid` is `true`. */
  errors: ValidationError[];
}

// ---------------------------------------------------------------------------
// Validator options
// ---------------------------------------------------------------------------

/** Options accepted by the {@link WDLValidator} constructor. */
export interface WDLValidatorOptions {
  /** Optional API registry used for API existence and permission checks. */
  apiRegistry?: ApiRegistry;
  /** Optional trigger registry (reserved for future trigger validation). */
  triggerRegistry?: TriggerRegistry;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const STEP_ID_RE = /^[a-z][a-z0-9_-]*$/;
const WORKFLOW_ID_RE = /^[a-z][a-z0-9_-]*$/;
const TEMPLATE_EXPR_RE = /\{\{\s*(.*?)\s*\}\}/g;
const VALID_TRIGGER_TYPES = new Set(['event', 'schedule', 'webhook', 'manual']);
const VALID_STEP_TYPES = new Set(['api_call', 'condition', 'integration_call', 'wait']);

/** Type-guard: is this step an api_call? */
function isApiCallStep(step: Step): step is ApiCallStep {
  return step.type === 'api_call';
}

/** Type-guard: is this step a condition? */
function isConditionStep(step: Step): step is ConditionStep {
  return step.type === 'condition';
}

/** Type-guard: is this step an integration_call? */
function isIntegrationCallStep(step: Step): step is IntegrationCallStep {
  return step.type === 'integration_call';
}

/**
 * Extract all `{{ expr }}` template expressions from a {@link TemplateValue} tree.
 * Returns an array of `{ expression, path }` pairs where `path` is the
 * dot-delimited location within the input object.
 */
function extractTemplateExpressions(
  value: TemplateValue,
  basePath: string,
): Array<{ expression: string; path: string }> {
  const results: Array<{ expression: string; path: string }> = [];

  if (typeof value === 'string') {
    let match: RegExpExecArray | null;
    TEMPLATE_EXPR_RE.lastIndex = 0;
    while ((match = TEMPLATE_EXPR_RE.exec(value)) !== null) {
      results.push({ expression: match[1]!, path: basePath });
    }
  } else if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      results.push(...extractTemplateExpressions(value[i]!, `${basePath}[${i}]`));
    }
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      results.push(...extractTemplateExpressions(child, `${basePath}.${key}`));
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// WDLValidator
// ---------------------------------------------------------------------------

/**
 * Validates a raw or parsed WDL workflow definition.
 *
 * Runs the following checks in order:
 * 1. Structural / schema validation
 * 2. Step ID uniqueness
 * 3. DAG cycle detection (Kahn's algorithm)
 * 4. API existence (when an {@link ApiRegistry} is provided)
 * 5. Integration existence
 * 6. Permission completeness
 * 7. Condition step target validation
 * 8. depends_on reference validation
 * 9. Template expression validation
 *
 * @example
 * ```ts
 * const validator = new WDLValidator({ apiRegistry });
 * const result = validator.validate(workflowDef);
 * if (!result.valid) {
 *   console.error(result.errors);
 * }
 * ```
 */
export class WDLValidator {
  #apiRegistry: ApiRegistry | undefined;
  #triggerRegistry: TriggerRegistry | undefined;

  constructor(options: WDLValidatorOptions = {}) {
    this.#apiRegistry = options.apiRegistry;
    this.#triggerRegistry = options.triggerRegistry;
  }

  /**
   * Validate a workflow definition (raw unknown value).
   *
   * Returns a {@link ValidationResult} indicating whether the definition is
   * valid and, if not, a list of {@link ValidationError}s describing every
   * problem found.
   */
  validate(definition: unknown): ValidationResult {
    const errors: ValidationError[] = [];

    // --- 1. Schema / structural validation --------------------------------
    const structuralErrors = this.#validateSchema(definition);
    errors.push(...structuralErrors);

    // If we can't even confirm the top-level shape, bail early — the
    // remaining checks assume a well-structured object.
    if (structuralErrors.some((e) => e.code === 'SCHEMA_INVALID')) {
      return { valid: false, errors };
    }

    const def = definition as WorkflowDefinition;

    // --- 2. Step ID uniqueness --------------------------------------------
    const stepIdMap = this.#validateStepIdUniqueness(def);
    errors.push(...stepIdMap.errors);

    // --- 3. DAG cycle detection -------------------------------------------
    errors.push(...this.#detectCycles(def, stepIdMap.ids));

    // --- 4. API existence -------------------------------------------------
    errors.push(...this.#validateApiExistence(def));

    // --- 5. Integration existence -----------------------------------------
    errors.push(...this.#validateIntegrationExistence(def));

    // --- 6. Permission completeness ---------------------------------------
    errors.push(...this.#validatePermissions(def));

    // --- 7. Condition step targets ----------------------------------------
    errors.push(...this.#validateConditionTargets(def, stepIdMap.ids));

    // --- 8. depends_on references -----------------------------------------
    errors.push(...this.#validateDependsOn(def, stepIdMap.ids));

    // --- 9. Template expression validation --------------------------------
    errors.push(...this.#validateTemplateExpressions(def, stepIdMap.ids));

    return { valid: errors.length === 0, errors };
  }

  // -----------------------------------------------------------------------
  // 1. Schema / structural validation
  // -----------------------------------------------------------------------

  #validateSchema(definition: unknown): ValidationError[] {
    const errors: ValidationError[] = [];

    if (definition === null || typeof definition !== 'object' || Array.isArray(definition)) {
      errors.push({
        code: 'SCHEMA_INVALID',
        message: `Workflow definition must be a non-null object, got ${definition === null ? 'null' : Array.isArray(definition) ? 'array' : typeof definition}`,
      });
      return errors;
    }

    const obj = definition as Record<string, unknown>;

    // Required top-level fields (from schema.json)
    const requiredFields = (wdlSchema as Record<string, unknown>)['required'] as string[];
    for (const field of requiredFields) {
      if (!(field in obj)) {
        errors.push({
          code: 'SCHEMA_INVALID',
          message: `Missing required field: "${field}"`,
          path: field,
        });
      }
    }

    // If essential required fields are missing, return early
    if (errors.length > 0) {
      return errors;
    }

    // version must be "1"
    if (obj['version'] !== '1') {
      errors.push({
        code: 'SCHEMA_INVALID',
        message: `"version" must be "1", got ${JSON.stringify(obj['version'])}`,
        path: 'version',
      });
    }

    // id must match pattern
    if (typeof obj['id'] !== 'string') {
      errors.push({
        code: 'SCHEMA_INVALID',
        message: `"id" must be a string`,
        path: 'id',
      });
    } else if (!WORKFLOW_ID_RE.test(obj['id'])) {
      errors.push({
        code: 'SCHEMA_INVALID',
        message: `"id" must match pattern ${WORKFLOW_ID_RE.toString()}, got "${obj['id']}"`,
        path: 'id',
      });
    }

    // name must be a non-empty string
    if (typeof obj['name'] !== 'string' || obj['name'].length === 0) {
      errors.push({
        code: 'SCHEMA_INVALID',
        message: `"name" must be a non-empty string`,
        path: 'name',
      });
    }

    // trigger must be an object with a valid type
    if (typeof obj['trigger'] !== 'object' || obj['trigger'] === null || Array.isArray(obj['trigger'])) {
      errors.push({
        code: 'SCHEMA_INVALID',
        message: `"trigger" must be a non-null object`,
        path: 'trigger',
      });
    } else {
      const trigger = obj['trigger'] as Record<string, unknown>;
      if (typeof trigger['type'] !== 'string' || !VALID_TRIGGER_TYPES.has(trigger['type'])) {
        errors.push({
          code: 'SCHEMA_INVALID',
          message: `"trigger.type" must be one of: ${[...VALID_TRIGGER_TYPES].join(', ')}`,
          path: 'trigger.type',
        });
      }
    }

    // steps must be a non-empty array
    if (!Array.isArray(obj['steps'])) {
      errors.push({
        code: 'SCHEMA_INVALID',
        message: `"steps" must be an array`,
        path: 'steps',
      });
    } else if ((obj['steps'] as unknown[]).length === 0) {
      errors.push({
        code: 'SCHEMA_INVALID',
        message: `"steps" must contain at least one step`,
        path: 'steps',
      });
    } else {
      // Validate each step has id, type
      for (let i = 0; i < (obj['steps'] as unknown[]).length; i++) {
        const step = (obj['steps'] as unknown[])[i];
        const stepPath = `steps[${i}]`;

        if (typeof step !== 'object' || step === null || Array.isArray(step)) {
          errors.push({
            code: 'SCHEMA_INVALID',
            message: `Step at index ${i} must be a non-null object`,
            path: stepPath,
          });
          continue;
        }

        const s = step as Record<string, unknown>;

        if (typeof s['id'] !== 'string') {
          errors.push({
            code: 'SCHEMA_INVALID',
            message: `Step at index ${i} is missing required field "id"`,
            path: `${stepPath}.id`,
          });
        } else if (!STEP_ID_RE.test(s['id'])) {
          errors.push({
            code: 'SCHEMA_INVALID',
            message: `Step id "${s['id']}" must match pattern ${STEP_ID_RE.toString()}`,
            path: `${stepPath}.id`,
          });
        }

        if (typeof s['type'] !== 'string' || !VALID_STEP_TYPES.has(s['type'])) {
          errors.push({
            code: 'SCHEMA_INVALID',
            message: `Step at index ${i} has invalid type "${String(s['type'])}", expected one of: ${[...VALID_STEP_TYPES].join(', ')}`,
            path: `${stepPath}.type`,
          });
        }

        // Type-specific required fields
        if (s['type'] === 'api_call' && typeof s['api'] !== 'string') {
          errors.push({
            code: 'SCHEMA_INVALID',
            message: `api_call step "${String(s['id'])}" is missing required field "api"`,
            path: `${stepPath}.api`,
          });
        }

        if (s['type'] === 'condition' && typeof s['condition'] !== 'string') {
          errors.push({
            code: 'SCHEMA_INVALID',
            message: `condition step "${String(s['id'])}" is missing required field "condition"`,
            path: `${stepPath}.condition`,
          });
        }

        if (s['type'] === 'integration_call') {
          if (typeof s['integration'] !== 'string') {
            errors.push({
              code: 'SCHEMA_INVALID',
              message: `integration_call step "${String(s['id'])}" is missing required field "integration"`,
              path: `${stepPath}.integration`,
            });
          }
          if (typeof s['action'] !== 'string') {
            errors.push({
              code: 'SCHEMA_INVALID',
              message: `integration_call step "${String(s['id'])}" is missing required field "action"`,
              path: `${stepPath}.action`,
            });
          }
        }
      }
    }

    // permissions — if present, must be an array of strings
    if ('permissions' in obj && obj['permissions'] !== undefined) {
      if (!Array.isArray(obj['permissions'])) {
        errors.push({
          code: 'SCHEMA_INVALID',
          message: `"permissions" must be an array`,
          path: 'permissions',
        });
      }
    }

    // integrations — if present, must be an array of strings
    if ('integrations' in obj && obj['integrations'] !== undefined) {
      if (!Array.isArray(obj['integrations'])) {
        errors.push({
          code: 'SCHEMA_INVALID',
          message: `"integrations" must be an array`,
          path: 'integrations',
        });
      }
    }

    return errors;
  }

  // -----------------------------------------------------------------------
  // 2. Step ID uniqueness
  // -----------------------------------------------------------------------

  #validateStepIdUniqueness(def: WorkflowDefinition): {
    errors: ValidationError[];
    ids: Set<string>;
  } {
    const errors: ValidationError[] = [];
    const seen = new Map<string, number>();
    const ids = new Set<string>();

    for (let i = 0; i < def.steps.length; i++) {
      const step = def.steps[i]!;
      const id = step.id;
      ids.add(id);

      if (seen.has(id)) {
        errors.push({
          code: 'DUPLICATE_STEP_ID',
          message: `Step ID "${id}" is duplicated (first seen at steps[${seen.get(id)}], also at steps[${i}])`,
          path: `steps[${i}].id`,
        });
      } else {
        seen.set(id, i);
      }
    }

    return { errors, ids };
  }

  // -----------------------------------------------------------------------
  // 3. DAG cycle detection — Kahn's algorithm (topological sort)
  // -----------------------------------------------------------------------

  #detectCycles(def: WorkflowDefinition, stepIds: Set<string>): ValidationError[] {
    const errors: ValidationError[] = [];

    // Build adjacency list and in-degree map
    const inDegree = new Map<string, number>();
    const adjacency = new Map<string, string[]>();

    for (const id of stepIds) {
      inDegree.set(id, 0);
      adjacency.set(id, []);
    }

    for (const step of def.steps) {
      if (step.depends_on) {
        for (const dep of step.depends_on) {
          // Only consider edges between known step IDs (invalid refs caught later)
          if (!stepIds.has(dep)) continue;
          adjacency.get(dep)!.push(step.id);
          inDegree.set(step.id, (inDegree.get(step.id) ?? 0) + 1);
        }
      }

      // Condition step targets also form edges
      if (isConditionStep(step)) {
        if (step.if_true && stepIds.has(step.if_true)) {
          adjacency.get(step.id)!.push(step.if_true);
          inDegree.set(step.if_true, (inDegree.get(step.if_true) ?? 0) + 1);
        }
        if (step.if_false && stepIds.has(step.if_false)) {
          adjacency.get(step.id)!.push(step.if_false);
          inDegree.set(step.if_false, (inDegree.get(step.if_false) ?? 0) + 1);
        }
      }
    }

    // Kahn's algorithm
    const queue: string[] = [];
    for (const [id, deg] of inDegree) {
      if (deg === 0) queue.push(id);
    }

    let visited = 0;
    while (queue.length > 0) {
      const current = queue.shift()!;
      visited++;
      for (const neighbour of adjacency.get(current) ?? []) {
        const newDeg = (inDegree.get(neighbour) ?? 1) - 1;
        inDegree.set(neighbour, newDeg);
        if (newDeg === 0) queue.push(neighbour);
      }
    }

    if (visited < stepIds.size) {
      // Identify the steps that are part of the cycle(s)
      const cycleSteps = [...inDegree.entries()]
        .filter(([, deg]) => deg > 0)
        .map(([id]) => id);

      errors.push({
        code: 'CYCLE_DETECTED',
        message: `Cycle detected among steps: ${cycleSteps.join(', ')}`,
        path: 'steps',
      });
    }

    return errors;
  }

  // -----------------------------------------------------------------------
  // 4. API existence check
  // -----------------------------------------------------------------------

  #validateApiExistence(def: WorkflowDefinition): ValidationError[] {
    if (!this.#apiRegistry) return [];

    const errors: ValidationError[] = [];
    for (let i = 0; i < def.steps.length; i++) {
      const step = def.steps[i]!;
      if (isApiCallStep(step)) {
        if (!this.#apiRegistry.has(step.api)) {
          errors.push({
            code: 'UNKNOWN_API',
            message: `Step "${step.id}" references unknown API "${step.api}"`,
            path: `steps[${i}].api`,
          });
        }
      }
    }
    return errors;
  }

  // -----------------------------------------------------------------------
  // 5. Integration existence check
  // -----------------------------------------------------------------------

  #validateIntegrationExistence(def: WorkflowDefinition): ValidationError[] {
    const errors: ValidationError[] = [];
    const declared = new Set(def.integrations ?? []);

    for (let i = 0; i < def.steps.length; i++) {
      const step = def.steps[i]!;
      if (isIntegrationCallStep(step)) {
        if (!declared.has(step.integration)) {
          errors.push({
            code: 'UNKNOWN_INTEGRATION',
            message: `Step "${step.id}" references integration "${step.integration}" which is not declared in the workflow's "integrations" array`,
            path: `steps[${i}].integration`,
          });
        }
      }
    }
    return errors;
  }

  // -----------------------------------------------------------------------
  // 6. Permission completeness
  // -----------------------------------------------------------------------

  #validatePermissions(def: WorkflowDefinition): ValidationError[] {
    if (!this.#apiRegistry) return [];

    const errors: ValidationError[] = [];
    const declared = new Set(def.permissions ?? []);

    for (let i = 0; i < def.steps.length; i++) {
      const step = def.steps[i]!;
      if (isApiCallStep(step)) {
        const permInfo = this.#apiRegistry.getPermissions(step.api);
        if (permInfo && !declared.has(permInfo.permission)) {
          errors.push({
            code: 'MISSING_PERMISSION',
            message: `Step "${step.id}" calls API "${step.api}" which requires permission "${permInfo.permission}", but it is not listed in the workflow's "permissions" array`,
            path: `steps[${i}].api`,
          });
        }
      }
    }
    return errors;
  }

  // -----------------------------------------------------------------------
  // 7. Condition step target validation
  // -----------------------------------------------------------------------

  #validateConditionTargets(def: WorkflowDefinition, stepIds: Set<string>): ValidationError[] {
    const errors: ValidationError[] = [];

    for (let i = 0; i < def.steps.length; i++) {
      const step = def.steps[i]!;
      if (!isConditionStep(step)) continue;

      if (step.if_true !== undefined && !stepIds.has(step.if_true)) {
        errors.push({
          code: 'INVALID_CONDITION_TARGET',
          message: `Condition step "${step.id}" references unknown step "${step.if_true}" in if_true`,
          path: `steps[${i}].if_true`,
        });
      }

      if (step.if_false !== undefined && !stepIds.has(step.if_false)) {
        errors.push({
          code: 'INVALID_CONDITION_TARGET',
          message: `Condition step "${step.id}" references unknown step "${step.if_false}" in if_false`,
          path: `steps[${i}].if_false`,
        });
      }
    }

    return errors;
  }

  // -----------------------------------------------------------------------
  // 8. depends_on validation
  // -----------------------------------------------------------------------

  #validateDependsOn(def: WorkflowDefinition, stepIds: Set<string>): ValidationError[] {
    const errors: ValidationError[] = [];

    for (let i = 0; i < def.steps.length; i++) {
      const step = def.steps[i]!;
      if (!step.depends_on) continue;

      for (let j = 0; j < step.depends_on.length; j++) {
        const dep = step.depends_on[j]!;
        if (!stepIds.has(dep)) {
          errors.push({
            code: 'INVALID_DEPENDS_ON',
            message: `Step "${step.id}" depends on unknown step "${dep}"`,
            path: `steps[${i}].depends_on[${j}]`,
          });
        }
      }
    }

    return errors;
  }

  // -----------------------------------------------------------------------
  // 9. Template expression validation
  // -----------------------------------------------------------------------

  #validateTemplateExpressions(def: WorkflowDefinition, stepIds: Set<string>): ValidationError[] {
    const errors: ValidationError[] = [];

    // Build a map of step ID -> set of output variable names
    const stepOutputs = new Map<string, Set<string>>();
    for (const step of def.steps) {
      const outputs = new Set<string>();
      if ((isApiCallStep(step) || isIntegrationCallStep(step)) && step.output) {
        for (const key of Object.keys(step.output)) {
          outputs.add(key);
        }
      }
      stepOutputs.set(step.id, outputs);
    }

    // Build ordered step list so we can determine what is "before" a given step
    const stepOrder = new Map<string, number>();
    for (let i = 0; i < def.steps.length; i++) {
      stepOrder.set(def.steps[i]!.id, i);
    }

    for (let i = 0; i < def.steps.length; i++) {
      const step = def.steps[i]!;

      // Collect all template-bearing values from the step
      const templateSources: Array<{ value: TemplateValue; basePath: string }> = [];

      if ((isApiCallStep(step) || isIntegrationCallStep(step)) && step.input) {
        for (const [key, val] of Object.entries(step.input)) {
          templateSources.push({ value: val, basePath: `steps[${i}].input.${key}` });
        }
      }

      if (isConditionStep(step)) {
        templateSources.push({
          value: step.condition,
          basePath: `steps[${i}].condition`,
        });
      }

      for (const { value, basePath } of templateSources) {
        const expressions = extractTemplateExpressions(value, basePath);

        for (const { expression, path } of expressions) {
          const trimmed = expression.trim();

          // Recognised expression forms:
          //   trigger.data.<field>  — always valid (trigger data is runtime)
          //   trigger.<field>       — always valid
          //   <step_id>.<output_var>[.<rest>]
          const parts = trimmed.split('.');

          if (parts.length === 0 || parts[0] === '') {
            errors.push({
              code: 'INVALID_TEMPLATE_EXPR',
              message: `Empty template expression in "${path}"`,
              path,
            });
            continue;
          }

          // trigger.* references are valid at runtime — skip
          if (parts[0] === 'trigger') {
            continue;
          }

          // env.* references are valid at runtime — skip
          if (parts[0] === 'env') {
            continue;
          }

          // Otherwise, first segment must be a known step ID
          const refStepId = parts[0]!;

          if (!stepIds.has(refStepId)) {
            errors.push({
              code: 'INVALID_TEMPLATE_EXPR',
              message: `Template expression "{{ ${trimmed} }}" in "${path}" references unknown step "${refStepId}"`,
              path,
            });
            continue;
          }

          // The referenced step must appear before the current step in order
          const refIdx = stepOrder.get(refStepId);
          if (refIdx !== undefined && refIdx >= i) {
            errors.push({
              code: 'INVALID_TEMPLATE_EXPR',
              message: `Template expression "{{ ${trimmed} }}" in "${path}" references step "${refStepId}" which is not defined before step "${step.id}"`,
              path,
            });
            continue;
          }

          // If a second segment is present and the referenced step has outputs,
          // verify the variable name is in that step's outputs
          if (parts.length >= 2) {
            const outputVar = parts[1]!;
            const outputs = stepOutputs.get(refStepId);
            // Only validate if the referenced step actually declares outputs
            if (outputs && outputs.size > 0 && !outputs.has(outputVar)) {
              errors.push({
                code: 'INVALID_TEMPLATE_EXPR',
                message: `Template expression "{{ ${trimmed} }}" references output "${outputVar}" which is not declared in step "${refStepId}"'s outputs (available: ${[...outputs].join(', ')})`,
                path,
              });
            }
          }
        }
      }
    }

    return errors;
  }
}
