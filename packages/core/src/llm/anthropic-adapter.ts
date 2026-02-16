// Anthropic Claude adapter — LLM access via the Anthropic Messages API.
//
// Supports both standard text completions and structured output via tool_use,
// which is used in Phase 2 of the Vertebra pipeline to produce valid WDL JSON.

import {
  LLMAdapter,
  LLMError,
  LLMRateLimitError,
  LLMTimeoutError,
} from './adapter.js';
import type {
  LLMMessage,
  LLMResponse,
  LLMStreamChunk,
  LLMAdapterOptions,
} from './adapter.js';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Configuration for creating an {@link AnthropicAdapter}. */
export interface AnthropicAdapterConfig {
  /** Anthropic API key (starts with `sk-ant-…`). */
  apiKey: string;
  /**
   * Model identifier to use by default.
   * @default 'claude-sonnet-4-5-20250929'
   */
  model?: string;
  /**
   * Base URL for the Anthropic API.
   * @default 'https://api.anthropic.com'
   */
  baseUrl?: string;
  /**
   * Maximum number of automatic retries on transient errors.
   * @default 2
   */
  maxRetries?: number;
  /**
   * Default maximum number of tokens to generate per completion.
   * @default 4096
   */
  defaultMaxTokens?: number;
}

// ---------------------------------------------------------------------------
// Supported models
// ---------------------------------------------------------------------------

/**
 * Known Anthropic Claude model identifiers supported by Vertebra.
 *
 * The adapter does NOT restrict usage to these models — any valid Anthropic
 * model string can be passed via config or per-call options. This list is
 * provided for convenience and documentation.
 */
export const ANTHROPIC_MODELS = {
  /** Claude Sonnet 4.5 — fast, cost-effective, good for Phase 1 generation. */
  CLAUDE_SONNET_4_5: 'claude-sonnet-4-5-20250929',
  /** Claude Opus 4.6 — highest capability, best for complex WDL generation. */
  CLAUDE_OPUS_4_6: 'claude-opus-4-6-20250819',
} as const;

/** Union type of known model identifier strings. */
export type AnthropicModelId =
  (typeof ANTHROPIC_MODELS)[keyof typeof ANTHROPIC_MODELS];

// ---------------------------------------------------------------------------
// Tool use types
// ---------------------------------------------------------------------------

/**
 * A JSON Schema definition for a tool parameter.
 *
 * Must be a valid JSON Schema object — used by the Anthropic API to validate
 * tool inputs and constrain the model's structured output.
 */
export interface ToolInputSchema {
  type: 'object';
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
  [key: string]: unknown;
}

/** Definition of a tool that can be passed to the Anthropic Messages API. */
export interface AnthropicToolDefinition {
  /** Unique tool name (alphanumeric + underscores, max 64 chars). */
  name: string;
  /** Human-readable description of what the tool does. */
  description: string;
  /** JSON Schema defining the tool's input parameters. */
  input_schema: ToolInputSchema;
}

/**
 * Tool choice configuration for the Anthropic Messages API.
 *
 * - `"auto"` — model decides whether to use a tool.
 * - `"any"` — model MUST use one of the provided tools.
 * - `{ type: "tool", name: string }` — model MUST use the specific named tool.
 */
export type AnthropicToolChoice =
  | { type: 'auto' }
  | { type: 'any' }
  | { type: 'tool'; name: string };

/** Options for {@link AnthropicAdapter.completeWithToolUse}. */
export interface ToolUseCompletionOptions extends LLMAdapterOptions {
  /** Tool definitions to provide to the model. */
  tools: AnthropicToolDefinition[];
  /**
   * How the model should choose which tool to use.
   *
   * For Phase 2 WDL generation, use `{ type: "tool", name: "<tool-name>" }`
   * to force the model to produce structured output via the named tool.
   *
   * @default { type: "auto" }
   */
  toolChoice?: AnthropicToolChoice;
}

/** The result of a tool_use completion, containing the structured tool input. */
export interface ToolUseResponse {
  /** The tool that the model chose to invoke. */
  toolName: string;
  /** The unique ID of this tool use block (used for tool_result messages). */
  toolUseId: string;
  /** The structured input the model produced for the tool, as a parsed object. */
  input: Record<string, unknown>;
  /** Token usage statistics. */
  usage?: { inputTokens: number; outputTokens: number };
  /** The model identifier that produced this response. */
  model?: string;
  /** Why the model stopped generating. */
  finishReason?: 'stop' | 'length' | 'tool_use' | 'error';
  /**
   * Any text content blocks the model produced alongside the tool use.
   * This may contain the model's reasoning before invoking the tool.
   */
  textContent?: string;
}

// ---------------------------------------------------------------------------
// Internal Anthropic API types
// ---------------------------------------------------------------------------

/** A single message in the Anthropic Messages API format. */
interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicContentBlock[];
}

/** Content block types in the Anthropic Messages API response. */
interface AnthropicTextBlock {
  type: 'text';
  text: string;
}

interface AnthropicToolUseBlock {
  type: 'tool_use';
  id: string;
  name: string;
  input: Record<string, unknown>;
}

type AnthropicContentBlock = AnthropicTextBlock | AnthropicToolUseBlock;

/** Shape of the Anthropic Messages API response body. */
interface AnthropicResponseBody {
  id: string;
  type: 'message';
  role: 'assistant';
  content: AnthropicContentBlock[];
  model: string;
  stop_reason: 'end_turn' | 'max_tokens' | 'stop_sequence' | 'tool_use' | null;
  usage: {
    input_tokens: number;
    output_tokens: number;
  };
}

/** Shape of an Anthropic API error response. */
interface AnthropicErrorBody {
  type: 'error';
  error: {
    type: string;
    message: string;
  };
}

// ---------------------------------------------------------------------------
// WDL generation tool definition
// ---------------------------------------------------------------------------

/**
 * Pre-built tool definition for Phase 2 WDL generation.
 *
 * When passed to {@link AnthropicAdapter.completeWithToolUse} with
 * `toolChoice: { type: "tool", name: "generate_wdl" }`, this forces the
 * model to produce a structured WDL JSON object as the tool's input.
 *
 * The schema mirrors the WDL v1 specification so that the model is
 * constrained to produce valid WDL structures.
 */
export const WDL_GENERATION_TOOL: AnthropicToolDefinition = {
  name: 'generate_wdl',
  description:
    'Generate a valid WDL (Workflow Definition Language) v1 JSON document ' +
    'from the provided structured workflow description. The output must conform ' +
    'to the WDL v1 schema with all required fields.',
  input_schema: {
    type: 'object',
    properties: {
      version: {
        type: 'string',
        enum: ['1'],
        description: 'WDL schema version. Always "1".',
      },
      id: {
        type: 'string',
        pattern: '^[a-z][a-z0-9_-]*$',
        description:
          'Unique workflow identifier, derived from the workflow name ' +
          '(lowercase, hyphens for spaces, no special characters).',
      },
      name: {
        type: 'string',
        description: 'Human-readable name for the workflow.',
      },
      trigger: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['event', 'schedule', 'webhook', 'manual'],
            description: 'The type of trigger that starts the workflow.',
          },
          event: {
            type: 'string',
            description: 'Event name (when type is "event").',
          },
          cron: {
            type: 'string',
            description: 'Cron expression (when type is "schedule").',
          },
        },
        required: ['type'],
        description: 'The trigger that starts the workflow.',
      },
      permissions: {
        type: 'array',
        items: { type: 'string' },
        description: 'Deduplicated list of all permissions required by the workflow.',
      },
      integrations: {
        type: 'array',
        items: { type: 'string' },
        description: 'Deduplicated list of all integrations used by the workflow.',
      },
      steps: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              pattern: '^[a-z][a-z0-9_-]*$',
              description: 'Unique step identifier.',
            },
            name: {
              type: 'string',
              description: 'Human-readable step name.',
            },
            type: {
              type: 'string',
              enum: ['api_call', 'condition', 'transform', 'wait'],
              description: 'The type of step.',
            },
            api: {
              type: 'string',
              description: 'API endpoint to call (for api_call steps).',
            },
            depends_on: {
              type: 'array',
              items: { type: 'string' },
              description: 'Step IDs this step depends on.',
            },
            input: {
              type: 'object',
              description: 'Input parameters for the step, may contain {{ }} template expressions.',
            },
            output: {
              type: 'object',
              description: 'Output variable mappings using JSON path expressions.',
            },
            condition: {
              type: 'string',
              description: 'Template expression for condition steps.',
            },
            if_true: {
              type: 'string',
              description: 'Step ID to jump to when condition is true.',
            },
            if_false: {
              type: 'string',
              description: 'Step ID to jump to when condition is false.',
            },
          },
          required: ['id', 'name', 'type'],
        },
        description: 'Ordered list of workflow steps.',
      },
    },
    required: ['version', 'id', 'name', 'trigger', 'steps'],
    additionalProperties: false,
  },
};

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

const DEFAULT_MODEL = ANTHROPIC_MODELS.CLAUDE_SONNET_4_5;
const DEFAULT_BASE_URL = 'https://api.anthropic.com';
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_MAX_TOKENS = 4096;
const ANTHROPIC_VERSION = '2023-06-01';
const PROVIDER = 'anthropic';

/**
 * LLM adapter for the Anthropic Messages API (Claude family).
 *
 * Supports both `claude-sonnet-4-5` and `claude-opus-4-6` models. Uses native
 * `fetch()` for HTTP requests and supports streaming via Server-Sent Events.
 *
 * In addition to the standard {@link LLMAdapter} interface, this adapter
 * provides {@link completeWithToolUse} for structured output via Anthropic's
 * tool_use feature. This is the recommended method for Phase 2 WDL generation,
 * as it constrains the model to produce valid JSON conforming to the tool's
 * input schema.
 *
 * @example
 * ```ts
 * import { AnthropicAdapter, WDL_GENERATION_TOOL } from '@vertebra/core';
 *
 * const adapter = new AnthropicAdapter({ apiKey: process.env.ANTHROPIC_API_KEY! });
 *
 * // Standard text completion (Phase 1)
 * const description = await adapter.complete([
 *   { role: 'system', content: 'You are a workflow generator...' },
 *   { role: 'user', content: 'When a customer signs up, send a welcome email.' },
 * ]);
 *
 * // Structured WDL generation via tool_use (Phase 2)
 * const wdlResult = await adapter.completeWithToolUse(
 *   [
 *     { role: 'system', content: 'Generate WDL from this description...' },
 *     { role: 'user', content: description.content },
 *   ],
 *   {
 *     tools: [WDL_GENERATION_TOOL],
 *     toolChoice: { type: 'tool', name: 'generate_wdl' },
 *   },
 * );
 *
 * console.log(JSON.stringify(wdlResult.input, null, 2)); // Valid WDL JSON
 * ```
 */
export class AnthropicAdapter extends LLMAdapter {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly maxRetries: number;
  private readonly defaultMaxTokens: number;

  constructor(config: AnthropicAdapterConfig) {
    super();
    this.apiKey = config.apiKey;
    this.model = config.model ?? DEFAULT_MODEL;
    this.baseUrl = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.maxRetries = config.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.defaultMaxTokens = config.defaultMaxTokens ?? DEFAULT_MAX_TOKENS;
  }

  /** @inheritdoc */
  get name(): string {
    return PROVIDER;
  }

  // -------------------------------------------------------------------------
  // Public API — standard LLMAdapter interface
  // -------------------------------------------------------------------------

  /**
   * Run a non-streaming chat completion against the Anthropic Messages API.
   *
   * For structured WDL output, prefer {@link completeWithToolUse} which uses
   * Anthropic's tool_use feature to constrain the output format.
   *
   * @param messages - The conversation messages to send.
   * @param options  - Per-call options that override adapter defaults.
   * @returns The full completion response.
   */
  async complete(
    messages: LLMMessage[],
    options?: LLMAdapterOptions,
  ): Promise<LLMResponse> {
    const { system, anthropicMessages } = this.mapMessages(messages);
    const model = options?.model ?? this.model;
    const maxTokens = options?.maxTokens ?? this.defaultMaxTokens;

    const body: Record<string, unknown> = {
      model,
      max_tokens: maxTokens,
      messages: anthropicMessages,
    };
    if (system) {
      body.system = system;
    }
    if (options?.temperature !== undefined) {
      body.temperature = options.temperature;
    }

    const response = await this.fetchWithRetry(body, options?.timeout);
    const data = (await response.json()) as AnthropicResponseBody;

    return this.mapResponse(data);
  }

  /**
   * Run a streaming chat completion against the Anthropic Messages API.
   *
   * Yields {@link LLMStreamChunk} objects as the model generates content.
   * The final chunk has `done: true`.
   *
   * @param messages - The conversation messages to send.
   * @param options  - Per-call options that override adapter defaults.
   * @returns An async iterable of stream chunks.
   */
  async *stream(
    messages: LLMMessage[],
    options?: LLMAdapterOptions,
  ): AsyncIterable<LLMStreamChunk> {
    const { system, anthropicMessages } = this.mapMessages(messages);
    const model = options?.model ?? this.model;
    const maxTokens = options?.maxTokens ?? this.defaultMaxTokens;

    const body: Record<string, unknown> = {
      model,
      max_tokens: maxTokens,
      messages: anthropicMessages,
      stream: true,
    };
    if (system) {
      body.system = system;
    }
    if (options?.temperature !== undefined) {
      body.temperature = options.temperature;
    }

    const response = await this.fetchWithRetry(body, options?.timeout);

    if (!response.body) {
      throw new LLMError(
        'Response body is null — streaming is not supported in this environment.',
        'stream_error',
        PROVIDER,
      );
    }

    yield* this.readSSEStream(response.body);
  }

  // -------------------------------------------------------------------------
  // Public API — tool_use for structured output
  // -------------------------------------------------------------------------

  /**
   * Run a completion that uses Anthropic's tool_use feature for structured
   * output.
   *
   * This is the recommended method for Phase 2 WDL generation. By defining
   * a tool with a JSON Schema input, the model is constrained to produce
   * output that conforms to the schema. Using `toolChoice` with
   * `{ type: "tool", name: "<tool-name>" }` forces the model to invoke the
   * specified tool, guaranteeing structured output.
   *
   * @param messages - The conversation messages to send.
   * @param options  - Tool use options including tool definitions and choice.
   * @returns A {@link ToolUseResponse} containing the structured tool input.
   * @throws {LLMError} If the model does not produce a tool_use block.
   *
   * @example
   * ```ts
   * const result = await adapter.completeWithToolUse(messages, {
   *   tools: [WDL_GENERATION_TOOL],
   *   toolChoice: { type: 'tool', name: 'generate_wdl' },
   *   model: 'claude-opus-4-6-20250819',  // use Opus for complex workflows
   * });
   *
   * // result.input is the structured WDL JSON object
   * const wdlJson = JSON.stringify(result.input);
   * ```
   */
  async completeWithToolUse(
    messages: LLMMessage[],
    options: ToolUseCompletionOptions,
  ): Promise<ToolUseResponse> {
    const { system, anthropicMessages } = this.mapMessages(messages);
    const model = options.model ?? this.model;
    const maxTokens = options.maxTokens ?? this.defaultMaxTokens;

    const body: Record<string, unknown> = {
      model,
      max_tokens: maxTokens,
      messages: anthropicMessages,
      tools: options.tools,
    };

    if (system) {
      body.system = system;
    }
    if (options.temperature !== undefined) {
      body.temperature = options.temperature;
    }

    // Apply tool_choice — this is the key to forcing structured output.
    // When set to { type: "tool", name: "generate_wdl" }, the model MUST
    // invoke the named tool, producing structured JSON as its input.
    if (options.toolChoice) {
      body.tool_choice = options.toolChoice;
    }

    const response = await this.fetchWithRetry(body, options.timeout);
    const data = (await response.json()) as AnthropicResponseBody;

    return this.mapToolUseResponse(data);
  }

  /**
   * Convenience method: run Phase 2 WDL generation using the built-in
   * {@link WDL_GENERATION_TOOL} with forced tool choice.
   *
   * This is a high-level wrapper around {@link completeWithToolUse} that
   * pre-configures the tool and tool_choice for WDL generation, returning
   * the WDL JSON as a string ready for validation.
   *
   * @param messages - The conversation messages (system + user) for WDL generation.
   * @param options  - Standard adapter options (model, temperature, etc.).
   * @returns The WDL JSON string produced by the model.
   *
   * @example
   * ```ts
   * const wdlJson = await adapter.generateWDL([
   *   { role: 'system', content: wdlSystemPrompt },
   *   { role: 'user', content: wdlUserMessage },
   * ]);
   *
   * // wdlJson is a valid JSON string ready for ValidationPipeline
   * const result = validationPipeline.validate(wdlJson);
   * ```
   */
  async generateWDL(
    messages: LLMMessage[],
    options?: LLMAdapterOptions,
  ): Promise<string> {
    const toolUseResult = await this.completeWithToolUse(messages, {
      ...options,
      tools: [WDL_GENERATION_TOOL],
      toolChoice: { type: 'tool', name: WDL_GENERATION_TOOL.name },
    });

    return JSON.stringify(toolUseResult.input);
  }

  // -------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------

  /**
   * Separate the system message from the conversation and convert to the
   * Anthropic API format (system messages are a top-level field, not in the
   * messages array).
   */
  private mapMessages(messages: LLMMessage[]): {
    system: string | undefined;
    anthropicMessages: AnthropicMessage[];
  } {
    let system: string | undefined;
    const anthropicMessages: AnthropicMessage[] = [];

    for (const msg of messages) {
      if (msg.role === 'system') {
        // Anthropic expects at most one system prompt — concatenate if multiple.
        system = system ? `${system}\n\n${msg.content}` : msg.content;
      } else {
        anthropicMessages.push({ role: msg.role, content: msg.content });
      }
    }

    return { system, anthropicMessages };
  }

  /** Map an Anthropic response body to the adapter-agnostic {@link LLMResponse}. */
  private mapResponse(data: AnthropicResponseBody): LLMResponse {
    const textBlocks = data.content.filter(
      (block): block is AnthropicTextBlock => block.type === 'text',
    );
    const content = textBlocks.map((b) => b.text).join('');

    return {
      content,
      usage: {
        inputTokens: data.usage.input_tokens,
        outputTokens: data.usage.output_tokens,
      },
      model: data.model,
      finishReason: this.mapFinishReason(data.stop_reason),
    };
  }

  /**
   * Map an Anthropic response body containing tool_use blocks to a
   * {@link ToolUseResponse}.
   *
   * Extracts the first tool_use content block and returns its structured
   * input. Also collects any text blocks for the optional `textContent` field.
   *
   * @throws {LLMError} If no tool_use block is found in the response.
   */
  private mapToolUseResponse(data: AnthropicResponseBody): ToolUseResponse {
    // Collect text blocks (model reasoning before tool invocation)
    const textBlocks = data.content.filter(
      (block): block is AnthropicTextBlock => block.type === 'text',
    );
    const textContent = textBlocks.map((b) => b.text).join('');

    // Find the first tool_use block
    const toolUseBlock = data.content.find(
      (block): block is AnthropicToolUseBlock => block.type === 'tool_use',
    );

    if (!toolUseBlock) {
      throw new LLMError(
        'Expected a tool_use content block in the response but none was found. ' +
          `The model produced ${data.content.length} content block(s) with types: ` +
          `[${data.content.map((b) => b.type).join(', ')}]. ` +
          'Ensure tool_choice is set to force tool usage.',
        'no_tool_use',
        PROVIDER,
      );
    }

    return {
      toolName: toolUseBlock.name,
      toolUseId: toolUseBlock.id,
      input: toolUseBlock.input,
      usage: {
        inputTokens: data.usage.input_tokens,
        outputTokens: data.usage.output_tokens,
      },
      model: data.model,
      finishReason: this.mapToolUseFinishReason(data.stop_reason),
      textContent: textContent || undefined,
    };
  }

  /** Map Anthropic stop_reason to adapter-level finish reason for text responses. */
  private mapFinishReason(
    stopReason: AnthropicResponseBody['stop_reason'],
  ): LLMResponse['finishReason'] {
    switch (stopReason) {
      case 'end_turn':
      case 'stop_sequence':
        return 'stop';
      case 'max_tokens':
        return 'length';
      default:
        return undefined;
    }
  }

  /** Map Anthropic stop_reason to tool use finish reason. */
  private mapToolUseFinishReason(
    stopReason: AnthropicResponseBody['stop_reason'],
  ): ToolUseResponse['finishReason'] {
    switch (stopReason) {
      case 'end_turn':
      case 'stop_sequence':
        return 'stop';
      case 'max_tokens':
        return 'length';
      case 'tool_use':
        return 'tool_use';
      default:
        return undefined;
    }
  }

  /**
   * Execute a fetch request to the Messages API with automatic retry on
   * transient failures and proper error handling.
   *
   * Retries are attempted for HTTP 429 (rate-limit) and 5xx errors up to
   * {@link maxRetries} times with exponential back-off.
   */
  private async fetchWithRetry(
    body: Record<string, unknown>,
    timeout?: number,
  ): Promise<Response> {
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;

      if (timeout) {
        timer = setTimeout(() => controller.abort(), timeout);
      }

      try {
        const response = await fetch(`${this.baseUrl}/v1/messages`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': this.apiKey,
            'anthropic-version': ANTHROPIC_VERSION,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (timer) clearTimeout(timer);

        if (response.ok) {
          return response;
        }

        // Handle rate limiting (429) with exponential back-off.
        if (response.status === 429) {
          const retryAfterHeader = response.headers.get('retry-after');
          const retryAfterMs = retryAfterHeader
            ? parseFloat(retryAfterHeader) * 1000
            : undefined;

          const errorBody = await this.safeReadJson(response);
          const msg =
            errorBody?.error?.message ??
            'Rate limit exceeded. Please retry after the indicated delay.';

          if (attempt < this.maxRetries) {
            const delay = retryAfterMs ?? 1000 * 2 ** attempt;
            await this.sleep(delay);
            lastError = new LLMRateLimitError(msg, PROVIDER, retryAfterMs);
            continue;
          }

          throw new LLMRateLimitError(msg, PROVIDER, retryAfterMs);
        }

        // Handle overloaded (529) — Anthropic-specific, treat as transient.
        if (response.status === 529) {
          const errorBody = await this.safeReadJson(response);
          const msg =
            errorBody?.error?.message ??
            'Anthropic API is temporarily overloaded.';

          if (attempt < this.maxRetries) {
            await this.sleep(1000 * 2 ** attempt);
            lastError = new LLMError(msg, 'overloaded', PROVIDER);
            continue;
          }

          throw new LLMError(msg, 'overloaded', PROVIDER);
        }

        // Handle other HTTP errors.
        const errorBody = await this.safeReadJson(response);
        const msg =
          errorBody?.error?.message ??
          `Anthropic API returned HTTP ${response.status}`;
        const code = errorBody?.error?.type ?? `http_${response.status}`;

        // Retry on 5xx server errors.
        if (response.status >= 500 && attempt < this.maxRetries) {
          await this.sleep(1000 * 2 ** attempt);
          lastError = new LLMError(msg, code, PROVIDER);
          continue;
        }

        throw new LLMError(msg, code, PROVIDER);
      } catch (error: unknown) {
        if (timer) clearTimeout(timer);

        // Re-throw our own typed errors directly.
        if (error instanceof LLMError) {
          throw error;
        }

        // AbortController abort -> timeout.
        if (
          error instanceof DOMException &&
          (error as DOMException).name === 'AbortError'
        ) {
          throw new LLMTimeoutError(
            `Anthropic API request timed out after ${timeout}ms`,
            PROVIDER,
          );
        }

        // Network / fetch errors — retry if allowed.
        if (attempt < this.maxRetries) {
          await this.sleep(1000 * 2 ** attempt);
          lastError = error instanceof Error ? error : new Error(String(error));
          continue;
        }

        const message =
          error instanceof Error ? error.message : String(error);
        throw new LLMError(
          `Anthropic API request failed: ${message}`,
          'network_error',
          PROVIDER,
        );
      }
    }

    // Should not reach here, but satisfy the compiler.
    throw lastError ?? new LLMError('Unknown error', 'unknown', PROVIDER);
  }

  /**
   * Read an SSE stream from the Anthropic API and yield {@link LLMStreamChunk}
   * objects for each `content_block_delta` event.
   */
  private async *readSSEStream(
    body: ReadableStream<Uint8Array>,
  ): AsyncIterable<LLMStreamChunk> {
    const decoder = new TextDecoder();
    const reader = body.getReader();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        // Keep the last incomplete line in the buffer.
        buffer = lines.pop() ?? '';

        let eventType = '';
        for (const line of lines) {
          if (line.startsWith('event: ')) {
            eventType = line.slice(7).trim();
          } else if (line.startsWith('data: ') && eventType) {
            const data = line.slice(6);

            if (eventType === 'content_block_delta') {
              try {
                const parsed = JSON.parse(data) as {
                  type: string;
                  index: number;
                  delta: { type: string; text?: string; partial_json?: string };
                };
                // Handle text deltas (standard text output)
                if (parsed.delta?.text) {
                  yield { content: parsed.delta.text, done: false };
                }
                // Handle input_json_delta (tool_use streaming) — emit the
                // partial JSON so callers can display progress.
                if (parsed.delta?.partial_json) {
                  yield { content: parsed.delta.partial_json, done: false };
                }
              } catch {
                // Skip malformed JSON chunks.
              }
            } else if (eventType === 'message_stop') {
              yield { content: '', done: true };
              return;
            } else if (eventType === 'error') {
              try {
                const parsed = JSON.parse(data) as {
                  type: string;
                  error: { type: string; message: string };
                };
                throw new LLMError(
                  parsed.error?.message ?? 'Stream error from Anthropic API',
                  parsed.error?.type ?? 'stream_error',
                  PROVIDER,
                );
              } catch (err) {
                if (err instanceof LLMError) throw err;
                throw new LLMError(
                  'Unknown stream error from Anthropic API',
                  'stream_error',
                  PROVIDER,
                );
              }
            }

            eventType = '';
          } else if (line.trim() === '') {
            // Empty line resets event type per SSE spec.
            eventType = '';
          }
        }
      }

      // If stream ended without message_stop, emit a final done chunk.
      yield { content: '', done: true };
    } finally {
      reader.releaseLock();
    }
  }

  /** Safely attempt to parse a JSON error body from a response. */
  private async safeReadJson(
    response: Response,
  ): Promise<AnthropicErrorBody | undefined> {
    try {
      return (await response.json()) as AnthropicErrorBody;
    } catch {
      return undefined;
    }
  }

  /** Utility: sleep for the given number of milliseconds. */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
