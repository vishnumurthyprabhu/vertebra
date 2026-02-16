/**
 * Vertebra Workflow Definition Language (WDL) v1 TypeScript types.
 *
 * These types mirror the JSON Schema in schema.json and are the
 * canonical TypeScript representation of a WDL workflow definition.
 */

// ---------------------------------------------------------------------------
// Template helpers
// ---------------------------------------------------------------------------

/**
 * A string that may contain `{{ }}` template expressions resolved at runtime.
 */
export type TemplateString = string;

/**
 * A value that may be a template string, primitive, array, or nested object.
 */
export type TemplateValue =
  | string
  | number
  | boolean
  | null
  | TemplateValue[]
  | { [key: string]: TemplateValue };

/**
 * Key-value input where values may contain template expressions.
 */
export type InputObject = Record<string, TemplateValue>;

/**
 * Key-value output mapping (variable name to JSONPath or expression).
 */
export type OutputObject = Record<string, string>;

// ---------------------------------------------------------------------------
// Retry
// ---------------------------------------------------------------------------

export interface RetryConfig {
  /** Maximum number of retry attempts (1-10). */
  max_attempts: number;
  /** Backoff strategy between retries. */
  backoff: 'exponential' | 'linear' | 'fixed';
  /** Initial delay in milliseconds before first retry. */
  initial_delay_ms?: number;
  /** Maximum delay in milliseconds between retries. */
  max_delay_ms?: number;
}

// ---------------------------------------------------------------------------
// Trigger
// ---------------------------------------------------------------------------

export interface TriggerFilter {
  /** Event field path to match against. */
  field: string;
  /** Comparison operator. */
  operator:
    | 'eq'
    | 'neq'
    | 'contains'
    | 'starts_with'
    | 'ends_with'
    | 'gt'
    | 'gte'
    | 'lt'
    | 'lte'
    | 'in'
    | 'not_in'
    | 'exists';
  /** Value to compare against. */
  value?: TemplateValue;
}

export interface EventTrigger {
  type: 'event';
  /** Event name to listen for. */
  event: string;
  /** Conditions that must all match for the trigger to fire. */
  filter?: TriggerFilter[];
}

export interface ScheduleTrigger {
  type: 'schedule';
  /** Cron expression (e.g. '0 9 * * MON-FRI'). */
  cron: string;
  /** IANA timezone. Defaults to UTC. */
  timezone?: string;
}

export interface WebhookTrigger {
  type: 'webhook';
  /** HTTP method the webhook accepts. Defaults to POST. */
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Custom webhook path suffix. */
  path?: string;
}

export interface ManualTriggerInput {
  type: 'string' | 'number' | 'boolean';
  description?: string;
  required?: boolean;
  default?: TemplateValue;
}

export interface ManualTrigger {
  type: 'manual';
  /** Input parameters the user must supply when triggering manually. */
  inputs?: Record<string, ManualTriggerInput>;
}

export type Trigger = EventTrigger | ScheduleTrigger | WebhookTrigger | ManualTrigger;

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

/** Fields shared by every step type. */
export interface StepBase {
  /** Unique step identifier within the workflow. */
  id: string;
  /** Human-readable step name. */
  name?: string;
  /** IDs of steps that must complete before this step runs. */
  depends_on?: string[];
  /** Retry configuration. */
  retry?: RetryConfig;
}

export interface ApiCallStep extends StepBase {
  type: 'api_call';
  /** Name of the API to call. */
  api: string;
  /** Input parameters (may contain template expressions). */
  input?: InputObject;
  /** Output variable mapping. */
  output?: OutputObject;
}

export interface ConditionStep extends StepBase {
  type: 'condition';
  /** Expression that evaluates to true or false (may use {{ }} templates). */
  condition: string;
  /** Step ID to jump to when condition is true. */
  if_true?: string;
  /** Step ID to jump to when condition is false. */
  if_false?: string;
}

export interface IntegrationCallStep extends StepBase {
  type: 'integration_call';
  /** Integration identifier (must be listed in top-level integrations). */
  integration: string;
  /** Action to invoke on the integration. */
  action: string;
  /** Input parameters (may contain template expressions). */
  input?: InputObject;
  /** Output variable mapping. */
  output?: OutputObject;
}

export interface WaitStep extends StepBase {
  type: 'wait';
  /** Fixed duration to wait in milliseconds. */
  duration_ms?: number;
  /** Event name to wait for before continuing. */
  wait_for_event?: string;
  /** Maximum time to wait for an event in milliseconds. */
  timeout_ms?: number;
}

export type Step = ApiCallStep | ConditionStep | IntegrationCallStep | WaitStep;

// ---------------------------------------------------------------------------
// Workflow Definition
// ---------------------------------------------------------------------------

export interface WorkflowDefinition {
  /** JSON Schema reference for editor support. */
  $schema?: string;
  /** WDL schema version. Must be "1". */
  version: '1';
  /** Unique workflow identifier. */
  id: string;
  /** Human-readable workflow name. */
  name: string;
  /** Optional workflow description. */
  description?: string;
  /** How the workflow is triggered. */
  trigger: Trigger;
  /** Permissions required by this workflow. */
  permissions?: string[];
  /** Integration identifiers used by this workflow. */
  integrations?: string[];
  /** Ordered list of workflow steps (min 1). */
  steps: Step[];
}
