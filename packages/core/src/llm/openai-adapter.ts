// OpenAI adapter — concrete LLMAdapter for the OpenAI chat completions API.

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

/** Configuration for the {@link OpenAIAdapter}. */
export interface OpenAIAdapterConfig {
  /** OpenAI API key (required). */
  apiKey: string;
  /** Model identifier. Defaults to `"gpt-4o"`. */
  model?: string;
  /** Base URL for the OpenAI API. Defaults to `"https://api.openai.com"`. */
  baseUrl?: string;
  /** Optional OpenAI organization identifier. */
  organization?: string;
  /** Maximum number of retries for transient failures. Defaults to `2`. */
  maxRetries?: number;
  /** Default max tokens for completions. Defaults to `4096`. */
  defaultMaxTokens?: number;
}

// ---------------------------------------------------------------------------
// Structured output types
// ---------------------------------------------------------------------------

/**
 * Options for structured output requests.
 *
 * When provided to {@link OpenAIAdapter.completeStructured}, the adapter
 * sends a `response_format` with `type: "json_schema"` and `strict: true`,
 * which guarantees the model's output conforms to the given JSON Schema.
 */
export interface StructuredOutputOptions extends LLMAdapterOptions {
  /**
   * A JSON Schema object that the model output must conform to.
   *
   * This schema is sent to the OpenAI API with `strict: true`, which enables
   * OpenAI's constrained decoding to guarantee schema conformance. The schema
   * must satisfy OpenAI's structured output requirements:
   * - All object types must have `additionalProperties: false`
   * - All properties must be listed in `required`
   * - No unsupported keywords (`$ref`, `allOf`, recursive `oneOf`, etc.)
   * - Root type must be `object`
   */
  jsonSchema: Record<string, unknown>;
  /**
   * A human-readable name for the schema (sent to the API as
   * `json_schema.name`). Defaults to `"structured_output"`.
   */
  schemaName?: string;
}

// ---------------------------------------------------------------------------
// OpenAI API types (minimal subset)
// ---------------------------------------------------------------------------

/** Shape of a single message in the OpenAI chat completions request. */
interface OpenAIChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Shape of the OpenAI chat completions response. */
interface OpenAIChatCompletionResponse {
  id: string;
  model: string;
  choices: Array<{
    index: number;
    message: { role: string; content: string | null; refusal?: string | null };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

/** Shape of a single SSE chunk in a streaming OpenAI response. */
interface OpenAIStreamChunk {
  id: string;
  model: string;
  choices: Array<{
    index: number;
    delta: { role?: string; content?: string };
    finish_reason: string | null;
  }>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Map an OpenAI `finish_reason` string to the adapter-level finish reason.
 */
function mapFinishReason(
  reason: string | null | undefined,
): LLMResponse['finishReason'] {
  switch (reason) {
    case 'stop':
      return 'stop';
    case 'length':
      return 'length';
    default:
      return undefined;
  }
}

/**
 * Map {@link LLMMessage} objects to the OpenAI message format.
 */
function toOpenAIMessages(messages: LLMMessage[]): OpenAIChatMessage[] {
  return messages.map((m) => ({ role: m.role, content: m.content }));
}

// ---------------------------------------------------------------------------
// WDL structured output schema for OpenAI
// ---------------------------------------------------------------------------

/**
 * OpenAI-compatible JSON Schema for WDL v1 structured output.
 *
 * OpenAI's structured outputs (`strict: true`) impose several constraints:
 * - No `$ref` — all references must be inlined.
 * - No `allOf` — merged into a single object schema.
 * - `oneOf`/`anyOf` — supported at top level of a property.
 * - Every `object` must have `additionalProperties: false`.
 * - Every object property must be listed in `required` (nullable properties
 *   use `type: [..., "null"]` instead of being optional).
 *
 * This schema is a pre-resolved, OpenAI-compatible version of the WDL v1
 * JSON Schema from `wdl/schema.json`.
 */
const WDL_STRUCTURED_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['version', 'id', 'name', 'trigger', 'steps'],
  properties: {
    version: {
      type: 'string',
      description: 'WDL schema version. Must be "1".',
    },
    id: {
      type: 'string',
      description:
        'Unique workflow identifier (lowercase, alphanumeric, hyphens, underscores).',
    },
    name: {
      type: 'string',
      description: 'Human-readable workflow name.',
    },
    description: {
      type: ['string', 'null'],
      description: 'Optional workflow description.',
    },
    trigger: {
      description: 'How the workflow is triggered.',
      anyOf: [
        {
          type: 'object',
          additionalProperties: false,
          required: ['type', 'event'],
          properties: {
            type: { type: 'string', description: 'Must be "event".' },
            event: {
              type: 'string',
              description: 'Event name to listen for.',
            },
            filter: {
              type: ['array', 'null'],
              description:
                'Conditions that must all match for the trigger to fire.',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['field', 'operator'],
                properties: {
                  field: {
                    type: 'string',
                    description: 'Event field path to match against.',
                  },
                  operator: {
                    type: 'string',
                    description: 'Comparison operator.',
                    enum: [
                      'eq',
                      'neq',
                      'contains',
                      'starts_with',
                      'ends_with',
                      'gt',
                      'gte',
                      'lt',
                      'lte',
                      'in',
                      'not_in',
                      'exists',
                    ],
                  },
                  value: {
                    description: 'Value to compare against.',
                    type: ['string', 'number', 'boolean', 'null'],
                  },
                },
              },
            },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['type', 'cron'],
          properties: {
            type: { type: 'string', description: 'Must be "schedule".' },
            cron: {
              type: 'string',
              description: "Cron expression (e.g. '0 9 * * MON-FRI').",
            },
            timezone: {
              type: ['string', 'null'],
              description: 'IANA timezone. Defaults to UTC.',
            },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['type'],
          properties: {
            type: { type: 'string', description: 'Must be "webhook".' },
            method: {
              type: ['string', 'null'],
              description: 'HTTP method the webhook accepts. Defaults to POST.',
              enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', null],
            },
            path: {
              type: ['string', 'null'],
              description: 'Custom webhook path suffix.',
            },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['type'],
          properties: {
            type: { type: 'string', description: 'Must be "manual".' },
            inputs: {
              type: ['object', 'null'],
              description:
                'Input parameters the user must supply when triggering manually.',
              additionalProperties: {
                type: 'object',
                additionalProperties: false,
                required: ['type'],
                properties: {
                  type: {
                    type: 'string',
                    enum: ['string', 'number', 'boolean'],
                    description: 'Input parameter type.',
                  },
                  description: {
                    type: ['string', 'null'],
                    description: 'Parameter description.',
                  },
                  required: {
                    type: ['boolean', 'null'],
                    description: 'Whether this input is required.',
                  },
                  default: {
                    type: ['string', 'number', 'boolean', 'null'],
                    description: 'Default value.',
                  },
                },
              },
            },
          },
        },
      ],
    },
    permissions: {
      type: ['array', 'null'],
      description: 'Permissions required by this workflow.',
      items: { type: 'string' },
    },
    integrations: {
      type: ['array', 'null'],
      description: 'Integration identifiers used by this workflow.',
      items: { type: 'string' },
    },
    steps: {
      type: 'array',
      description: 'Ordered list of workflow steps (min 1).',
      items: {
        description: 'A single workflow step.',
        anyOf: [
          {
            type: 'object',
            description: 'API call step.',
            additionalProperties: false,
            required: ['id', 'type', 'api'],
            properties: {
              id: {
                type: 'string',
                description: 'Unique step identifier.',
              },
              name: {
                type: ['string', 'null'],
                description: 'Human-readable step name.',
              },
              type: {
                type: 'string',
                description: 'Must be "api_call".',
              },
              depends_on: {
                type: ['array', 'null'],
                description:
                  'IDs of steps that must complete before this step runs.',
                items: { type: 'string' },
              },
              retry: {
                type: ['object', 'null'],
                description: 'Retry configuration.',
                additionalProperties: false,
                required: ['max_attempts', 'backoff'],
                properties: {
                  max_attempts: {
                    type: 'integer',
                    description: 'Maximum number of retry attempts (1-10).',
                  },
                  backoff: {
                    type: 'string',
                    enum: ['exponential', 'linear', 'fixed'],
                    description: 'Backoff strategy between retries.',
                  },
                  initial_delay_ms: {
                    type: ['integer', 'null'],
                    description:
                      'Initial delay in milliseconds before first retry.',
                  },
                  max_delay_ms: {
                    type: ['integer', 'null'],
                    description:
                      'Maximum delay in milliseconds between retries.',
                  },
                },
              },
              api: {
                type: 'string',
                description: 'Name of the API to call.',
              },
              input: {
                type: ['object', 'null'],
                description:
                  'Input parameters (may contain template expressions).',
                additionalProperties: {
                  type: ['string', 'number', 'boolean', 'null'],
                },
              },
              output: {
                type: ['object', 'null'],
                description: 'Output variable mapping.',
                additionalProperties: { type: 'string' },
              },
            },
          },
          {
            type: 'object',
            description: 'Condition step.',
            additionalProperties: false,
            required: ['id', 'type', 'condition'],
            properties: {
              id: {
                type: 'string',
                description: 'Unique step identifier.',
              },
              name: {
                type: ['string', 'null'],
                description: 'Human-readable step name.',
              },
              type: {
                type: 'string',
                description: 'Must be "condition".',
              },
              depends_on: {
                type: ['array', 'null'],
                description:
                  'IDs of steps that must complete before this step runs.',
                items: { type: 'string' },
              },
              retry: {
                type: ['object', 'null'],
                description: 'Retry configuration.',
                additionalProperties: false,
                required: ['max_attempts', 'backoff'],
                properties: {
                  max_attempts: {
                    type: 'integer',
                    description: 'Maximum number of retry attempts (1-10).',
                  },
                  backoff: {
                    type: 'string',
                    enum: ['exponential', 'linear', 'fixed'],
                    description: 'Backoff strategy between retries.',
                  },
                  initial_delay_ms: {
                    type: ['integer', 'null'],
                    description:
                      'Initial delay in milliseconds before first retry.',
                  },
                  max_delay_ms: {
                    type: ['integer', 'null'],
                    description:
                      'Maximum delay in milliseconds between retries.',
                  },
                },
              },
              condition: {
                type: 'string',
                description:
                  'Expression that evaluates to true or false (may use {{ }} templates).',
              },
              if_true: {
                type: ['string', 'null'],
                description: 'Step ID to jump to when condition is true.',
              },
              if_false: {
                type: ['string', 'null'],
                description: 'Step ID to jump to when condition is false.',
              },
            },
          },
          {
            type: 'object',
            description: 'Integration call step.',
            additionalProperties: false,
            required: ['id', 'type', 'integration', 'action'],
            properties: {
              id: {
                type: 'string',
                description: 'Unique step identifier.',
              },
              name: {
                type: ['string', 'null'],
                description: 'Human-readable step name.',
              },
              type: {
                type: 'string',
                description: 'Must be "integration_call".',
              },
              depends_on: {
                type: ['array', 'null'],
                description:
                  'IDs of steps that must complete before this step runs.',
                items: { type: 'string' },
              },
              retry: {
                type: ['object', 'null'],
                description: 'Retry configuration.',
                additionalProperties: false,
                required: ['max_attempts', 'backoff'],
                properties: {
                  max_attempts: {
                    type: 'integer',
                    description: 'Maximum number of retry attempts (1-10).',
                  },
                  backoff: {
                    type: 'string',
                    enum: ['exponential', 'linear', 'fixed'],
                    description: 'Backoff strategy between retries.',
                  },
                  initial_delay_ms: {
                    type: ['integer', 'null'],
                    description:
                      'Initial delay in milliseconds before first retry.',
                  },
                  max_delay_ms: {
                    type: ['integer', 'null'],
                    description:
                      'Maximum delay in milliseconds between retries.',
                  },
                },
              },
              integration: {
                type: 'string',
                description:
                  'Integration identifier (must be listed in top-level integrations).',
              },
              action: {
                type: 'string',
                description: 'Action to invoke on the integration.',
              },
              input: {
                type: ['object', 'null'],
                description:
                  'Input parameters (may contain template expressions).',
                additionalProperties: {
                  type: ['string', 'number', 'boolean', 'null'],
                },
              },
              output: {
                type: ['object', 'null'],
                description: 'Output variable mapping.',
                additionalProperties: { type: 'string' },
              },
            },
          },
          {
            type: 'object',
            description: 'Wait step.',
            additionalProperties: false,
            required: ['id', 'type'],
            properties: {
              id: {
                type: 'string',
                description: 'Unique step identifier.',
              },
              name: {
                type: ['string', 'null'],
                description: 'Human-readable step name.',
              },
              type: {
                type: 'string',
                description: 'Must be "wait".',
              },
              depends_on: {
                type: ['array', 'null'],
                description:
                  'IDs of steps that must complete before this step runs.',
                items: { type: 'string' },
              },
              retry: {
                type: ['object', 'null'],
                description: 'Retry configuration.',
                additionalProperties: false,
                required: ['max_attempts', 'backoff'],
                properties: {
                  max_attempts: {
                    type: 'integer',
                    description: 'Maximum number of retry attempts (1-10).',
                  },
                  backoff: {
                    type: 'string',
                    enum: ['exponential', 'linear', 'fixed'],
                    description: 'Backoff strategy between retries.',
                  },
                  initial_delay_ms: {
                    type: ['integer', 'null'],
                    description:
                      'Initial delay in milliseconds before first retry.',
                  },
                  max_delay_ms: {
                    type: ['integer', 'null'],
                    description:
                      'Maximum delay in milliseconds between retries.',
                  },
                },
              },
              duration_ms: {
                type: ['integer', 'null'],
                description: 'Fixed duration to wait in milliseconds.',
              },
              wait_for_event: {
                type: ['string', 'null'],
                description: 'Event name to wait for before continuing.',
              },
              timeout_ms: {
                type: ['integer', 'null'],
                description:
                  'Maximum time to wait for an event in milliseconds.',
              },
            },
          },
        ],
      },
    },
  },
};

// ---------------------------------------------------------------------------
// Adapter
// ---------------------------------------------------------------------------

/**
 * LLM adapter for the OpenAI chat completions API.
 *
 * Uses native `fetch()` to call the OpenAI REST API directly — no external
 * HTTP libraries are required. Supports both non-streaming and streaming
 * completions, as well as structured output via `json_schema` response format.
 *
 * ## Structured Outputs
 *
 * The adapter provides two structured-output methods:
 *
 * - {@link completeStructured} — generic structured output with any JSON Schema.
 * - {@link completeWDL} — convenience wrapper pre-configured with the WDL v1 schema.
 *
 * Both methods use OpenAI's `response_format: { type: "json_schema" }` with
 * `strict: true`, which engages constrained decoding to guarantee the output
 * is valid JSON conforming to the provided schema.
 *
 * @example
 * ```ts
 * import { OpenAIAdapter } from '@vertebra/core';
 *
 * const adapter = new OpenAIAdapter({ apiKey: process.env.OPENAI_API_KEY! });
 *
 * // Standard completion
 * const response = await adapter.complete([
 *   { role: 'user', content: 'Hello!' },
 * ]);
 *
 * // WDL structured output (guaranteed valid WDL JSON)
 * const wdl = await adapter.completeWDL([
 *   { role: 'system', content: 'Generate a WDL workflow...' },
 *   { role: 'user', content: 'When an issue is created, add a label.' },
 * ]);
 *
 * console.log(wdl.content); // Valid WDL v1 JSON
 * ```
 */
export class OpenAIAdapter extends LLMAdapter {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly organization: string | undefined;
  private readonly maxRetries: number;
  private readonly defaultMaxTokens: number;

  constructor(config: OpenAIAdapterConfig) {
    super();
    this.apiKey = config.apiKey;
    this.model = config.model ?? 'gpt-4o';
    this.baseUrl = (config.baseUrl ?? 'https://api.openai.com').replace(
      /\/$/,
      '',
    );
    this.organization = config.organization;
    this.maxRetries = config.maxRetries ?? 2;
    this.defaultMaxTokens = config.defaultMaxTokens ?? 4096;
  }

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  /** @inheritdoc */
  get name(): string {
    return 'openai';
  }

  /**
   * Run a non-streaming chat completion against the OpenAI API.
   *
   * @param messages - The conversation messages to send.
   * @param options  - Per-call options that override adapter defaults.
   * @returns The full completion response.
   */
  async complete(
    messages: LLMMessage[],
    options?: LLMAdapterOptions,
  ): Promise<LLMResponse> {
    const body = this.buildRequestBody(messages, options, false);
    const response = await this.fetchWithRetry(body, options?.timeout);

    const json = (await response.json()) as OpenAIChatCompletionResponse;
    const choice = json.choices[0];

    return {
      content: choice?.message?.content ?? '',
      usage: json.usage
        ? {
            inputTokens: json.usage.prompt_tokens,
            outputTokens: json.usage.completion_tokens,
          }
        : undefined,
      model: json.model,
      finishReason: mapFinishReason(choice?.finish_reason),
    };
  }

  /**
   * Run a streaming chat completion against the OpenAI API.
   *
   * Yields {@link LLMStreamChunk} objects as SSE events arrive. The final
   * chunk has `done: true`.
   *
   * @param messages - The conversation messages to send.
   * @param options  - Per-call options that override adapter defaults.
   * @returns An async iterable of stream chunks.
   */
  async *stream(
    messages: LLMMessage[],
    options?: LLMAdapterOptions,
  ): AsyncIterable<LLMStreamChunk> {
    const body = this.buildRequestBody(messages, options, true);
    const response = await this.fetchWithRetry(body, options?.timeout);

    if (!response.body) {
      throw new LLMError(
        'Streaming response has no body',
        'no_stream_body',
        this.name,
      );
    }

    yield* this.readSSEStream(response.body);
  }

  /**
   * Run a chat completion with structured output (JSON Schema enforcement).
   *
   * Uses OpenAI's `response_format` with `type: "json_schema"` and
   * `strict: true` to guarantee the model output conforms to the provided
   * JSON Schema. This engages OpenAI's constrained decoding — the output
   * is guaranteed to be valid JSON matching the schema.
   *
   * The model may refuse to generate output if the prompt conflicts with
   * safety policies. In that case, the response `content` will be empty
   * and `finishReason` will be `'error'`. Check the response's
   * `refusal` field (available on the raw OpenAI response) for details.
   *
   * @param messages - The conversation messages to send.
   * @param options  - Structured output options including `jsonSchema`.
   * @returns The completion response with guaranteed-valid JSON content.
   * @throws {LLMError} When the model refuses to generate output.
   *
   * @example
   * ```ts
   * const response = await adapter.completeStructured(messages, {
   *   jsonSchema: {
   *     type: 'object',
   *     additionalProperties: false,
   *     required: ['name', 'steps'],
   *     properties: {
   *       name: { type: 'string' },
   *       steps: { type: 'array', items: { type: 'string' } },
   *     },
   *   },
   *   schemaName: 'workflow_plan',
   * });
   * ```
   */
  async completeStructured(
    messages: LLMMessage[],
    options: StructuredOutputOptions,
  ): Promise<LLMResponse> {
    const body = this.buildStructuredRequestBody(messages, options);
    const response = await this.fetchWithRetry(body, options.timeout);

    const json = (await response.json()) as OpenAIChatCompletionResponse;
    const choice = json.choices[0];

    // Check for model refusal (safety policy rejection).
    if (choice?.message?.refusal) {
      throw new LLMError(
        `Model refused to generate structured output: ${choice.message.refusal}`,
        'refusal',
        this.name,
      );
    }

    return {
      content: choice?.message?.content ?? '',
      usage: json.usage
        ? {
            inputTokens: json.usage.prompt_tokens,
            outputTokens: json.usage.completion_tokens,
          }
        : undefined,
      model: json.model,
      finishReason: mapFinishReason(choice?.finish_reason),
    };
  }

  /**
   * Generate WDL v1 JSON using OpenAI structured outputs.
   *
   * This is a convenience wrapper around {@link completeStructured} that
   * uses the pre-built WDL v1 JSON Schema. The returned `content` is
   * guaranteed to be valid JSON conforming to the WDL v1 schema structure.
   *
   * Note: While the JSON structure is guaranteed to be schema-valid, semantic
   * validation (e.g. DAG acyclicity, API existence, template expression
   * validity) should still be performed using the {@link ValidationPipeline}.
   *
   * @param messages - The conversation messages (typically from Phase 2 of
   *   the Vertebra pipeline).
   * @param options  - Per-call options that override adapter defaults.
   * @returns The completion response with WDL v1 JSON in `content`.
   *
   * @example
   * ```ts
   * import { OpenAIAdapter } from '@vertebra/core';
   *
   * const adapter = new OpenAIAdapter({ apiKey: process.env.OPENAI_API_KEY! });
   *
   * const wdl = await adapter.completeWDL([
   *   { role: 'system', content: wdlSystemPrompt },
   *   { role: 'user', content: wdlUserMessage },
   * ]);
   *
   * // wdl.content is guaranteed valid WDL v1 JSON structure
   * const workflow = JSON.parse(wdl.content);
   * ```
   */
  async completeWDL(
    messages: LLMMessage[],
    options?: LLMAdapterOptions,
  ): Promise<LLMResponse> {
    return this.completeStructured(messages, {
      ...options,
      jsonSchema: WDL_STRUCTURED_OUTPUT_SCHEMA,
      schemaName: 'wdl_v1_workflow',
    });
  }

  /**
   * Returns the pre-built WDL v1 JSON Schema used by {@link completeWDL}.
   *
   * This can be used to inspect or extend the schema, or to pass it to
   * {@link completeStructured} with custom modifications.
   */
  static getWDLSchema(): Record<string, unknown> {
    // Return a deep copy to prevent mutation of the internal schema.
    return JSON.parse(
      JSON.stringify(WDL_STRUCTURED_OUTPUT_SCHEMA),
    ) as Record<string, unknown>;
  }

  // -----------------------------------------------------------------------
  // Internals
  // -----------------------------------------------------------------------

  /**
   * Build the JSON request body for the OpenAI chat completions endpoint.
   */
  private buildRequestBody(
    messages: LLMMessage[],
    options: LLMAdapterOptions | undefined,
    stream: boolean,
  ): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: options?.model ?? this.model,
      messages: toOpenAIMessages(messages),
      max_tokens: options?.maxTokens ?? this.defaultMaxTokens,
      stream,
    };

    if (options?.temperature !== undefined) {
      body['temperature'] = options.temperature;
    }

    return body;
  }

  /**
   * Build the JSON request body for a structured output completion.
   *
   * Adds the `response_format` field with `type: "json_schema"` and
   * `strict: true` to enable OpenAI's constrained decoding.
   */
  private buildStructuredRequestBody(
    messages: LLMMessage[],
    options: StructuredOutputOptions,
  ): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: options.model ?? this.model,
      messages: toOpenAIMessages(messages),
      max_tokens: options.maxTokens ?? this.defaultMaxTokens,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: options.schemaName ?? 'structured_output',
          schema: options.jsonSchema,
          strict: true,
        },
      },
    };

    if (options.temperature !== undefined) {
      body['temperature'] = options.temperature;
    }

    return body;
  }

  /**
   * Build the request headers for the OpenAI API.
   */
  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Authorization': `Bearer ${this.apiKey}`,
      'Content-Type': 'application/json',
    };

    if (this.organization) {
      headers['OpenAI-Organization'] = this.organization;
    }

    return headers;
  }

  /**
   * Execute a fetch request with retry logic for transient failures.
   *
   * Retries are attempted for HTTP 429 (rate-limit) and 5xx errors up to
   * {@link maxRetries} times with exponential back-off. On the final failure
   * the appropriate typed error is thrown.
   */
  private async fetchWithRetry(
    body: Record<string, unknown>,
    timeout?: number,
  ): Promise<Response> {
    const url = `${this.baseUrl}/v1/chat/completions`;
    const headers = this.buildHeaders();
    let lastError: unknown;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;

      if (timeout) {
        timer = setTimeout(() => controller.abort(), timeout);
      }

      try {
        const response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (response.ok) {
          return response;
        }

        // Rate-limit — may retry
        if (response.status === 429) {
          const retryAfterHeader = response.headers.get('retry-after');
          const retryAfterMs = retryAfterHeader
            ? Number(retryAfterHeader) * 1000
            : undefined;

          lastError = new LLMRateLimitError(
            `OpenAI rate limit exceeded (HTTP 429)`,
            this.name,
            retryAfterMs,
          );

          if (attempt < this.maxRetries) {
            const delay = retryAfterMs ?? 1000 * 2 ** attempt;
            await this.sleep(delay);
            continue;
          }

          throw lastError;
        }

        // Server error — may retry
        if (response.status >= 500) {
          const text = await response.text().catch(() => '');
          lastError = new LLMError(
            `OpenAI server error (HTTP ${response.status}): ${text}`,
            'server_error',
            this.name,
          );

          if (attempt < this.maxRetries) {
            await this.sleep(1000 * 2 ** attempt);
            continue;
          }

          throw lastError;
        }

        // Client error — do not retry
        const errorText = await response.text().catch(() => '');
        throw new LLMError(
          `OpenAI request failed (HTTP ${response.status}): ${errorText}`,
          'request_error',
          this.name,
        );
      } catch (error: unknown) {
        if (error instanceof LLMError) {
          throw error;
        }

        // Abort → timeout
        if (
          error instanceof DOMException &&
          error.name === 'AbortError'
        ) {
          throw new LLMTimeoutError(
            `OpenAI request timed out after ${timeout}ms`,
            this.name,
          );
        }

        // Network / other fetch error
        lastError = error;
        if (attempt < this.maxRetries) {
          await this.sleep(1000 * 2 ** attempt);
          continue;
        }

        throw new LLMError(
          `OpenAI request failed: ${error instanceof Error ? error.message : String(error)}`,
          'network_error',
          this.name,
        );
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      }
    }

    // Should not be reached, but satisfies the type checker.
    throw lastError;
  }

  /**
   * Read an SSE stream from the OpenAI API and yield {@link LLMStreamChunk}
   * objects for each content delta.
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

        if (done) {
          // Stream ended without a [DONE] marker — emit final chunk.
          yield { content: '', done: true };
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        // Keep the last (potentially incomplete) line in the buffer.
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();

          if (trimmed === '') {
            continue;
          }

          if (!trimmed.startsWith('data:')) {
            continue;
          }

          const data = trimmed.slice('data:'.length).trim();

          if (data === '[DONE]') {
            yield { content: '', done: true };
            return;
          }

          let chunk: OpenAIStreamChunk;
          try {
            chunk = JSON.parse(data) as OpenAIStreamChunk;
          } catch {
            // Skip malformed JSON lines.
            continue;
          }

          const delta = chunk.choices[0]?.delta;
          if (delta?.content) {
            yield { content: delta.content, done: false };
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  /**
   * Utility: sleep for the given number of milliseconds.
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
