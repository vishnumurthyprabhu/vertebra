/**
 * Template expression engine for Vertebra workflows.
 *
 * Provides sandboxed resolution of `{{ variable.path }}` expressions
 * in workflow step inputs, supporting trigger data, step outputs,
 * and environment variables.
 *
 * @module
 */

export { TemplateEngine } from './engine.js';
export type { TemplateContext } from './engine.js';
export {
  SecureTemplateEngine,
  sanitizeExpression,
  sanitizeTemplate,
  SanitizationError,
  ALLOWED_NAMESPACES,
  FORBIDDEN_SEGMENTS,
} from './sanitizer.js';
export type {
  SanitizeExpressionSuccess,
  SanitizeExpressionFailure,
  SanitizeTemplateSuccess,
  SanitizeTemplateFailure,
} from './sanitizer.js';
