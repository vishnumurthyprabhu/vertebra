/**
 * Template expression engine for Vertebra workflows.
 *
 * Resolves `{{ variable.path }}` expressions in step inputs using
 * sandboxed dot-path navigation. Supports trigger data, step outputs,
 * and environment variables. NO eval() or dynamic code execution.
 *
 * @module
 */

/**
 * Context supplied to the template engine for expression resolution.
 * Provides access to trigger data, previous step outputs, and
 * optional environment variables.
 */
export interface TemplateContext {
  /** The trigger that initiated the workflow run. */
  trigger: { type: string; data: Record<string, unknown> };
  /** Outputs from previously executed steps, keyed by step ID. */
  steps: Record<string, { output: unknown }>;
  /** Optional environment variables available to templates. */
  env?: Record<string, string>;
}

/**
 * Regex pattern matching Handlebars-style `{{ expression }}` tokens.
 * Captures the inner expression with surrounding whitespace trimmed.
 */
const TEMPLATE_REGEX = /\{\{\s*(.*?)\s*\}\}/g;

/**
 * Navigate an object tree by dot-separated path segments.
 * Returns `undefined` for any missing intermediate or leaf node.
 *
 * @param root - The root value to navigate into.
 * @param segments - Ordered path segments (e.g. `['data', 'order', 'id']`).
 * @returns The resolved value, or `undefined` if the path does not exist.
 */
function navigatePath(root: unknown, segments: readonly string[]): unknown {
  let current: unknown = root;
  for (const segment of segments) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/**
 * Resolve a single dot-path expression against a {@link TemplateContext}.
 *
 * The first segment determines the namespace:
 * - `trigger` - navigates into `context.trigger`
 * - `env` - looks up `context.env`
 * - anything else - treated as a step ID, resolving from
 *   `context.steps[stepId].output` then navigating the remaining path
 *
 * @param expression - The dot-path expression (e.g. `trigger.data.order.id`).
 * @param context - The template context to resolve against.
 * @returns The resolved value, or `undefined` if not found.
 */
function resolveExpression(
  expression: string,
  context: TemplateContext,
): unknown {
  const segments = expression.split('.');
  if (segments.length === 0 || segments[0] === '') {
    return undefined;
  }

  const namespace = segments[0]!;
  const rest = segments.slice(1);

  switch (namespace) {
    case 'trigger':
      return navigatePath(context.trigger, rest);

    case 'env':
      if (!context.env) return undefined;
      return navigatePath(context.env, rest);

    default: {
      // Treat as a step reference: steps.<stepId>.output, then remaining path.
      // The expression form is `<stepId>.output.foo.bar` or just `<stepId>.output`.
      const stepEntry = context.steps[namespace];
      if (!stepEntry) return undefined;

      // If the next segment is 'output', skip it and navigate the rest
      // from stepEntry.output. If not, navigate from the stepEntry itself
      // to be lenient.
      if (rest.length > 0 && rest[0] === 'output') {
        return navigatePath(stepEntry.output, rest.slice(1));
      }
      return navigatePath(stepEntry, rest);
    }
  }
}

/**
 * Stringify a value for interpolation inside a mixed-content template string.
 *
 * @param value - The value to stringify.
 * @returns A string representation suitable for embedding in text.
 */
function stringify(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

/**
 * Sandboxed template engine that resolves `{{ expression }}` tokens
 * in strings and object trees.
 *
 * @example
 * ```ts
 * const engine = new TemplateEngine();
 * const ctx: TemplateContext = {
 *   trigger: { type: 'webhook', data: { orderId: 42 } },
 *   steps: { fetchOrder: { output: { total: 99.95 } } },
 * };
 *
 * engine.resolve('{{ trigger.data.orderId }}', ctx); // 42 (number)
 * engine.resolve('Order #{{ trigger.data.orderId }}', ctx); // 'Order #42'
 * engine.resolve('{{ fetchOrder.output.total }}', ctx); // 99.95
 * ```
 */
export class TemplateEngine {
  /**
   * Resolve a single template string against the given context.
   *
   * **Type preservation**: If the entire string is exactly one `{{ expr }}`
   * with no surrounding text, the raw resolved value is returned (preserving
   * numbers, booleans, objects, etc.). Otherwise, all expressions are
   * stringified and interpolated into the result string.
   *
   * @param template - The template string containing zero or more `{{ expr }}` tokens.
   * @param context - The context providing trigger data, step outputs, and env vars.
   * @returns The resolved value. A non-string type is returned only when the
   *          entire template is a single expression.
   */
  resolve(template: string, context: TemplateContext): unknown {
    // Fast path: check if the entire string is a single {{ expr }}
    const singleMatch = /^\{\{\s*(.*?)\s*\}\}$/.exec(template);
    if (singleMatch) {
      return resolveExpression(singleMatch[1]!, context);
    }

    // Mixed content: interpolate all expressions as strings
    return template.replace(TEMPLATE_REGEX, (_match, expr: string) => {
      const value = resolveExpression(expr, context);
      return stringify(value);
    });
  }

  /**
   * Deep-resolve all template expressions in an object tree.
   *
   * Recursively walks objects and arrays, resolving any string values
   * that contain `{{ expr }}` tokens. Non-string primitives are passed
   * through unchanged.
   *
   * @param obj - The object tree to resolve.
   * @param context - The template context.
   * @returns A new object tree with all template expressions resolved.
   */
  resolveObject(
    obj: Record<string, unknown>,
    context: TemplateContext,
  ): Record<string, unknown> {
    return this._deepResolve(obj, context) as Record<string, unknown>;
  }

  /**
   * Internal recursive resolver for arbitrary values.
   *
   * @param value - The value to resolve.
   * @param context - The template context.
   * @returns The resolved value.
   */
  private _deepResolve(value: unknown, context: TemplateContext): unknown {
    if (typeof value === 'string') {
      return this.resolve(value, context);
    }

    if (Array.isArray(value)) {
      return value.map((item) => this._deepResolve(item, context));
    }

    if (value !== null && typeof value === 'object') {
      const result: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(value)) {
        result[key] = this._deepResolve(val, context);
      }
      return result;
    }

    // Primitives (number, boolean, null, undefined) pass through unchanged
    return value;
  }
}
