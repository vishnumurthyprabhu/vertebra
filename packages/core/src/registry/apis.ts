import type { ApiDefinition, JsonSchema, RiskLevel } from './types.js';

// ---------------------------------------------------------------------------
// Minimal JSON Schema validation (placeholder — swap with Ajv later)
// ---------------------------------------------------------------------------

function validateAgainstSchema(schema: JsonSchema, data: unknown): string[] {
  const errors: string[] = [];

  // Only validate when the schema specifies a top-level type
  const expectedType = schema['type'] as string | undefined;
  if (!expectedType) return errors;

  if (expectedType === 'object') {
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      errors.push(`Expected an object, got ${Array.isArray(data) ? 'array' : typeof data}`);
      return errors;
    }

    const required = (schema['required'] ?? []) as string[];
    const record = data as Record<string, unknown>;
    for (const key of required) {
      if (!(key in record)) {
        errors.push(`Missing required property: ${key}`);
      }
    }

    const properties = (schema['properties'] ?? {}) as Record<string, JsonSchema>;
    for (const [key, propSchema] of Object.entries(properties)) {
      if (key in record) {
        const nested = validateAgainstSchema(propSchema, record[key]);
        errors.push(...nested.map((e) => `${key}: ${e}`));
      }
    }
  } else if (expectedType === 'array') {
    if (!Array.isArray(data)) {
      errors.push(`Expected an array, got ${typeof data}`);
    }
  } else {
    // Primitive type check (string, number, boolean, integer)
    const actual = typeof data;
    if (expectedType === 'integer') {
      if (typeof data !== 'number' || !Number.isInteger(data)) {
        errors.push(`Expected integer, got ${actual}`);
      }
    } else if (actual !== expectedType) {
      errors.push(`Expected ${expectedType}, got ${actual}`);
    }
  }

  return errors;
}

// ---------------------------------------------------------------------------
// ApiRegistry
// ---------------------------------------------------------------------------

export class ApiRegistry {
  readonly #apis: ReadonlyMap<string, Readonly<ApiDefinition>>;

  constructor(apis: Record<string, ApiDefinition>) {
    this.#apis = new Map(Object.entries(apis));
  }

  /** Return the API definition for `name`, or `undefined` if not found. */
  get(name: string): Readonly<ApiDefinition> | undefined {
    return this.#apis.get(name);
  }

  /** Check whether an API with the given name exists. */
  has(name: string): boolean {
    return this.#apis.has(name);
  }

  /** Return all registered API names. */
  list(): string[] {
    return [...this.#apis.keys()];
  }

  /** Return the permission and risk level for an API. */
  getPermissions(name: string): { permission: string; riskLevel: RiskLevel } | undefined {
    const api = this.#apis.get(name);
    if (!api) return undefined;
    return { permission: api.permission, riskLevel: api.riskLevel ?? 'normal' };
  }

  /**
   * Validate `input` against the API's input JSON Schema.
   * Returns an empty array when validation passes.
   * Throws if the API name is not found.
   */
  validate(name: string, input: unknown): string[] {
    const api = this.#apis.get(name);
    if (!api) throw new Error(`Unknown API: ${name}`);
    return validateAgainstSchema(api.input, input);
  }
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/** Register a set of API definitions and return an immutable ApiRegistry. */
export function defineAPIs(apis: Record<string, ApiDefinition>): ApiRegistry {
  return new ApiRegistry(apis);
}
