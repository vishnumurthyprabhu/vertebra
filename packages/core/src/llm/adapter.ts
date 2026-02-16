// LLM adapter interface — provider-agnostic abstraction for LLM access.

// ---------------------------------------------------------------------------
// Message types
// ---------------------------------------------------------------------------

/** A single message in a chat-style LLM conversation. */
export interface LLMMessage {
  /** The role of the message author. */
  role: 'system' | 'user' | 'assistant';
  /** The text content of the message. */
  content: string;
}

/** The response returned by a non-streaming LLM completion. */
export interface LLMResponse {
  /** The generated text content. */
  content: string;
  /** Token usage statistics (provider-dependent). */
  usage?: { inputTokens: number; outputTokens: number };
  /** The model identifier that produced this response. */
  model?: string;
  /** Why the model stopped generating. */
  finishReason?: 'stop' | 'length' | 'error';
}

/** A single chunk emitted during a streaming LLM completion. */
export interface LLMStreamChunk {
  /** The incremental text content in this chunk. */
  content: string;
  /** Whether this is the final chunk in the stream. */
  done: boolean;
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

/** Options that can be passed to an LLM adapter per-call. */
export interface LLMAdapterOptions {
  /** Override the model to use for this call. */
  model?: string;
  /** Sampling temperature (0–2). Lower values are more deterministic. */
  temperature?: number;
  /** Maximum number of tokens to generate. */
  maxTokens?: number;
  /** Request timeout in milliseconds. */
  timeout?: number;
}

// ---------------------------------------------------------------------------
// Abstract adapter
// ---------------------------------------------------------------------------

/**
 * Provider-agnostic abstract base class for LLM access.
 *
 * Concrete implementations (e.g. OpenAI, Anthropic, local models) extend this
 * class and implement the {@link complete} and {@link stream} methods.
 *
 * @example
 * ```ts
 * class OpenAIAdapter extends LLMAdapter {
 *   get name() { return 'openai'; }
 *   async complete(messages, options) { ... }
 *   async *stream(messages, options) { ... }
 * }
 * ```
 */
export abstract class LLMAdapter {
  /**
   * Run a non-streaming chat completion.
   *
   * @param messages - The conversation messages to send.
   * @param options  - Per-call options that override adapter defaults.
   * @returns The full completion response.
   * @throws {LLMRateLimitError} When the provider returns a rate-limit error.
   * @throws {LLMTimeoutError} When the request exceeds the configured timeout.
   * @throws {LLMError} For any other provider-level error.
   */
  abstract complete(
    messages: LLMMessage[],
    options?: LLMAdapterOptions,
  ): Promise<LLMResponse>;

  /**
   * Run a streaming chat completion.
   *
   * @param messages - The conversation messages to send.
   * @param options  - Per-call options that override adapter defaults.
   * @returns An async iterable of {@link LLMStreamChunk} objects.
   * @throws {LLMRateLimitError} When the provider returns a rate-limit error.
   * @throws {LLMTimeoutError} When the request exceeds the configured timeout.
   * @throws {LLMError} For any other provider-level error.
   */
  abstract stream(
    messages: LLMMessage[],
    options?: LLMAdapterOptions,
  ): AsyncIterable<LLMStreamChunk>;

  /** Human-readable name of the adapter / provider (e.g. "openai"). */
  abstract get name(): string;
}

// ---------------------------------------------------------------------------
// Error classes
// ---------------------------------------------------------------------------

/**
 * General LLM error with a machine-readable code and provider identifier.
 *
 * All LLM-specific errors extend this class so callers can catch a single
 * base type when they don't need fine-grained handling.
 */
export class LLMError extends Error {
  /** A machine-readable error code (e.g. "invalid_request", "auth_error"). */
  readonly code: string;
  /** The provider that raised the error (e.g. "openai", "anthropic"). */
  readonly provider: string;

  constructor(message: string, code: string, provider: string) {
    super(message);
    this.name = 'LLMError';
    this.code = code;
    this.provider = provider;
  }
}

/**
 * Thrown when the LLM provider returns a rate-limit (HTTP 429) response.
 *
 * Callers can inspect {@link retryAfterMs} to implement back-off logic.
 */
export class LLMRateLimitError extends LLMError {
  /** Suggested delay before retrying, in milliseconds. */
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    provider: string,
    retryAfterMs?: number,
  ) {
    super(message, 'rate_limit', provider);
    this.name = 'LLMRateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * Thrown when an LLM request exceeds the configured timeout.
 */
export class LLMTimeoutError extends LLMError {
  constructor(message: string, provider: string) {
    super(message, 'timeout', provider);
    this.name = 'LLMTimeoutError';
  }
}
