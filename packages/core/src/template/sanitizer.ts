/**
 * Expression sanitizer for Vertebra template engine.
 *
 * Validates and sanitizes `{{ expression }}` templates to prevent
 * code injection, prototype pollution, and path traversal attacks.
 * Enforces a whitelist-only variable access model where only
 * `trigger.*`, `steps.*`, and `env.*` namespaces are permitted.
 *
 * @module
 */

import { TemplateEngine } from './engine.js';
import type { TemplateContext } from './engine.js';

/**
 * Error thrown when an expression fails sanitization checks.
 */
export class SanitizationError extends Error {
  /** The expression that failed validation. */
  readonly expression: string;
  /** Human-readable reason for the failure. */
  readonly reason: string;

  constructor(expression: string, reason: string) {
    super(`Invalid expression "{{${expression}}}": ${reason}`);
    this.name = 'SanitizationError';
    this.expression = expression;
    this.reason = reason;
  }
}

/**
 * The only root namespaces allowed in template expressions.
 * Any expression whose first dot-path segment is not in this list
 * will be rejected.
 */
export const ALLOWED_NAMESPACES: readonly string[] = [
  'trigger',
  'steps',
  'env',
];

/**
 * Path segments that are forbidden in any position within an expression.
 * These target JavaScript prototype chain properties and introspection
 * methods that could enable prototype pollution or sandbox escapes.
 */
export const FORBIDDEN_SEGMENTS: readonly string[] = [
  '__proto__',
  'prototype',
  'constructor',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
  'toString',
  'valueOf',
];

/**
 * Set for O(1) forbidden-segment lookups.
 */
const FORBIDDEN_SET = new Set(FORBIDDEN_SEGMENTS);

/**
 * Set for O(1) allowed-namespace lookups.
 */
const ALLOWED_SET = new Set(ALLOWED_NAMESPACES);

/**
 * Characters that are never allowed in an expression.
 * Prevents function calls, bracket access, string injection,
 * assignment, template literals, and statement chaining.
 */
const DANGEROUS_CHARS_REGEX = /[()[\];`'"=!<>&|~^?:,+*/%{}]/;

/**
 * Valid identifier pattern for each dot-path segment.
 * Allows standard JS identifiers plus hyphenated IDs commonly
 * used as step names (e.g. `fetch-order`).
 */
const VALID_SEGMENT_REGEX = /^[a-zA-Z_$][a-zA-Z0-9_$-]*$/;

/**
 * Regex matching `{{ expression }}` tokens in a template string.
 */
const TEMPLATE_REGEX = /\{\{\s*(.*?)\s*\}\}/g;

/** Result type for a successful expression sanitization. */
export interface SanitizeExpressionSuccess {
  valid: true;
  /** The root namespace of the expression (`trigger`, `steps`, or `env`). */
  namespace: string;
  /** The path segments after the namespace. */
  path: string[];
}

/** Result type for a failed expression sanitization. */
export interface SanitizeExpressionFailure {
  valid: false;
  /** Human-readable description of the validation error. */
  error: string;
}

/**
 * Sanitize a single dot-path expression.
 *
 * Validates that the expression:
 * - Contains no dangerous characters (parentheses, brackets, etc.)
 * - Starts with an allowed namespace
 * - Contains no forbidden prototype-chain segments
 * - Has no empty segments
 * - Uses only valid identifier characters in each segment
 *
 * @param expression - The raw expression string (without `{{ }}`).
 * @returns A discriminated union indicating success (with parsed path)
 *          or failure (with error message).
 */
export function sanitizeExpression(
  expression: string,
): SanitizeExpressionSuccess | SanitizeExpressionFailure {
  const trimmed = expression.trim();

  if (trimmed === '') {
    return { valid: false, error: 'Expression is empty' };
  }

  // Check for dangerous characters before any parsing
  if (DANGEROUS_CHARS_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'Expression contains forbidden characters',
    };
  }

  const segments = trimmed.split('.');

  // Check for empty segments (e.g. "trigger..data")
  for (const segment of segments) {
    if (segment === '') {
      return {
        valid: false,
        error: 'Expression contains empty path segments',
      };
    }
  }

  // Validate each segment is a proper identifier
  for (const segment of segments) {
    if (!VALID_SEGMENT_REGEX.test(segment)) {
      return {
        valid: false,
        error: `Invalid path segment "${segment}"`,
      };
    }
  }

  // Validate root namespace
  const namespace = segments[0]!;
  if (!ALLOWED_SET.has(namespace)) {
    return {
      valid: false,
      error: `Unknown namespace "${namespace}". Allowed: ${ALLOWED_NAMESPACES.join(', ')}`,
    };
  }

  // Check for forbidden segments in any position
  for (const segment of segments) {
    if (FORBIDDEN_SET.has(segment)) {
      return {
        valid: false,
        error: `Forbidden path segment "${segment}"`,
      };
    }
  }

  return {
    valid: true,
    namespace,
    path: segments.slice(1),
  };
}

/** Result type for a successful template sanitization. */
export interface SanitizeTemplateSuccess {
  valid: true;
  /** All expressions found in the template. */
  expressions: string[];
}

/** Result type for a failed template sanitization. */
export interface SanitizeTemplateFailure {
  valid: false;
  /** All sanitization errors encountered. */
  errors: SanitizationError[];
}

/**
 * Sanitize all `{{ expression }}` tokens in a template string.
 *
 * Extracts every expression from the template, runs
 * {@link sanitizeExpression} on each, and returns either the full
 * list of valid expressions or all errors found.
 *
 * @param template - The template string to sanitize.
 * @returns A discriminated union indicating success (with expression list)
 *          or failure (with error list).
 */
export function sanitizeTemplate(
  template: string,
): SanitizeTemplateSuccess | SanitizeTemplateFailure {
  const expressions: string[] = [];
  const errors: SanitizationError[] = [];

  let match: RegExpExecArray | null;
  // Reset regex state for each call
  const regex = new RegExp(TEMPLATE_REGEX.source, TEMPLATE_REGEX.flags);

  while ((match = regex.exec(template)) !== null) {
    const expr = match[1]!.trim();
    const result = sanitizeExpression(expr);

    if (result.valid) {
      expressions.push(expr);
    } else {
      errors.push(new SanitizationError(expr, result.error));
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, expressions };
}

/**
 * A security-hardened wrapper around {@link TemplateEngine} that
 * validates all expressions before resolving them.
 *
 * Every `{{ expression }}` is run through {@link sanitizeExpression}
 * before being forwarded to the underlying engine. Invalid expressions
 * cause a {@link SanitizationError} to be thrown immediately.
 *
 * @example
 * ```ts
 * const engine = new SecureTemplateEngine();
 * const ctx: TemplateContext = {
 *   trigger: { type: 'webhook', data: { id: 1 } },
 *   steps: {},
 * };
 *
 * engine.resolve('{{ trigger.data.id }}', ctx); // 1
 * engine.resolve('{{ __proto__.polluted }}', ctx); // throws SanitizationError
 * ```
 */
export class SecureTemplateEngine extends TemplateEngine {
  /**
   * Resolve a single template string, sanitizing all expressions first.
   *
   * @param template - The template string to resolve.
   * @param context - The template context.
   * @returns The resolved value.
   * @throws {SanitizationError} If any expression fails validation.
   */
  override resolve(template: string, context: TemplateContext): unknown {
    const result = sanitizeTemplate(template);
    if (!result.valid) {
      // Throw the first error encountered
      throw result.errors[0]!;
    }

    return super.resolve(template, context);
  }

  /**
   * Deep-resolve all template expressions in an object tree,
   * sanitizing every expression before resolution.
   *
   * @param obj - The object tree to resolve.
   * @param context - The template context.
   * @returns A new object tree with all expressions resolved.
   * @throws {SanitizationError} If any expression fails validation.
   */
  override resolveObject(
    obj: Record<string, unknown>,
    context: TemplateContext,
  ): Record<string, unknown> {
    // Pre-validate all expressions in the object tree before resolving
    this._validateTree(obj);
    return super.resolveObject(obj, context);
  }

  /**
   * Recursively walk a value tree and validate all template expressions.
   *
   * @param value - The value to validate.
   * @throws {SanitizationError} If any expression fails validation.
   */
  private _validateTree(value: unknown): void {
    if (typeof value === 'string') {
      const result = sanitizeTemplate(value);
      if (!result.valid) {
        throw result.errors[0]!;
      }
      return;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        this._validateTree(item);
      }
      return;
    }

    if (value !== null && typeof value === 'object') {
      for (const val of Object.values(value)) {
        this._validateTree(val);
      }
    }
  }
}
