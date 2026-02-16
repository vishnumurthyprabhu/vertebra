/**
 * WDL Parser — converts raw JSON (string or object) into a typed WorkflowDefinition.
 *
 * Throws on malformed JSON or missing top-level structure.
 */

import type { WorkflowDefinition } from './types.js';

/**
 * Parse a JSON string or plain object into a typed {@link WorkflowDefinition}.
 *
 * When `json` is a string it is first parsed with `JSON.parse`.
 * Throws a `SyntaxError` on invalid JSON and a `TypeError` when the
 * parsed value is not a non-null object.
 *
 * @param json - A JSON string or a plain object representing a WDL workflow.
 * @returns The parsed {@link WorkflowDefinition}.
 */
export function parseWDL(json: string | object): WorkflowDefinition {
  let raw: unknown;

  if (typeof json === 'string') {
    try {
      raw = JSON.parse(json) as unknown;
    } catch (err) {
      throw new SyntaxError(
        `Failed to parse WDL JSON: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  } else {
    raw = json;
  }

  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError(
      `WDL definition must be a non-null object, got ${raw === null ? 'null' : Array.isArray(raw) ? 'array' : typeof raw}`,
    );
  }

  // Return the raw object cast to WorkflowDefinition.
  // Structural validation is the responsibility of WDLValidator.
  return raw as WorkflowDefinition;
}
