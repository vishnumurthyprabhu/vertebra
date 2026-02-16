/**
 * LLM prompt regression tests — vertebra-4th.8
 *
 * Comprehensive regression tests exercising the full LLM pipeline with
 * deterministic mocked adapter responses. Tests cover:
 *
 * - Known NL inputs mapped to expected WDL outputs (end-to-end regression)
 * - Mock LLM responses for deterministic testing
 * - Edge cases: ambiguous descriptions, impossible workflows, permission-heavy workflows
 * - Full pipeline: NL -> Phase 1 -> Phase 2 -> validation
 * - Error paths: invalid LLM output, adapter errors, partial/malformed responses
 */

import { describe, it, expect } from 'vitest';
import {
  LLMAdapter,
  LLMError,
  LLMTimeoutError,
  LLMRateLimitError,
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
 * Each call to `complete()` shifts the next response from the queue.
 */
class MockLLMAdapter extends LLMAdapter {
  readonly #responses: Array<LLMResponse | Error>;
  readonly calls: LLMMessage[][] = [];

  constructor(responses: Array<LLMResponse | Error>) {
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
    if (next instanceof Error) {
      throw next;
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
// Shared helpers and fixtures
// ---------------------------------------------------------------------------

const noop = async () => ({});

/** Build an ApiRegistry from a set of API specs. */
function buildRegistry(
  apis: Record<
    string,
    { description: string; permission: string; riskLevel: string }
  >,
): ApiRegistry {
  const defs: Record<string, any> = {};
  for (const [name, spec] of Object.entries(apis)) {
    defs[name] = {
      ...spec,
      input: { type: 'object' },
      output: { type: 'object' },
      handler: noop,
    };
  }
  return new ApiRegistry(defs);
}

// ---------------------------------------------------------------------------
// Regression WDL fixtures: known NL inputs -> expected WDL JSON outputs
// ---------------------------------------------------------------------------

/**
 * Fixture: Welcome email on signup.
 * A simple 1-step workflow triggered by a user signup event.
 */
const WELCOME_EMAIL_WDL = {
  version: '1' as const,
  id: 'welcome-email-on-signup',
  name: 'Welcome email on signup',
  trigger: { type: 'event' as const, event: 'auth.user_created' },
  permissions: ['email:send'],
  integrations: ['email'],
  steps: [
    {
      id: 'send-welcome',
      name: 'Send welcome email',
      type: 'api_call' as const,
      api: 'email.send',
      input: {
        to: '{{ trigger.user.email }}',
        subject: 'Welcome!',
        body: 'Welcome to our platform, {{ trigger.user.name }}!',
      },
      output: { send_result: '$.messageId' },
    },
  ],
};

/**
 * Fixture: Slack + email notification on signup with conditional.
 * A 3-step workflow: send slack message, check VIP status, optionally send email.
 */
const SIGNUP_NOTIFY_CONDITIONAL_WDL = {
  version: '1' as const,
  id: 'signup-notification-with-vip-check',
  name: 'Signup notification with VIP check',
  trigger: { type: 'event' as const, event: 'auth.user_created' },
  permissions: ['chat:write', 'email:send'],
  integrations: ['slack', 'email'],
  steps: [
    {
      id: 'slack-notify',
      name: 'Post signup notification to Slack',
      type: 'api_call' as const,
      api: 'slack.postMessage',
      input: {
        channel: '#signups',
        text: 'New user: {{ trigger.user.email }}',
      },
      output: { slack_result: '$.ts' },
    },
    {
      id: 'check-vip',
      name: 'Check if user is VIP',
      type: 'condition' as const,
      depends_on: ['slack-notify'],
      condition: "{{ trigger.user.plan == 'enterprise' }}",
      if_true: 'send-vip-email',
    },
    {
      id: 'send-vip-email',
      name: 'Send VIP welcome email',
      type: 'api_call' as const,
      api: 'email.send',
      depends_on: ['check-vip'],
      input: {
        to: '{{ trigger.user.email }}',
        subject: 'Welcome, VIP!',
        body: 'You have been enrolled in our VIP program.',
      },
      output: { email_result: '$.messageId' },
    },
  ],
};

/**
 * Fixture: Multi-step data pipeline.
 * Linear 3-step data fetch -> transform -> store.
 */
const DATA_PIPELINE_WDL = {
  version: '1' as const,
  id: 'daily-data-pipeline',
  name: 'Daily data pipeline',
  trigger: { type: 'schedule' as const, cron: '0 2 * * *' },
  permissions: ['data:read', 'data:write'],
  integrations: ['analytics', 'storage'],
  steps: [
    {
      id: 'fetch-data',
      name: 'Fetch daily data from analytics',
      type: 'api_call' as const,
      api: 'analytics.getDailyReport',
      output: { report: '$.data' },
    },
    {
      id: 'transform-data',
      name: 'Transform raw data',
      type: 'api_call' as const,
      api: 'analytics.transform',
      depends_on: ['fetch-data'],
      input: { raw: '{{ fetch-data.report }}' },
      output: { transformed: '$.result' },
    },
    {
      id: 'store-result',
      name: 'Store transformed data',
      type: 'api_call' as const,
      api: 'storage.save',
      depends_on: ['transform-data'],
      input: { data: '{{ transform-data.transformed }}' },
      output: { saved: '$.id' },
    },
  ],
};

/**
 * Fixture: Permission-heavy workflow that uses multiple critical APIs.
 */
const PERMISSION_HEAVY_WDL = {
  version: '1' as const,
  id: 'admin-data-cleanup',
  name: 'Admin data cleanup',
  trigger: { type: 'manual' as const },
  permissions: ['data:read', 'data:write', 'data:delete', 'audit:write'],
  integrations: ['database', 'audit'],
  steps: [
    {
      id: 'read-stale',
      name: 'Read stale records',
      type: 'api_call' as const,
      api: 'database.query',
      input: { query: 'SELECT * FROM records WHERE stale = true' },
      output: { records: '$.rows' },
    },
    {
      id: 'archive-records',
      name: 'Archive stale records',
      type: 'api_call' as const,
      api: 'database.archive',
      depends_on: ['read-stale'],
      input: { records: '{{ read-stale.records }}' },
      output: { archived_count: '$.count' },
    },
    {
      id: 'delete-originals',
      name: 'Delete original stale records',
      type: 'api_call' as const,
      api: 'database.delete',
      depends_on: ['archive-records'],
      input: { records: '{{ read-stale.records }}' },
      output: { deleted_count: '$.count' },
    },
    {
      id: 'log-audit',
      name: 'Log cleanup to audit trail',
      type: 'api_call' as const,
      api: 'audit.log',
      depends_on: ['delete-originals'],
      input: {
        action: 'data_cleanup',
        archived: '{{ archive-records.archived_count }}',
        deleted: '{{ delete-originals.deleted_count }}',
      },
      output: { audit_id: '$.id' },
    },
  ],
};

// Context fixtures matching the WDL fixtures above.

const WELCOME_EMAIL_CONTEXT: PromptContext = {
  apis: [
    {
      name: 'email.send',
      description: 'Send an email',
      permission: 'email:send',
      riskLevel: 'critical',
    },
  ],
  triggers: [
    {
      name: 'auth.user_created',
      description: 'Fires when a new user signs up',
    },
  ],
  integrations: ['email', 'auth'],
};

const MULTI_SERVICE_CONTEXT: PromptContext = {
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

const DATA_PIPELINE_CONTEXT: PromptContext = {
  apis: [
    {
      name: 'analytics.getDailyReport',
      description: 'Fetch daily report',
      permission: 'data:read',
      riskLevel: 'normal',
    },
    {
      name: 'analytics.transform',
      description: 'Transform raw data',
      permission: 'data:read',
      riskLevel: 'normal',
    },
    {
      name: 'storage.save',
      description: 'Save data to storage',
      permission: 'data:write',
      riskLevel: 'sensitive',
    },
  ],
  triggers: [],
  integrations: ['analytics', 'storage'],
};

const PERMISSION_HEAVY_CONTEXT: PromptContext = {
  apis: [
    {
      name: 'database.query',
      description: 'Query the database',
      permission: 'data:read',
      riskLevel: 'normal',
    },
    {
      name: 'database.archive',
      description: 'Archive database records',
      permission: 'data:write',
      riskLevel: 'sensitive',
    },
    {
      name: 'database.delete',
      description: 'Delete database records',
      permission: 'data:delete',
      riskLevel: 'critical',
    },
    {
      name: 'audit.log',
      description: 'Write to audit trail',
      permission: 'audit:write',
      riskLevel: 'normal',
    },
  ],
  triggers: [],
  integrations: ['database', 'audit'],
};

// ===========================================================================
// 1. Known NL -> WDL regression mappings (end-to-end with mock adapter)
// ===========================================================================

describe('NL -> WDL regression mappings (end-to-end)', () => {
  it('simple welcome email workflow: NL -> Phase1 -> Phase2 -> valid WDL', async () => {
    const phase1Description = `**Workflow name:** Welcome email on signup
**Trigger:** auth.user_created -- fires when a new user signs up.
**Steps:**
1. Call \`email.send\` to send a welcome email to the new user.
**APIs used:**
- email.send (permission: email:send)
**Integrations needed:**
- email
**Permissions required:**
- email:send -- Send emails on behalf of the user (critical)`;

    const wdlString = JSON.stringify(WELCOME_EMAIL_WDL);

    const adapter = new MockLLMAdapter([
      { content: phase1Description },
      { content: wdlString },
    ]);
    const llm = new LLMPipeline({ adapter });

    // Phase 1
    const description = await llm.generateDescription(
      'When a new user signs up, send them a welcome email',
      WELCOME_EMAIL_CONTEXT,
    );
    expect(description).toBe(phase1Description);

    // Phase 2
    const wdlOutput = await llm.generateWorkflow(description, {
      ...WELCOME_EMAIL_CONTEXT,
      wdlSchema: '{}',
    });

    // Validate the output
    const registry = buildRegistry({
      'email.send': {
        description: 'Send an email',
        permission: 'email:send',
        riskLevel: 'critical',
      },
    });
    const validator = new ValidationPipeline({
      apiRegistry: registry,
      availableIntegrations: ['email'],
    });
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.definition.id).toBe('welcome-email-on-signup');
      expect(result.definition.steps).toHaveLength(1);
      expect(result.definition.steps[0]!.id).toBe('send-welcome');
      expect(result.definition.trigger).toEqual({
        type: 'event',
        event: 'auth.user_created',
      });
      expect(result.definition.permissions).toContain('email:send');
    }

    // Verify adapter received correct message structure
    expect(adapter.calls).toHaveLength(2);
    // Phase 1: system + user messages
    expect(adapter.calls[0]![0]!.role).toBe('system');
    expect(adapter.calls[0]![1]!.role).toBe('user');
    expect(adapter.calls[0]![1]!.content).toContain(
      'When a new user signs up, send them a welcome email',
    );
    // Phase 2: system + user messages
    expect(adapter.calls[1]![0]!.role).toBe('system');
    expect(adapter.calls[1]![1]!.role).toBe('user');
    expect(adapter.calls[1]![1]!.content).toContain(phase1Description);
  });

  it('conditional signup notification: NL -> Phase1 -> Phase2 -> valid WDL', async () => {
    const phase1Desc = `**Workflow name:** Signup notification with VIP check
**Trigger:** auth.user_created
**Steps:**
1. Post signup notification to Slack via \`slack.postMessage\`.
2. **If** user plan is enterprise: send VIP welcome email via \`email.send\`.
**APIs used:**
- slack.postMessage (permission: chat:write)
- email.send (permission: email:send)
**Integrations needed:**
- slack
- email
**Permissions required:**
- chat:write (normal)
- email:send (critical)`;

    const wdlString = JSON.stringify(SIGNUP_NOTIFY_CONDITIONAL_WDL);
    const adapter = new MockLLMAdapter([
      { content: phase1Desc },
      { content: wdlString },
    ]);
    const llm = new LLMPipeline({ adapter });

    const description = await llm.generateDescription(
      'When a user signs up, post to Slack. If they are on an enterprise plan, also send a VIP welcome email.',
      MULTI_SERVICE_CONTEXT,
    );
    const wdlOutput = await llm.generateWorkflow(description, {
      ...MULTI_SERVICE_CONTEXT,
      wdlSchema: '{}',
    });

    const registry = buildRegistry({
      'slack.postMessage': {
        description: 'Post message',
        permission: 'chat:write',
        riskLevel: 'normal',
      },
      'email.send': {
        description: 'Send email',
        permission: 'email:send',
        riskLevel: 'critical',
      },
    });
    const validator = new ValidationPipeline({
      apiRegistry: registry,
      availableIntegrations: ['slack', 'email'],
    });
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.definition.steps).toHaveLength(3);
      // Verify condition step exists
      const condStep = result.definition.steps.find(
        (s) => s.type === 'condition',
      );
      expect(condStep).toBeDefined();
      expect(condStep!.id).toBe('check-vip');
      // Verify permissions
      expect(result.definition.permissions).toContain('chat:write');
      expect(result.definition.permissions).toContain('email:send');
    }
  });

  it('linear data pipeline: schedule-triggered multi-step workflow', async () => {
    const phase1Desc = `**Workflow name:** Daily data pipeline
**Trigger:** schedule.cron -- runs daily at 02:00 UTC.
**Steps:**
1. Call \`analytics.getDailyReport\` to fetch daily data.
2. Call \`analytics.transform\` on the raw data.
3. Call \`storage.save\` to persist the transformed result.`;

    const wdlString = JSON.stringify(DATA_PIPELINE_WDL);
    const adapter = new MockLLMAdapter([
      { content: phase1Desc },
      { content: wdlString },
    ]);
    const llm = new LLMPipeline({ adapter });

    const description = await llm.generateDescription(
      'Every day at 2 AM, fetch analytics, transform data, and save it to storage',
      DATA_PIPELINE_CONTEXT,
    );
    const wdlOutput = await llm.generateWorkflow(description, {
      ...DATA_PIPELINE_CONTEXT,
      wdlSchema: '{}',
    });

    const registry = buildRegistry({
      'analytics.getDailyReport': {
        description: 'Fetch daily report',
        permission: 'data:read',
        riskLevel: 'normal',
      },
      'analytics.transform': {
        description: 'Transform data',
        permission: 'data:read',
        riskLevel: 'normal',
      },
      'storage.save': {
        description: 'Save data',
        permission: 'data:write',
        riskLevel: 'sensitive',
      },
    });
    const validator = new ValidationPipeline({
      apiRegistry: registry,
      availableIntegrations: ['analytics', 'storage'],
    });
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.definition.trigger.type).toBe('schedule');
      expect(result.definition.steps).toHaveLength(3);
      // Verify linear dependency chain
      expect(result.definition.steps[0]!.depends_on).toBeUndefined();
      expect(result.definition.steps[1]!.depends_on).toEqual(['fetch-data']);
      expect(result.definition.steps[2]!.depends_on).toEqual([
        'transform-data',
      ]);
    }
  });

  it('permission-heavy admin cleanup: 4-step workflow with all permission levels', async () => {
    const phase1Desc = `**Workflow name:** Admin data cleanup
**Trigger:** manual
**Steps:**
1. Query stale records. 2. Archive them. 3. Delete originals. 4. Log to audit.`;

    const wdlString = JSON.stringify(PERMISSION_HEAVY_WDL);
    const adapter = new MockLLMAdapter([
      { content: phase1Desc },
      { content: wdlString },
    ]);
    const llm = new LLMPipeline({ adapter });

    const description = await llm.generateDescription(
      'Manually trigger: read stale database records, archive them, delete originals, log to audit trail',
      PERMISSION_HEAVY_CONTEXT,
    );
    const wdlOutput = await llm.generateWorkflow(description, {
      ...PERMISSION_HEAVY_CONTEXT,
      wdlSchema: '{}',
    });

    const registry = buildRegistry({
      'database.query': {
        description: 'Query',
        permission: 'data:read',
        riskLevel: 'normal',
      },
      'database.archive': {
        description: 'Archive',
        permission: 'data:write',
        riskLevel: 'sensitive',
      },
      'database.delete': {
        description: 'Delete',
        permission: 'data:delete',
        riskLevel: 'critical',
      },
      'audit.log': {
        description: 'Audit log',
        permission: 'audit:write',
        riskLevel: 'normal',
      },
    });
    const validator = new ValidationPipeline({
      apiRegistry: registry,
      availableIntegrations: ['database', 'audit'],
      strictPermissions: true,
    });
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.definition.permissions).toHaveLength(4);
      expect(result.definition.permissions).toContain('data:read');
      expect(result.definition.permissions).toContain('data:write');
      expect(result.definition.permissions).toContain('data:delete');
      expect(result.definition.permissions).toContain('audit:write');
      expect(result.definition.steps).toHaveLength(4);
    }
  });
});

// ===========================================================================
// 2. Edge cases: ambiguous descriptions
// ===========================================================================

describe('Edge cases: ambiguous and unusual NL inputs', () => {
  it('empty NL input still produces a valid prompt structure', async () => {
    const adapter = new MockLLMAdapter([{ content: 'I need more information.' }]);
    const llm = new LLMPipeline({ adapter });

    const result = await llm.generateDescription('', WELCOME_EMAIL_CONTEXT);
    expect(result).toBe('I need more information.');

    // Verify the user message was still constructed properly
    const userMsg = adapter.calls[0]![1]!;
    expect(userMsg.role).toBe('user');
    // The user request section should still exist, even if empty
    expect(userMsg.content).toContain('User request');
  });

  it('very long NL input is passed through to the adapter', async () => {
    const longInput = 'do stuff '.repeat(5000); // ~45,000 chars
    const adapter = new MockLLMAdapter([{ content: 'description' }]);
    const llm = new LLMPipeline({ adapter });

    await llm.generateDescription(longInput, WELCOME_EMAIL_CONTEXT);

    const userMsg = adapter.calls[0]![1]!.content;
    expect(userMsg).toContain(longInput);
  });

  it('NL input with special characters and unicode is preserved in prompt', async () => {
    const specialInput =
      'When a user with email "test@foo.com" & name <Bob> signs up, send 100% of notifications (emoji: \u{1F680})';
    const adapter = new MockLLMAdapter([{ content: 'description' }]);
    const llm = new LLMPipeline({ adapter });

    await llm.generateDescription(specialInput, WELCOME_EMAIL_CONTEXT);

    const userMsg = adapter.calls[0]![1]!.content;
    expect(userMsg).toContain(specialInput);
  });

  it('context with no APIs and no triggers produces minimal user message', () => {
    const prompt = createNLToDescriptionPrompt();
    const emptyContext: PromptContext = { apis: [], triggers: [] };
    const msg = prompt.buildUserMessage('do something', emptyContext);
    expect(msg).toContain('do something');
    // No API section
    expect(msg).not.toContain('Available APIs');
    // No trigger section
    expect(msg).not.toContain('Available triggers');
  });

  it('context with many APIs lists all of them in the user message', () => {
    const prompt = createNLToDescriptionPrompt();
    const bigContext: PromptContext = {
      apis: Array.from({ length: 50 }, (_, i) => ({
        name: `svc.api${i}`,
        description: `API number ${i}`,
        permission: `perm:api${i}`,
        riskLevel: 'normal',
      })),
      triggers: [{ name: 'svc.event', description: 'An event' }],
    };
    const msg = prompt.buildUserMessage('test', bigContext);
    expect(msg).toContain('svc.api0');
    expect(msg).toContain('svc.api49');
  });
});

// ===========================================================================
// 3. Edge cases: impossible and malformed workflows
// ===========================================================================

describe('Edge cases: impossible workflows (LLM produces invalid WDL)', () => {
  it('LLM returns WDL with non-existent API -- fails at api_check stage', async () => {
    const badWdl = {
      version: '1',
      id: 'bad-api-wf',
      name: 'Bad API workflow',
      trigger: { type: 'manual' },
      steps: [
        {
          id: 'call-ghost',
          type: 'api_call',
          api: 'ghost_service.doesNotExist',
        },
      ],
    };
    const adapter = new MockLLMAdapter([
      { content: JSON.stringify(badWdl) },
    ]);
    const llm = new LLMPipeline({ adapter });

    const wdlOutput = await llm.generateWorkflow('do the impossible', {
      ...WELCOME_EMAIL_CONTEXT,
      wdlSchema: '{}',
    });

    const registry = buildRegistry({
      'email.send': {
        description: 'Send email',
        permission: 'email:send',
        riskLevel: 'critical',
      },
    });
    const validator = new ValidationPipeline({ apiRegistry: registry });
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('api_check');
      expect(result.errors[0]!.message).toContain('ghost_service.doesNotExist');
    }
  });

  it('LLM returns WDL with cyclic dependencies -- fails at dag_check', async () => {
    const cyclicWdl = {
      version: '1',
      id: 'cyclic-wf',
      name: 'Cyclic workflow',
      trigger: { type: 'manual' },
      steps: [
        { id: 'step-a', type: 'api_call', api: 'svc.a', depends_on: ['step-c'] },
        { id: 'step-b', type: 'api_call', api: 'svc.b', depends_on: ['step-a'] },
        { id: 'step-c', type: 'api_call', api: 'svc.c', depends_on: ['step-b'] },
      ],
    };
    const adapter = new MockLLMAdapter([
      { content: JSON.stringify(cyclicWdl) },
    ]);
    const llm = new LLMPipeline({ adapter });

    const wdlOutput = await llm.generateWorkflow('circular task', {
      ...WELCOME_EMAIL_CONTEXT,
      wdlSchema: '{}',
    });

    const validator = new ValidationPipeline();
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('dag_check');
      expect(result.errors[0]!.message).toContain('Cycle');
    }
  });

  it('LLM returns WDL missing required permissions -- fails at permission_check', async () => {
    const wdlMissingPerms = {
      version: '1',
      id: 'no-perms-wf',
      name: 'Missing permissions',
      trigger: { type: 'manual' },
      permissions: [], // Empty -- should list data:read
      steps: [
        { id: 'read', type: 'api_call', api: 'database.query' },
      ],
    };
    const adapter = new MockLLMAdapter([
      { content: JSON.stringify(wdlMissingPerms) },
    ]);
    const llm = new LLMPipeline({ adapter });

    const wdlOutput = await llm.generateWorkflow('read some data', {
      ...PERMISSION_HEAVY_CONTEXT,
      wdlSchema: '{}',
    });

    const registry = buildRegistry({
      'database.query': {
        description: 'Query',
        permission: 'data:read',
        riskLevel: 'normal',
      },
    });
    const validator = new ValidationPipeline({
      apiRegistry: registry,
      strictPermissions: true,
    });
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('permission_check');
      expect(result.errors[0]!.message).toContain('data:read');
    }
  });

  it('LLM returns WDL referencing unavailable integration -- fails at integration_check', async () => {
    const wdlBadIntegration = {
      version: '1',
      id: 'bad-integration-wf',
      name: 'Bad integration',
      trigger: { type: 'manual' },
      integrations: ['salesforce'], // not available
      steps: [
        {
          id: 'call-sf',
          type: 'integration_call',
          integration: 'salesforce',
          action: 'getLeads',
        },
      ],
    };
    const adapter = new MockLLMAdapter([
      { content: JSON.stringify(wdlBadIntegration) },
    ]);
    const llm = new LLMPipeline({ adapter });

    const wdlOutput = await llm.generateWorkflow('get salesforce leads', {
      apis: [],
      triggers: [],
      integrations: ['slack'],
      wdlSchema: '{}',
    });

    const validator = new ValidationPipeline({
      availableIntegrations: ['slack'],
    });
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('integration_check');
      expect(result.errors[0]!.message).toContain('salesforce');
    }
  });

  it('LLM returns WDL with condition targeting nonexistent steps -- fails at dag_check', async () => {
    const wdlBadCond = {
      version: '1',
      id: 'bad-cond-wf',
      name: 'Bad condition',
      trigger: { type: 'manual' },
      steps: [
        {
          id: 'decide',
          type: 'condition',
          condition: '{{ trigger.flag == true }}',
          if_true: 'does-not-exist',
          if_false: 'also-does-not-exist',
        },
      ],
    };
    const adapter = new MockLLMAdapter([
      { content: JSON.stringify(wdlBadCond) },
    ]);
    const llm = new LLMPipeline({ adapter });

    const wdlOutput = await llm.generateWorkflow('conditional', {
      ...WELCOME_EMAIL_CONTEXT,
      wdlSchema: '{}',
    });

    const validator = new ValidationPipeline();
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('dag_check');
    }
  });

  it('LLM returns WDL with duplicate step IDs -- fails at schema_validate', async () => {
    const wdlDupeIds = {
      version: '1',
      id: 'dupe-ids-wf',
      name: 'Duplicate IDs',
      trigger: { type: 'manual' },
      steps: [
        { id: 'same-id', type: 'api_call', api: 'svc.a' },
        { id: 'same-id', type: 'api_call', api: 'svc.b' },
      ],
    };
    const validator = new ValidationPipeline();
    const result = validator.validate(JSON.stringify(wdlDupeIds));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('schema_validate');
      expect(result.errors.some((e) => e.message.includes('duplicated'))).toBe(
        true,
      );
    }
  });

  it('LLM returns WDL with invalid step ID format -- fails at schema_validate', async () => {
    const wdlBadId = {
      version: '1',
      id: 'bad-id-wf',
      name: 'Bad ID',
      trigger: { type: 'manual' },
      steps: [
        { id: 'Step With Spaces!', type: 'api_call', api: 'svc.a' },
      ],
    };
    const validator = new ValidationPipeline();
    const result = validator.validate(JSON.stringify(wdlBadId));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('schema_validate');
      expect(result.errors[0]!.message).toContain('pattern');
    }
  });

  it('LLM returns WDL with empty steps array -- fails at schema_validate', () => {
    const wdlEmpty = {
      version: '1',
      id: 'empty-wf',
      name: 'Empty',
      trigger: { type: 'manual' },
      steps: [],
    };
    const validator = new ValidationPipeline();
    const result = validator.validate(JSON.stringify(wdlEmpty));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('schema_validate');
      expect(result.errors[0]!.message).toContain('at least one step');
    }
  });

  it('LLM returns WDL with invalid trigger type -- fails at schema_validate', () => {
    const wdlBadTrigger = {
      version: '1',
      id: 'bad-trigger-wf',
      name: 'Bad Trigger',
      trigger: { type: 'cron_job' }, // invalid trigger type
      steps: [{ id: 'step-a', type: 'api_call', api: 'svc.a' }],
    };
    const validator = new ValidationPipeline();
    const result = validator.validate(JSON.stringify(wdlBadTrigger));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('schema_validate');
      expect(result.errors[0]!.message).toContain('trigger.type');
    }
  });

  it('LLM returns WDL with invalid version -- fails at schema_validate', () => {
    const wdlBadVersion = {
      version: '2',
      id: 'bad-version-wf',
      name: 'Bad Version',
      trigger: { type: 'manual' },
      steps: [{ id: 'step-a', type: 'api_call', api: 'svc.a' }],
    };
    const validator = new ValidationPipeline();
    const result = validator.validate(JSON.stringify(wdlBadVersion));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('schema_validate');
      expect(result.errors[0]!.message).toContain('version');
    }
  });
});

// ===========================================================================
// 4. Error paths: adapter failures, invalid outputs, partial responses
// ===========================================================================

describe('Error paths: adapter failures and malformed LLM output', () => {
  it('adapter throws LLMTimeoutError -- propagates to caller', async () => {
    const adapter = new MockLLMAdapter([
      new LLMTimeoutError('Request timed out after 30s', 'mock'),
    ]);
    const llm = new LLMPipeline({ adapter });

    await expect(
      llm.generateDescription('test', WELCOME_EMAIL_CONTEXT),
    ).rejects.toThrow(LLMTimeoutError);

    await expect(
      llm.generateDescription('test', WELCOME_EMAIL_CONTEXT),
    ).rejects.toThrow('MockLLMAdapter: no more canned responses');
  });

  it('adapter throws LLMRateLimitError -- propagates with retryAfterMs', async () => {
    const error = new LLMRateLimitError('Rate limited', 'mock', 5000);
    const adapter = new MockLLMAdapter([error]);
    const llm = new LLMPipeline({ adapter });

    try {
      await llm.generateDescription('test', WELCOME_EMAIL_CONTEXT);
      expect.fail('Should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(LLMRateLimitError);
      expect((e as LLMRateLimitError).retryAfterMs).toBe(5000);
      expect((e as LLMRateLimitError).code).toBe('rate_limit');
    }
  });

  it('adapter throws generic LLMError -- propagates with code and provider', async () => {
    const error = new LLMError('Invalid API key', 'auth_error', 'mock');
    const adapter = new MockLLMAdapter([error]);
    const llm = new LLMPipeline({ adapter });

    try {
      await llm.generateDescription('test', WELCOME_EMAIL_CONTEXT);
      expect.fail('Should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(LLMError);
      expect((e as LLMError).code).toBe('auth_error');
      expect((e as LLMError).provider).toBe('mock');
    }
  });

  it('adapter returns empty content -- validation fails at json_parse', async () => {
    const adapter = new MockLLMAdapter([{ content: '' }]);
    const llm = new LLMPipeline({ adapter });

    const wdlOutput = await llm.generateWorkflow('test', {
      ...WELCOME_EMAIL_CONTEXT,
      wdlSchema: '{}',
    });

    const validator = new ValidationPipeline();
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('json_parse');
    }
  });

  it('adapter returns plain text instead of JSON -- validation fails at json_parse', async () => {
    const adapter = new MockLLMAdapter([
      { content: 'I cannot generate a valid workflow for that request.' },
    ]);
    const llm = new LLMPipeline({ adapter });

    const wdlOutput = await llm.generateWorkflow('impossible task', {
      ...WELCOME_EMAIL_CONTEXT,
      wdlSchema: '{}',
    });

    const validator = new ValidationPipeline();
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('json_parse');
    }
  });

  it('adapter returns JSON wrapped in markdown fences -- validation fails at json_parse', async () => {
    const wrappedOutput = '```json\n' + JSON.stringify(WELCOME_EMAIL_WDL) + '\n```';
    const adapter = new MockLLMAdapter([{ content: wrappedOutput }]);
    const llm = new LLMPipeline({ adapter });

    const wdlOutput = await llm.generateWorkflow('send email', {
      ...WELCOME_EMAIL_CONTEXT,
      wdlSchema: '{}',
    });

    // The raw output includes fences, so JSON.parse fails
    const validator = new ValidationPipeline();
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('json_parse');
    }
  });

  it('adapter returns truncated JSON -- validation fails at json_parse', async () => {
    const truncated = JSON.stringify(WELCOME_EMAIL_WDL).slice(0, 50);
    const adapter = new MockLLMAdapter([{ content: truncated }]);
    const llm = new LLMPipeline({ adapter });

    const wdlOutput = await llm.generateWorkflow('test', {
      ...WELCOME_EMAIL_CONTEXT,
      wdlSchema: '{}',
    });

    const validator = new ValidationPipeline();
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('json_parse');
    }
  });

  it('adapter returns valid JSON but not a WDL object (array) -- fails at json_parse', async () => {
    const adapter = new MockLLMAdapter([
      { content: '[{"step": "hello"}]' },
    ]);
    const llm = new LLMPipeline({ adapter });

    const wdlOutput = await llm.generateWorkflow('test', {
      ...WELCOME_EMAIL_CONTEXT,
      wdlSchema: '{}',
    });

    const validator = new ValidationPipeline();
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('json_parse');
      expect(result.errors[0]!.message).toContain('array');
    }
  });

  it('adapter returns partial WDL (missing steps) -- fails at schema_validate', async () => {
    const partialWdl = {
      version: '1',
      id: 'partial-wf',
      name: 'Partial',
      trigger: { type: 'manual' },
      // no steps field
    };
    const adapter = new MockLLMAdapter([
      { content: JSON.stringify(partialWdl) },
    ]);
    const llm = new LLMPipeline({ adapter });

    const wdlOutput = await llm.generateWorkflow('test', {
      ...WELCOME_EMAIL_CONTEXT,
      wdlSchema: '{}',
    });

    const validator = new ValidationPipeline();
    const result = validator.validate(wdlOutput);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('schema_validate');
      expect(result.errors[0]!.message).toContain('steps');
    }
  });

  it('adapter returns WDL with extra unknown fields -- validation still passes', async () => {
    const wdlWithExtras = {
      ...WELCOME_EMAIL_WDL,
      extraField: 'should be ignored',
      metadata: { author: 'test' },
    };
    const registry = buildRegistry({
      'email.send': {
        description: 'Send email',
        permission: 'email:send',
        riskLevel: 'critical',
      },
    });
    const validator = new ValidationPipeline({
      apiRegistry: registry,
      availableIntegrations: ['email'],
    });
    const result = validator.validate(JSON.stringify(wdlWithExtras));
    expect(result.valid).toBe(true);
  });

  it('validateAndThrow provides structured error with stage info', () => {
    const validator = new ValidationPipeline();
    try {
      validator.validateAndThrow('not json at all');
      expect.fail('Should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(ValidationPipelineError);
      const err = e as ValidationPipelineError;
      expect(err.stage).toBe('json_parse');
      expect(err.errors).toHaveLength(1);
      expect(err.message).toContain('json_parse');
    }
  });
});

// ===========================================================================
// 5. Permission-heavy workflow edge cases
// ===========================================================================

describe('Permission-heavy workflow validation', () => {
  const registry = buildRegistry({
    'svc.read': {
      description: 'Read',
      permission: 'data:read',
      riskLevel: 'normal',
    },
    'svc.write': {
      description: 'Write',
      permission: 'data:write',
      riskLevel: 'sensitive',
    },
    'svc.delete': {
      description: 'Delete',
      permission: 'data:delete',
      riskLevel: 'critical',
    },
    'svc.admin': {
      description: 'Admin',
      permission: 'admin:full',
      riskLevel: 'critical',
    },
  });

  it('workflow declaring all required permissions passes strict check', () => {
    const wdl = {
      version: '1',
      id: 'full-perms-wf',
      name: 'Full permissions',
      trigger: { type: 'manual' },
      permissions: ['data:read', 'data:write', 'data:delete', 'admin:full'],
      steps: [
        { id: 'r', type: 'api_call', api: 'svc.read' },
        { id: 'w', type: 'api_call', api: 'svc.write', depends_on: ['r'] },
        { id: 'd', type: 'api_call', api: 'svc.delete', depends_on: ['w'] },
        { id: 'a', type: 'api_call', api: 'svc.admin', depends_on: ['d'] },
      ],
    };
    const validator = new ValidationPipeline({
      apiRegistry: registry,
      strictPermissions: true,
    });
    const result = validator.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(true);
  });

  it('workflow missing one permission out of four fails strict check', () => {
    const wdl = {
      version: '1',
      id: 'partial-perms-wf',
      name: 'Partial permissions',
      trigger: { type: 'manual' },
      permissions: ['data:read', 'data:write', 'data:delete'],
      // Missing admin:full
      steps: [
        { id: 'r', type: 'api_call', api: 'svc.read' },
        { id: 'w', type: 'api_call', api: 'svc.write', depends_on: ['r'] },
        { id: 'd', type: 'api_call', api: 'svc.delete', depends_on: ['w'] },
        { id: 'a', type: 'api_call', api: 'svc.admin', depends_on: ['d'] },
      ],
    };
    const validator = new ValidationPipeline({
      apiRegistry: registry,
      strictPermissions: true,
    });
    const result = validator.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('permission_check');
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]!.message).toContain('admin:full');
    }
  });

  it('workflow missing multiple permissions reports all missing in errors', () => {
    const wdl = {
      version: '1',
      id: 'no-perms-wf',
      name: 'No permissions',
      trigger: { type: 'manual' },
      permissions: [],
      steps: [
        { id: 'r', type: 'api_call', api: 'svc.read' },
        { id: 'w', type: 'api_call', api: 'svc.write', depends_on: ['r'] },
        { id: 'd', type: 'api_call', api: 'svc.delete', depends_on: ['w'] },
      ],
    };
    const validator = new ValidationPipeline({
      apiRegistry: registry,
      strictPermissions: true,
    });
    const result = validator.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('permission_check');
      expect(result.errors).toHaveLength(3);
      const msgs = result.errors.map((e) => e.message).join(' ');
      expect(msgs).toContain('data:read');
      expect(msgs).toContain('data:write');
      expect(msgs).toContain('data:delete');
    }
  });

  it('same workflow passes when strictPermissions is false', () => {
    const wdl = {
      version: '1',
      id: 'no-perms-wf',
      name: 'No permissions',
      trigger: { type: 'manual' },
      steps: [
        { id: 'r', type: 'api_call', api: 'svc.read' },
        { id: 'w', type: 'api_call', api: 'svc.write', depends_on: ['r'] },
      ],
    };
    const validator = new ValidationPipeline({
      apiRegistry: registry,
      strictPermissions: false,
    });
    const result = validator.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(true);
  });
});

// ===========================================================================
// 6. Template expression validation in LLM output
// ===========================================================================

describe('Template expression validation in generated WDL', () => {
  it('valid forward-referencing template expressions pass', () => {
    const wdl = {
      version: '1',
      id: 'template-ok-wf',
      name: 'Template OK',
      trigger: { type: 'event', event: 'test.event' },
      steps: [
        {
          id: 'step-a',
          type: 'api_call',
          api: 'svc.a',
          input: { val: '{{ trigger.data.field }}' },
          output: { result: '$.data' },
        },
        {
          id: 'step-b',
          type: 'api_call',
          api: 'svc.b',
          depends_on: ['step-a'],
          input: { prev: '{{ step-a.result }}' },
          output: { out: '$.out' },
        },
      ],
    };
    const validator = new ValidationPipeline();
    const result = validator.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(true);
  });

  it('template referencing a later step fails at template_check', () => {
    const wdl = {
      version: '1',
      id: 'bad-template-wf',
      name: 'Bad Template',
      trigger: { type: 'manual' },
      steps: [
        {
          id: 'step-a',
          type: 'api_call',
          api: 'svc.a',
          input: { val: '{{ step-b.result }}' }, // step-b comes after
          output: { out: '$.data' },
        },
        {
          id: 'step-b',
          type: 'api_call',
          api: 'svc.b',
          depends_on: ['step-a'],
          output: { result: '$.data' },
        },
      ],
    };
    const validator = new ValidationPipeline();
    const result = validator.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('template_check');
      expect(result.errors[0]!.message).toContain('step-b');
    }
  });

  it('template referencing unknown step fails at template_check', () => {
    const wdl = {
      version: '1',
      id: 'unknown-ref-wf',
      name: 'Unknown Ref',
      trigger: { type: 'manual' },
      steps: [
        {
          id: 'step-a',
          type: 'api_call',
          api: 'svc.a',
          input: { val: '{{ nonexistent.output }}' },
        },
      ],
    };
    const validator = new ValidationPipeline();
    const result = validator.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('template_check');
      expect(result.errors[0]!.message).toContain('nonexistent');
    }
  });

  it('template referencing undeclared output variable fails at template_check', () => {
    const wdl = {
      version: '1',
      id: 'bad-output-ref-wf',
      name: 'Bad Output Ref',
      trigger: { type: 'manual' },
      steps: [
        {
          id: 'step-a',
          type: 'api_call',
          api: 'svc.a',
          output: { actual_output: '$.data' },
        },
        {
          id: 'step-b',
          type: 'api_call',
          api: 'svc.b',
          depends_on: ['step-a'],
          input: { val: '{{ step-a.wrong_name }}' },
        },
      ],
    };
    const validator = new ValidationPipeline();
    const result = validator.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.stage).toBe('template_check');
      expect(result.errors[0]!.message).toContain('wrong_name');
      expect(result.errors[0]!.message).toContain('actual_output');
    }
  });

  it('trigger.* and env.* template references are always valid', () => {
    const wdl = {
      version: '1',
      id: 'trigger-env-wf',
      name: 'Trigger Env',
      trigger: { type: 'event', event: 'test.event' },
      steps: [
        {
          id: 'step-a',
          type: 'api_call',
          api: 'svc.a',
          input: {
            from_trigger: '{{ trigger.data.deep.nested.field }}',
            from_env: '{{ env.API_KEY }}',
          },
        },
      ],
    };
    const validator = new ValidationPipeline();
    const result = validator.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(true);
  });
});

// ===========================================================================
// 7. Phase 2 prompt construction regression
// ===========================================================================

describe('Phase 2 prompt construction regression', () => {
  it('WDL prompt includes all context sections when fully populated', () => {
    const prompt = createDescriptionToWDLPrompt();
    const msg = prompt.buildUserMessage('A structured description here', {
      apis: [
        {
          name: 'svc.action',
          description: 'Do action',
          permission: 'action:exec',
          riskLevel: 'sensitive',
        },
      ],
      triggers: [{ name: 'svc.event', description: 'Event fired' }],
      integrations: ['svc'],
      wdlSchema: '{"type":"object","properties":{}}',
    });

    expect(msg).toContain('Structured workflow description');
    expect(msg).toContain('A structured description here');
    expect(msg).toContain('WDL v1 schema');
    expect(msg).toContain('{"type":"object","properties":{}}');
    expect(msg).toContain('Available APIs');
    expect(msg).toContain('svc.action');
    expect(msg).toContain('action:exec');
    expect(msg).toContain('sensitive');
    expect(msg).toContain('Available triggers');
    expect(msg).toContain('svc.event');
    expect(msg).toContain('Available integrations');
    expect(msg).toContain('svc');
  });

  it('WDL system prompt contains all critical instruction sections', () => {
    const prompt = createDescriptionToWDLPrompt();
    // Must contain structural rules
    expect(prompt.system).toContain('CRITICAL RULES');
    expect(prompt.system).toContain('valid JSON only');
    expect(prompt.system).toContain('WDL v1');
    // Must contain step ID rules
    expect(prompt.system).toContain('Step IDs');
    expect(prompt.system).toContain('lowercase');
    // Must contain dependency rules
    expect(prompt.system).toContain('depends_on');
    // Must contain condition branching rules
    expect(prompt.system).toContain('Conditional branching');
    expect(prompt.system).toContain('if_true');
    expect(prompt.system).toContain('if_false');
    // Must contain template expression rules
    expect(prompt.system).toContain('Template expressions');
    expect(prompt.system).toContain('{{ trigger.');
    expect(prompt.system).toContain('{{ steps.');
    // Must contain permission and integration rules
    expect(prompt.system).toContain('permissions');
    expect(prompt.system).toContain('integrations');
  });

  it('Phase 1 system prompt contains all required output sections', () => {
    const prompt = createNLToDescriptionPrompt();
    expect(prompt.system).toContain('Workflow name');
    expect(prompt.system).toContain('Trigger');
    expect(prompt.system).toContain('Steps');
    expect(prompt.system).toContain('APIs used');
    expect(prompt.system).toContain('Integrations needed');
    expect(prompt.system).toContain('Permissions required');
    // Contains rules about grounding in available APIs
    expect(prompt.system).toContain('Only');
    expect(prompt.system).toContain('available');
    // Contains few-shot examples
    expect(prompt.system).toContain('Example 1');
    expect(prompt.system).toContain('Example 2');
    expect(prompt.system).toContain('Example 3');
  });
});

// ===========================================================================
// 8. Default options forwarded to adapter
// ===========================================================================

describe('LLMPipeline defaultOptions forwarding', () => {
  it('default options are passed to the adapter on each call', async () => {
    let capturedOptions: LLMAdapterOptions | undefined;

    class OptionCapturingAdapter extends LLMAdapter {
      get name() {
        return 'option-capturing';
      }
      async complete(
        _messages: LLMMessage[],
        options?: LLMAdapterOptions,
      ): Promise<LLMResponse> {
        capturedOptions = options;
        return { content: 'ok' };
      }
      async *stream(): AsyncIterable<LLMStreamChunk> {
        yield { content: '', done: true };
      }
    }

    const adapter = new OptionCapturingAdapter();
    const llm = new LLMPipeline({
      adapter,
      defaultOptions: { temperature: 0.2, maxTokens: 4096, timeout: 30000 },
    });

    await llm.generateDescription('test', WELCOME_EMAIL_CONTEXT);

    expect(capturedOptions).toBeDefined();
    expect(capturedOptions!.temperature).toBe(0.2);
    expect(capturedOptions!.maxTokens).toBe(4096);
    expect(capturedOptions!.timeout).toBe(30000);
  });
});

// ===========================================================================
// 9. Multiple sequential pipeline calls with mock queue
// ===========================================================================

describe('Multiple sequential pipeline calls exhaust mock queue', () => {
  it('three calls consume three responses in order', async () => {
    const adapter = new MockLLMAdapter([
      { content: 'first' },
      { content: 'second' },
      { content: 'third' },
    ]);
    const llm = new LLMPipeline({ adapter });

    const r1 = await llm.generateDescription('q1', WELCOME_EMAIL_CONTEXT);
    const r2 = await llm.generateDescription('q2', WELCOME_EMAIL_CONTEXT);
    const r3 = await llm.generateDescription('q3', WELCOME_EMAIL_CONTEXT);

    expect(r1).toBe('first');
    expect(r2).toBe('second');
    expect(r3).toBe('third');

    // Fourth call should fail -- queue exhausted
    await expect(
      llm.generateDescription('q4', WELCOME_EMAIL_CONTEXT),
    ).rejects.toThrow('no more canned responses');
  });

  it('call tracking records all message histories', async () => {
    const adapter = new MockLLMAdapter([
      { content: 'a' },
      { content: 'b' },
    ]);
    const llm = new LLMPipeline({ adapter });

    await llm.generateDescription('input-one', WELCOME_EMAIL_CONTEXT);
    await llm.generateDescription('input-two', WELCOME_EMAIL_CONTEXT);

    expect(adapter.calls).toHaveLength(2);
    expect(adapter.calls[0]![1]!.content).toContain('input-one');
    expect(adapter.calls[1]![1]!.content).toContain('input-two');
  });
});

// ===========================================================================
// 10. Workflow with wait steps and integration_call steps
// ===========================================================================

describe('Advanced step types in generated WDL', () => {
  it('workflow with wait step passes validation', () => {
    const wdl = {
      version: '1',
      id: 'wait-workflow',
      name: 'Wait workflow',
      trigger: { type: 'event', event: 'order.placed' },
      steps: [
        {
          id: 'notify',
          type: 'api_call',
          api: 'svc.notify',
          output: { notified: '$.ok' },
        },
        {
          id: 'wait-for-payment',
          type: 'wait',
          depends_on: ['notify'],
          wait_for_event: 'payment.received',
          timeout_ms: 86400000,
        },
        {
          id: 'fulfill',
          type: 'api_call',
          api: 'svc.fulfill',
          depends_on: ['wait-for-payment'],
        },
      ],
    };
    const validator = new ValidationPipeline();
    const result = validator.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(true);
    if (result.valid) {
      const waitStep = result.definition.steps.find((s) => s.type === 'wait');
      expect(waitStep).toBeDefined();
      expect(waitStep!.id).toBe('wait-for-payment');
    }
  });

  it('workflow with integration_call step referencing declared integration passes', () => {
    const wdl = {
      version: '1',
      id: 'integration-wf',
      name: 'Integration workflow',
      trigger: { type: 'manual' },
      integrations: ['github'],
      steps: [
        {
          id: 'create-issue',
          type: 'integration_call',
          integration: 'github',
          action: 'createIssue',
          input: { title: 'Auto-created issue' },
          output: { issue_id: '$.id' },
        },
      ],
    };
    const validator = new ValidationPipeline({
      availableIntegrations: ['github'],
    });
    const result = validator.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(true);
  });

  it('integration_call step referencing undeclared integration fails', () => {
    const wdl = {
      version: '1',
      id: 'bad-integ-wf',
      name: 'Bad integration call',
      trigger: { type: 'manual' },
      integrations: ['slack'], // does NOT include github
      steps: [
        {
          id: 'create-issue',
          type: 'integration_call',
          integration: 'github',
          action: 'createIssue',
        },
      ],
    };
    const validator = new ValidationPipeline();
    const result = validator.validate(JSON.stringify(wdl));
    expect(result.valid).toBe(false);
    if (!result.valid) {
      // The WDLValidator catches integration_call steps referencing
      // integrations not in the workflow's integrations array
      expect(result.errors[0]!.message).toContain('github');
    }
  });
});
