/**
 * LLM prompt regression tests — vertebra-4th.8
 *
 * Tests the LLM pipeline with mocked adapter responses, the validation
 * pipeline with known inputs, and prompt construction utilities.
 */

import { describe, it, expect } from 'vitest';
import {
  LLMAdapter,
  type LLMMessage,
  type LLMResponse,
  type LLMStreamChunk,
  type LLMAdapterOptions,
} from '../llm/adapter.js';
import { LLMPipeline } from '../llm/pipeline.js';
import {
  ValidationPipeline,
  ValidationPipelineError,
} from '../llm/validation-pipeline.js';
import {
  createNLToDescriptionPrompt,
  createDescriptionToWDLPrompt,
  type PromptContext,
} from '../llm/prompts.js';
import { ApiRegistry } from '../registry/apis.js';

// ---------------------------------------------------------------------------
// Mock LLM Adapter
// ---------------------------------------------------------------------------

/**
 * A deterministic mock adapter that returns canned responses.
 * Accepts a queue of responses; each call to `complete()` shifts the next one.
 */
class MockLLMAdapter extends LLMAdapter {
  readonly #responses: LLMResponse[];
  readonly calls: LLMMessage[][] = [];

  constructor(responses: LLMResponse[]) {
    super();
    this.#responses = [...responses];
  }

  get name(): string {
    return 'mock';
  }

  async complete(
    messages: LLMMessage[],
    _options?: LLMAdapterOptions,
  ): Promise<LLMResponse> {
    this.calls.push(messages);
    const next = this.#responses.shift();
    if (!next) {
      throw new Error('MockLLMAdapter: no more canned responses');
    }
    return next;
  }

  async *stream(
    _messages: LLMMessage[],
    _options?: LLMAdapterOptions,
  ): AsyncIterable<LLMStreamChunk> {
    yield { content: 'mock-stream-chunk', done: true };
  }
}

// ---------------------------------------------------------------------------
// Shared fixtures
// ---------------------------------------------------------------------------

/** Minimal valid WDL JSON for a two-step linear workflow. */
const VALID_WDL = {
  version: '1' as const,
  id: 'test-workflow',
  name: 'Test Workflow',
  trigger: { type: 'event' as const, event: 'test.event_fired' },
  permissions: ['read:data'],
  integrations: ['test_service'],
  steps: [
    {
      id: 'step-a',
      name: 'First step',
      type: 'api_call' as const,
      api: 'test_service.getData',
      output: { result: '$.data' },
    },
    {
      id: 'step-b',
      name: 'Second step',
      type: 'api_call' as const,
      api: 'test_service.process',
      depends_on: ['step-a'],
      input: { data: '{{ step-a.result }}' },
      output: { processed: '$.out' },
    },
  ],
};

const VALID_WDL_STRING = JSON.stringify(VALID_WDL);

/** Stub handler for API definitions in tests. */
const noop = async () => ({});

/** An ApiRegistry that knows about the two test APIs. */
function createTestApiRegistry(): ApiRegistry {
  return new ApiRegistry({
    'test_service.getData': {
      description: 'Get data from test service',
      permission: 'read:data',
      riskLevel: 'normal',
      input: { type: 'object' },
      output: { type: 'object' },
      handler: noop,
    },
    'test_service.process': {
      description: 'Process data',
      permission: 'read:data',
      riskLevel: 'normal',
      input: { type: 'object' },
      output: { type: 'object' },
      handler: noop,
    },
  });
}

const SAMPLE_CONTEXT: PromptContext = {
  apis: [
    {
      name: 'email.send',
      description: 'Send an email',
      permission: 'email:send',
      riskLevel: 'critical',
    },
    {
      name: 'slack.postMessage',
      description: 'Post a message to Slack',
      permission: 'chat:write',
      riskLevel: 'normal',
    },
  ],
  triggers: [
    {
      name: 'auth.user_created',
      description: 'Fires when a new user signs up',
    },
  ],
  integrations: ['email', 'slack', 'auth'],
};

// ===========================================================================
// 1. ValidationPipeline — core validation stages
// ===========================================================================

describe('ValidationPipeline', () => {
  describe('valid WDL passes all stages', () => {
    it('returns valid: true with definition for well-formed WDL', () => {
      const pipeline = new ValidationPipeline({
        apiRegistry: createTestApiRegistry(),
        availableIntegrations: ['test_service'],
      });
      const result = pipeline.validate(VALID_WDL_STRING);
      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.definition.id).toBe('test-workflow');
        expect(result.definition.steps).toHaveLength(2);
      }
    });
  });

  describe('json_parse stage', () => {
    it('fails on invalid JSON', () => {
      const pipeline = new ValidationPipeline();
      const result = pipeline.validate('{ not valid json }');
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.stage).toBe('json_parse');
        expect(result.errors[0]!.message).toContain('Invalid JSON');
      }
    });

    it('fails on empty string', () => {
      const pipeline = new ValidationPipeline();
      const result = pipeline.validate('');
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.stage).toBe('json_parse');
      }
    });

    it('fails on JSON array (not a WDL object)', () => {
      const pipeline = new ValidationPipeline();
      const result = pipeline.validate('[1, 2, 3]');
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.stage).toBe('json_parse');
        expect(result.errors[0]!.message).toContain('array');
      }
    });

    it('fails on JSON null', () => {
      const pipeline = new ValidationPipeline();
      const result = pipeline.validate('null');
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.stage).toBe('json_parse');
        expect(result.errors[0]!.message).toContain('null');
      }
    });

    it('fails on JSON primitive string', () => {
      const pipeline = new ValidationPipeline();
      const result = pipeline.validate('"hello"');
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.stage).toBe('json_parse');
        expect(result.errors[0]!.message).toContain('string');
      }
    });
  });

  describe('schema_validate stage', () => {
    it('fails when required fields are missing', () => {
      const pipeline = new ValidationPipeline();
      const result = pipeline.validate(JSON.stringify({ foo: 'bar' }));
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.stage).toBe('schema_validate');
      }
    });

    it('fails with duplicate step IDs', () => {
      const pipeline = new ValidationPipeline();
      const wdl = {
        ...VALID_WDL,
        steps: [
          {
            id: 'dupe',
            name: 'Step A',
            type: 'api_call',
            api: 'test_service.getData',
          },
          {
            id: 'dupe',
            name: 'Step B',
            type: 'api_call',
            api: 'test_service.process',
          },
        ],
      };
      const result = pipeline.validate(JSON.stringify(wdl));
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.stage).toBe('schema_validate');
        expect(result.errors.some((e) => e.message.includes('duplicated'))).toBe(true);
      }
    });
  });

  describe('api_check stage', () => {
    it('fails when a step references an unknown API', () => {
      const registry = createTestApiRegistry();
      const pipeline = new ValidationPipeline({ apiRegistry: registry });

      const wdl = {
        ...VALID_WDL,
        steps: [
          {
            id: 'step-a',
            name: 'Call unknown',
            type: 'api_call',
            api: 'nonexistent.api',
          },
        ],
      };

      const result = pipeline.validate(JSON.stringify(wdl));
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.stage).toBe('api_check');
        expect(result.errors[0]!.message).toContain('nonexistent.api');
      }
    });
  });

  describe('dag_check stage', () => {
    it('fails when steps form a cycle', () => {
      const pipeline = new ValidationPipeline();
      const wdl = {
        ...VALID_WDL,
        steps: [
          {
            id: 'step-a',
            name: 'A',
            type: 'api_call',
            api: 'test_service.getData',
            depends_on: ['step-b'],
          },
          {
            id: 'step-b',
            name: 'B',
            type: 'api_call',
            api: 'test_service.process',
            depends_on: ['step-a'],
          },
        ],
      };

      const result = pipeline.validate(JSON.stringify(wdl));
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.stage).toBe('dag_check');
        expect(result.errors[0]!.message).toContain('Cycle');
      }
    });
  });

  describe('integration_check stage', () => {
    it('fails when a declared integration is not available', () => {
      const pipeline = new ValidationPipeline({
        availableIntegrations: ['other_service'],
      });

      const result = pipeline.validate(VALID_WDL_STRING);
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.stage).toBe('integration_check');
        expect(result.errors[0]!.message).toContain('test_service');
      }
    });
  });

  describe('validateAndThrow()', () => {
    it('throws ValidationPipelineError on invalid input', () => {
      const pipeline = new ValidationPipeline();
      expect(() => pipeline.validateAndThrow('not json')).toThrow(
        ValidationPipelineError,
      );
    });

    it('returns the definition on valid input', () => {
      const pipeline = new ValidationPipeline({
        apiRegistry: createTestApiRegistry(),
        availableIntegrations: ['test_service'],
      });
      const def = pipeline.validateAndThrow(VALID_WDL_STRING);
      expect(def.id).toBe('test-workflow');
    });
  });
});

// ===========================================================================
// 2. Prompt construction
// ===========================================================================

describe('Prompt construction', () => {
  describe('createNLToDescriptionPrompt()', () => {
    const prompt = createNLToDescriptionPrompt();

    it('system prompt contains expected sections', () => {
      expect(prompt.system).toContain('Workflow name');
      expect(prompt.system).toContain('Trigger');
      expect(prompt.system).toContain('Steps');
      expect(prompt.system).toContain('APIs used');
      expect(prompt.system).toContain('Integrations needed');
      expect(prompt.system).toContain('Permissions required');
    });

    it('system prompt contains output format instructions', () => {
      expect(prompt.system).toContain('Output format');
    });

    it('system prompt contains rules section', () => {
      expect(prompt.system).toContain('Rules');
    });

    it('system prompt contains few-shot examples', () => {
      expect(prompt.system).toContain('Few-shot examples');
      expect(prompt.system).toContain('Example 1');
    });
  });

  describe('buildUserMessage()', () => {
    const prompt = createNLToDescriptionPrompt();

    it('includes the user request text', () => {
      const msg = prompt.buildUserMessage('Send welcome email on signup', SAMPLE_CONTEXT);
      expect(msg).toContain('Send welcome email on signup');
    });

    it('includes available APIs', () => {
      const msg = prompt.buildUserMessage('test', SAMPLE_CONTEXT);
      expect(msg).toContain('email.send');
      expect(msg).toContain('slack.postMessage');
      expect(msg).toContain('Available APIs');
    });

    it('includes available triggers', () => {
      const msg = prompt.buildUserMessage('test', SAMPLE_CONTEXT);
      expect(msg).toContain('auth.user_created');
      expect(msg).toContain('Available triggers');
    });

    it('includes available integrations', () => {
      const msg = prompt.buildUserMessage('test', SAMPLE_CONTEXT);
      expect(msg).toContain('Available integrations');
      expect(msg).toContain('email');
      expect(msg).toContain('slack');
    });

    it('omits integrations section when not provided', () => {
      const ctx: PromptContext = {
        apis: SAMPLE_CONTEXT.apis,
        triggers: SAMPLE_CONTEXT.triggers,
      };
      const msg = prompt.buildUserMessage('test', ctx);
      expect(msg).not.toContain('Available integrations');
    });
  });

  describe('createDescriptionToWDLPrompt()', () => {
    const prompt = createDescriptionToWDLPrompt();

    it('system prompt contains WDL rules', () => {
      expect(prompt.system).toContain('valid JSON');
      expect(prompt.system).toContain('WDL v1');
      expect(prompt.system).toContain('Step IDs');
      expect(prompt.system).toContain('depends_on');
      expect(prompt.system).toContain('Conditional branching');
      expect(prompt.system).toContain('Template expressions');
    });

    it('system prompt contains critical rules section', () => {
      expect(prompt.system).toContain('CRITICAL RULES');
    });

    it('system prompt contains few-shot WDL examples', () => {
      expect(prompt.system).toContain('Example 1');
      expect(prompt.system).toContain('Example 2');
    });

    it('buildUserMessage includes WDL schema section', () => {
      const msg = prompt.buildUserMessage('Some description', {
        ...SAMPLE_CONTEXT,
        wdlSchema: '{"type":"object"}',
      });
      expect(msg).toContain('WDL v1 schema');
      expect(msg).toContain('{"type":"object"}');
    });

    it('buildUserMessage includes the structured description', () => {
      const msg = prompt.buildUserMessage('My workflow description', {
        ...SAMPLE_CONTEXT,
        wdlSchema: '{}',
      });
      expect(msg).toContain('My workflow description');
      expect(msg).toContain('Structured workflow description');
    });
  });
});

// ===========================================================================
// 3. LLMPipeline with MockLLMAdapter
// ===========================================================================

describe('LLMPipeline with MockLLMAdapter', () => {
  describe('generateDescription()', () => {
    it('returns the mocked description from the adapter', async () => {
      const cannedDescription = '**Workflow name:** Welcome Email\n**Trigger:** auth.user_created';
      const adapter = new MockLLMAdapter([
        { content: cannedDescription },
      ]);
      const pipeline = new LLMPipeline({ adapter });

      const result = await pipeline.generateDescription(
        'When a user signs up, send a welcome email',
        SAMPLE_CONTEXT,
      );

      expect(result).toBe(cannedDescription);
    });

    it('sends system and user messages to the adapter', async () => {
      const adapter = new MockLLMAdapter([{ content: 'description' }]);
      const pipeline = new LLMPipeline({ adapter });

      await pipeline.generateDescription('test input', SAMPLE_CONTEXT);

      expect(adapter.calls).toHaveLength(1);
      const messages = adapter.calls[0]!;
      expect(messages).toHaveLength(2);
      expect(messages[0]!.role).toBe('system');
      expect(messages[1]!.role).toBe('user');
      expect(messages[1]!.content).toContain('test input');
    });
  });

  describe('generateWorkflow()', () => {
    it('returns the mocked WDL JSON from the adapter', async () => {
      const adapter = new MockLLMAdapter([
        { content: VALID_WDL_STRING },
      ]);
      const pipeline = new LLMPipeline({ adapter });

      const result = await pipeline.generateWorkflow(
        'My structured description',
        { ...SAMPLE_CONTEXT, wdlSchema: '{}' },
      );

      expect(result).toBe(VALID_WDL_STRING);
      // Verify it is valid JSON
      const parsed = JSON.parse(result);
      expect(parsed.id).toBe('test-workflow');
    });

    it('sends system and user messages to the adapter', async () => {
      const adapter = new MockLLMAdapter([{ content: '{}' }]);
      const pipeline = new LLMPipeline({ adapter });

      await pipeline.generateWorkflow('desc', {
        ...SAMPLE_CONTEXT,
        wdlSchema: '{"type":"object"}',
      });

      expect(adapter.calls).toHaveLength(1);
      const messages = adapter.calls[0]!;
      expect(messages[0]!.role).toBe('system');
      expect(messages[1]!.role).toBe('user');
      expect(messages[1]!.content).toContain('desc');
      expect(messages[1]!.content).toContain('WDL v1 schema');
    });
  });

  describe('end-to-end: generate then validate', () => {
    it('mocked WDL output passes validation pipeline', async () => {
      const adapter = new MockLLMAdapter([{ content: VALID_WDL_STRING }]);
      const llmPipeline = new LLMPipeline({ adapter });
      const validationPipeline = new ValidationPipeline({
        apiRegistry: createTestApiRegistry(),
        availableIntegrations: ['test_service'],
      });

      const wdlString = await llmPipeline.generateWorkflow('desc', {
        ...SAMPLE_CONTEXT,
        wdlSchema: '{}',
      });

      const result = validationPipeline.validate(wdlString);
      expect(result.valid).toBe(true);
    });
  });
});

// ===========================================================================
// 4. Edge cases for ValidationPipeline
// ===========================================================================

describe('ValidationPipeline edge cases', () => {
  it('handles empty string input', () => {
    const pipeline = new ValidationPipeline();
    const result = pipeline.validate('');
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('json_parse');
    }
  });

  it('handles valid JSON but not a WDL object (plain array)', () => {
    const pipeline = new ValidationPipeline();
    const result = pipeline.validate('["step-1", "step-2"]');
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('json_parse');
      expect(result.errors[0]!.message).toContain('array');
    }
  });

  it('handles valid JSON number', () => {
    const pipeline = new ValidationPipeline();
    const result = pipeline.validate('42');
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('json_parse');
    }
  });

  it('handles valid JSON boolean', () => {
    const pipeline = new ValidationPipeline();
    const result = pipeline.validate('true');
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('json_parse');
    }
  });

  it('handles WDL with duplicate step IDs', () => {
    const pipeline = new ValidationPipeline();
    const wdl = {
      version: '1',
      id: 'dup-test',
      name: 'Dup Test',
      trigger: { type: 'manual' },
      steps: [
        { id: 'alpha', type: 'api_call', api: 'svc.action' },
        { id: 'alpha', type: 'api_call', api: 'svc.other' },
      ],
    };
    const result = pipeline.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('schema_validate');
      expect(result.errors.some((e) => e.message.includes('duplicated'))).toBe(true);
    }
  });

  it('handles WDL missing the steps array entirely', () => {
    const pipeline = new ValidationPipeline();
    const wdl = {
      version: '1',
      id: 'no-steps',
      name: 'No Steps',
      trigger: { type: 'manual' },
    };
    const result = pipeline.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('schema_validate');
    }
  });

  it('handles WDL with empty steps array', () => {
    const pipeline = new ValidationPipeline();
    const wdl = {
      version: '1',
      id: 'empty-steps',
      name: 'Empty Steps',
      trigger: { type: 'manual' },
      steps: [],
    };
    const result = pipeline.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('schema_validate');
    }
  });

  it('handles permission-heavy workflow with missing permissions', () => {
    const registry = new ApiRegistry({
      'svc.read': {
        description: 'Read',
        permission: 'data:read',
        riskLevel: 'normal',
        input: { type: 'object' },
        output: { type: 'object' },
        handler: noop,
      },
      'svc.write': {
        description: 'Write',
        permission: 'data:write',
        riskLevel: 'sensitive',
        input: { type: 'object' },
        output: { type: 'object' },
        handler: noop,
      },
      'svc.delete': {
        description: 'Delete',
        permission: 'data:delete',
        riskLevel: 'critical',
        input: { type: 'object' },
        output: { type: 'object' },
        handler: noop,
      },
    });

    const pipeline = new ValidationPipeline({
      apiRegistry: registry,
      strictPermissions: true,
    });

    const wdl = {
      version: '1',
      id: 'perm-test',
      name: 'Permission Test',
      trigger: { type: 'manual' },
      permissions: ['data:read'], // missing data:write and data:delete
      steps: [
        { id: 'read', type: 'api_call', api: 'svc.read' },
        { id: 'write', type: 'api_call', api: 'svc.write', depends_on: ['read'] },
        { id: 'delete', type: 'api_call', api: 'svc.delete', depends_on: ['write'] },
      ],
    };

    const result = pipeline.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('permission_check');
      expect(result.errors.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('skips permission check when strictPermissions is false', () => {
    const registry = new ApiRegistry({
      'svc.action': {
        description: 'Action',
        permission: 'action:exec',
        riskLevel: 'normal',
        input: { type: 'object' },
        output: { type: 'object' },
        handler: noop,
      },
    });

    const pipeline = new ValidationPipeline({
      apiRegistry: registry,
      strictPermissions: false,
    });

    const wdl = {
      version: '1',
      id: 'no-perms',
      name: 'No Perms Listed',
      trigger: { type: 'manual' },
      steps: [{ id: 'do-it', type: 'api_call', api: 'svc.action' }],
    };

    const result = pipeline.validate(JSON.stringify(wdl));
    // Should pass since strictPermissions is off
    expect(result.valid).toBe(true);
  });

  it('handles WDL with invalid condition target references', () => {
    const pipeline = new ValidationPipeline();
    const wdl = {
      version: '1',
      id: 'bad-cond',
      name: 'Bad Condition',
      trigger: { type: 'manual' },
      steps: [
        {
          id: 'check',
          type: 'condition',
          condition: '{{ trigger.value == true }}',
          if_true: 'nonexistent-step',
          if_false: 'also-nonexistent',
        },
      ],
    };

    const result = pipeline.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('dag_check');
    }
  });
});
