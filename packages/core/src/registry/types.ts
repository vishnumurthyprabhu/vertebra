// Registry type definitions for APIs and Triggers

/** JSON Schema represented as a plain object. */
export type JsonSchema = Record<string, unknown>;

/** Risk classification for an API action. */
export type RiskLevel = 'normal' | 'sensitive' | 'critical';

/** Execution context passed to every API handler invocation. */
export interface ApiContext {
  userId: string;
  workflowId: string;
  executionId: string;
  stepId: string;
}

/** Definition of a single API that a SaaS app exposes to Vertebra. */
export interface ApiDefinition {
  /** Human-readable description of what this API does. */
  description: string;
  /** Permission string required to invoke this API (e.g. "issues:write"). */
  permission: string;
  /** Risk level — defaults to 'normal' when omitted. */
  riskLevel?: RiskLevel;
  /** JSON Schema describing the expected input payload. */
  input: JsonSchema;
  /** JSON Schema describing the output payload (informational). */
  output?: JsonSchema;
  /** The handler that executes the API action. */
  handler: (input: unknown, ctx: ApiContext) => Promise<unknown>;
}

/** Definition of a trigger event that a SaaS app can emit. */
export interface TriggerDefinition {
  /** Human-readable description of the trigger event. */
  description: string;
  /** JSON Schema describing the event payload. */
  schema: JsonSchema;
}
