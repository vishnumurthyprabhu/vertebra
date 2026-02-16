/**
 * Vertebra Workflow Definition Language (WDL) v1
 *
 * Re-exports the TypeScript types, raw JSON Schema, parser, and validator.
 */

export type {
  WorkflowDefinition,
  Trigger,
  EventTrigger,
  ScheduleTrigger,
  WebhookTrigger,
  ManualTrigger,
  ManualTriggerInput,
  TriggerFilter,
  Step,
  StepBase,
  ApiCallStep,
  ConditionStep,
  IntegrationCallStep,
  WaitStep,
  RetryConfig,
  TemplateString,
  TemplateValue,
  InputObject,
  OutputObject,
} from './types.js';

import wdlSchema from './schema.json' with { type: 'json' };
export { wdlSchema };

export { parseWDL } from './parser.js';
export {
  WDLValidator,
  type ValidationError,
  type ValidationResult,
  type WDLValidatorOptions,
} from './validator.js';
