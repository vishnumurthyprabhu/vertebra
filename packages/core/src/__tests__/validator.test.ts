/**
 * Tests for WDLValidator — workflow definition validation.
 */

import { describe, it, expect } from 'vitest';
import { WDLValidator } from '../wdl/validator.js';
import { defineAPIs } from '../registry/apis.js';
import type { WorkflowDefinition } from '../wdl/types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Minimal valid workflow definition for use as a base. */
function validWorkflow(overrides?: Partial<WorkflowDefinition>): WorkflowDefinition {
  return {
    version: '1',
    id: 'test-workflow',
    name: 'Test Workflow',
    trigger: { type: 'manual' },
    steps: [
      { id: 'step-a', type: 'api_call', api: 'do-something' },
    ],
    ...overrides,
  } as WorkflowDefinition;
}

/** An ApiRegistry with a single "do-something" API. */
function createRegistry() {
  return defineAPIs({
    'do-something': {
      description: 'Test API',
      permission: 'things:write',
      input: { type: 'object' },
      handler: async () => ({ done: true }),
    },
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('WDLValidator', () => {
  describe('valid workflow', () => {
    it('passes validation for a well-formed workflow', () => {
      const registry = createRegistry();
      const validator = new WDLValidator({ apiRegistry: registry });
      const result = validator.validate({
        ...validWorkflow(),
        permissions: ['things:write'],
      });
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    it('passes validation without an API registry', () => {
      const validator = new WDLValidator();
      const result = validator.validate(validWorkflow());
      expect(result.valid).toBe(true);
    });
  });

  describe('structural / schema validation', () => {
    it('rejects null', () => {
      const validator = new WDLValidator();
      const result = validator.validate(null);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'SCHEMA_INVALID')).toBe(true);
    });

    it('rejects an array', () => {
      const validator = new WDLValidator();
      const result = validator.validate([]);
      expect(result.valid).toBe(false);
    });

    it('rejects missing required fields', () => {
      const validator = new WDLValidator();
      const result = validator.validate({});
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'SCHEMA_INVALID')).toBe(true);
    });

    it('rejects invalid version', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow();
      (wf as Record<string, unknown>).version = '2';
      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.message.includes('version'))).toBe(true);
    });

    it('rejects empty steps array', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({ steps: [] });
      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.message.includes('at least one step'))).toBe(true);
    });
  });

  describe('duplicate step IDs', () => {
    it('detects duplicate step IDs', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'do-something' },
          { id: 'step-a', type: 'api_call', api: 'do-something' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'DUPLICATE_STEP_ID')).toBe(true);
    });
  });

  describe('DAG cycle detection', () => {
    it('detects a cycle between two steps', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x', depends_on: ['step-b'] },
          { id: 'step-b', type: 'api_call', api: 'x', depends_on: ['step-a'] },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'CYCLE_DETECTED')).toBe(true);
    });

    it('allows valid DAG with dependencies', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x' },
          { id: 'step-b', type: 'api_call', api: 'x', depends_on: ['step-a'] },
          { id: 'step-c', type: 'api_call', api: 'x', depends_on: ['step-b'] },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      // May have UNKNOWN_API errors but no CYCLE_DETECTED
      expect(result.errors.some((e) => e.code === 'CYCLE_DETECTED')).toBe(false);
    });
  });

  describe('unknown API detection', () => {
    it('detects unknown API when registry is provided', () => {
      const registry = createRegistry();
      const validator = new WDLValidator({ apiRegistry: registry });
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'nonexistent-api' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'UNKNOWN_API')).toBe(true);
    });

    it('does not check API existence when no registry provided', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'nonexistent-api' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.errors.some((e) => e.code === 'UNKNOWN_API')).toBe(false);
    });
  });

  describe('missing permission detection', () => {
    it('detects missing permission for an API call', () => {
      const registry = createRegistry();
      const validator = new WDLValidator({ apiRegistry: registry });
      const wf = validWorkflow({
        permissions: [], // Missing 'things:write'
        steps: [
          { id: 'step-a', type: 'api_call', api: 'do-something' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'MISSING_PERMISSION')).toBe(true);
    });

    it('passes when permission is declared', () => {
      const registry = createRegistry();
      const validator = new WDLValidator({ apiRegistry: registry });
      const wf = validWorkflow({
        permissions: ['things:write'],
        steps: [
          { id: 'step-a', type: 'api_call', api: 'do-something' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.errors.some((e) => e.code === 'MISSING_PERMISSION')).toBe(false);
    });
  });

  describe('depends_on validation', () => {
    it('detects reference to unknown step', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x', depends_on: ['nonexistent'] },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'INVALID_DEPENDS_ON')).toBe(true);
    });
  });

  describe('condition target validation', () => {
    it('detects invalid condition targets', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x' },
          {
            id: 'check',
            type: 'condition',
            condition: '{{ trigger.data.flag }}',
            if_true: 'nonexistent',
            if_false: 'step-a',
            depends_on: ['step-a'],
          },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'INVALID_CONDITION_TARGET')).toBe(true);
    });

    it('detects invalid if_false target', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x' },
          {
            id: 'check',
            type: 'condition',
            condition: '{{ trigger.data.flag }}',
            if_true: 'step-a',
            if_false: 'ghost-step',
            depends_on: ['step-a'],
          },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'INVALID_CONDITION_TARGET' && e.message.includes('ghost-step'))).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // Extended DAG cycle detection
  // -------------------------------------------------------------------------

  describe('DAG cycle detection — extended', () => {
    it('detects a 3-node cycle (A -> B -> C -> A)', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x', depends_on: ['step-c'] },
          { id: 'step-b', type: 'api_call', api: 'x', depends_on: ['step-a'] },
          { id: 'step-c', type: 'api_call', api: 'x', depends_on: ['step-b'] },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'CYCLE_DETECTED')).toBe(true);
    });

    it('detects self-referencing step (A depends on A)', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x', depends_on: ['step-a'] },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'CYCLE_DETECTED')).toBe(true);
    });

    it('detects cycle in a complex graph with valid and cyclic subgraphs', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x' },
          { id: 'step-b', type: 'api_call', api: 'x', depends_on: ['step-a'] },
          // cycle among c, d
          { id: 'step-c', type: 'api_call', api: 'x', depends_on: ['step-d'] },
          { id: 'step-d', type: 'api_call', api: 'x', depends_on: ['step-c'] },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'CYCLE_DETECTED')).toBe(true);
      // The cycle steps should mention step-c and/or step-d
      const cycleError = result.errors.find((e) => e.code === 'CYCLE_DETECTED');
      expect(cycleError!.message).toContain('step-c');
      expect(cycleError!.message).toContain('step-d');
    });

    it('allows a long linear chain without detecting cycles', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x' },
          { id: 'step-b', type: 'api_call', api: 'x', depends_on: ['step-a'] },
          { id: 'step-c', type: 'api_call', api: 'x', depends_on: ['step-b'] },
          { id: 'step-d', type: 'api_call', api: 'x', depends_on: ['step-c'] },
          { id: 'step-e', type: 'api_call', api: 'x', depends_on: ['step-d'] },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.errors.some((e) => e.code === 'CYCLE_DETECTED')).toBe(false);
    });

    it('allows a diamond dependency without detecting cycles', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x' },
          { id: 'step-b', type: 'api_call', api: 'x', depends_on: ['step-a'] },
          { id: 'step-c', type: 'api_call', api: 'x', depends_on: ['step-a'] },
          { id: 'step-d', type: 'api_call', api: 'x', depends_on: ['step-b', 'step-c'] },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.errors.some((e) => e.code === 'CYCLE_DETECTED')).toBe(false);
    });

    it('detects cycle formed by condition targets', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          {
            id: 'check',
            type: 'condition',
            condition: '{{ trigger.data.flag }}',
            if_true: 'step-a',
          },
          // step-a depends on check (valid) but check.if_true points to step-a
          // which depends_on check — NOT a cycle by itself. Let's create a real cycle:
          {
            id: 'step-a',
            type: 'condition',
            condition: '{{ trigger.data.x }}',
            if_true: 'check', // back to check — this creates a cycle
          },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'CYCLE_DETECTED')).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // depends_on — extended validation
  // -------------------------------------------------------------------------

  describe('depends_on validation — extended', () => {
    it('detects multiple invalid depends_on references', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x', depends_on: ['ghost-1', 'ghost-2'] },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      const depErrors = result.errors.filter((e) => e.code === 'INVALID_DEPENDS_ON');
      expect(depErrors).toHaveLength(2);
    });

    it('allows valid depends_on references', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x' },
          { id: 'step-b', type: 'api_call', api: 'x', depends_on: ['step-a'] },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.errors.some((e) => e.code === 'INVALID_DEPENDS_ON')).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // Template expression validation
  // -------------------------------------------------------------------------

  describe('template expression validation', () => {
    it('allows trigger.data references', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x', input: { val: '{{ trigger.data.foo }}' } },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.errors.some((e) => e.code === 'INVALID_TEMPLATE_EXPR')).toBe(false);
    });

    it('allows env references', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x', input: { key: '{{ env.API_KEY }}' } },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.errors.some((e) => e.code === 'INVALID_TEMPLATE_EXPR')).toBe(false);
    });

    it('detects template referencing unknown step', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x', input: { val: '{{ unknown-step.output.val }}' } },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.errors.some((e) => e.code === 'INVALID_TEMPLATE_EXPR')).toBe(true);
    });

    it('detects template referencing a step defined after the current step', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call', api: 'x', input: { val: '{{ step-b.result }}' } },
          { id: 'step-b', type: 'api_call', api: 'x' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.errors.some((e) => e.code === 'INVALID_TEMPLATE_EXPR' && e.message.includes('not defined before'))).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // Schema validation — step types
  // -------------------------------------------------------------------------

  describe('schema validation — step type specifics', () => {
    it('rejects api_call step missing api field', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'api_call' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.message.includes('api'))).toBe(true);
    });

    it('rejects condition step missing condition field', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'condition' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.message.includes('condition'))).toBe(true);
    });

    it('rejects integration_call step missing integration and action', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'integration_call' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.message.includes('integration'))).toBe(true);
      expect(result.errors.some((e) => e.message.includes('action'))).toBe(true);
    });

    it('rejects invalid step type', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'step-a', type: 'unknown_type' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.message.includes('invalid type'))).toBe(true);
    });

    it('rejects step with invalid ID pattern', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        steps: [
          { id: 'Step-A', type: 'api_call', api: 'x' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.message.includes('pattern'))).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // Integration existence validation
  // -------------------------------------------------------------------------

  describe('integration existence validation', () => {
    it('detects integration_call referencing undeclared integration', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        integrations: ['slack'],
        steps: [
          { id: 'step-a', type: 'integration_call', integration: 'github', action: 'create-issue' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.code === 'UNKNOWN_INTEGRATION')).toBe(true);
    });

    it('passes when integration is declared', () => {
      const validator = new WDLValidator();
      const wf = validWorkflow({
        integrations: ['github'],
        steps: [
          { id: 'step-a', type: 'integration_call', integration: 'github', action: 'create-issue' },
        ],
      } as Partial<WorkflowDefinition>);

      const result = validator.validate(wf);
      expect(result.errors.some((e) => e.code === 'UNKNOWN_INTEGRATION')).toBe(false);
    });
  });
});
