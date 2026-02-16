// Conversation context — maintains ordered message history for multi-turn
// LLM interactions, enabling iterative workflow refinement.

import type { LLMMessage } from './adapter.js';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Options for creating a {@link ConversationContext}. */
export interface ConversationContextOptions {
  /**
   * Maximum number of messages to retain in history. When exceeded, the
   * oldest non-system messages are dropped. Defaults to 50.
   */
  maxMessages?: number;
}

// ---------------------------------------------------------------------------
// ConversationContext
// ---------------------------------------------------------------------------

/**
 * Maintains an ordered conversation history (`LLMMessage[]`) for multi-turn
 * LLM interactions.
 *
 * Supports adding user, assistant, and system feedback messages, automatic
 * trimming to a configurable maximum length, and forking for what-if
 * refinement branches.
 *
 * @example
 * ```ts
 * const ctx = new ConversationContext({ maxMessages: 20 });
 *
 * ctx.addSystemFeedback('You are a workflow generator.');
 * ctx.addUserMessage('Create a workflow that sends emails on signup.');
 * ctx.addAssistantMessage('**Workflow name:** Welcome Email ...');
 *
 * // Fork for a what-if refinement
 * const branch = ctx.fork();
 * branch.addUserMessage('Actually, also post to Slack.');
 * ```
 */
export class ConversationContext {
  readonly #maxMessages: number;
  #messages: LLMMessage[] = [];

  constructor(options: ConversationContextOptions = {}) {
    this.#maxMessages = options.maxMessages ?? 50;
  }

  // -----------------------------------------------------------------------
  // Accessors
  // -----------------------------------------------------------------------

  /** The number of messages currently in the conversation. */
  get length(): number {
    return this.#messages.length;
  }

  /**
   * Return the full ordered message history.
   *
   * @returns A shallow copy of the internal message array.
   */
  getMessages(): LLMMessage[] {
    return [...this.#messages];
  }

  /**
   * Return the content of the last assistant message, or `undefined` if no
   * assistant message exists in the history.
   */
  getLastAssistantMessage(): string | undefined {
    for (let i = this.#messages.length - 1; i >= 0; i--) {
      const msg = this.#messages[i]!;
      if (msg.role === 'assistant') {
        return msg.content;
      }
    }
    return undefined;
  }

  // -----------------------------------------------------------------------
  // Mutators
  // -----------------------------------------------------------------------

  /**
   * Append a user message to the conversation.
   *
   * @param content - The user's message content.
   */
  addUserMessage(content: string): void {
    this.#push({ role: 'user', content });
  }

  /**
   * Append an assistant message to the conversation.
   *
   * @param content - The assistant's response content.
   */
  addAssistantMessage(content: string): void {
    this.#push({ role: 'assistant', content });
  }

  /**
   * Append a system feedback message to the conversation.
   *
   * System feedback messages use the `'user'` role with a distinguishing
   * prefix so they are compatible with all LLM providers (many providers
   * only allow a single leading system message). The content is prefixed
   * with `[System Feedback]` to differentiate it from normal user messages.
   *
   * @param content - The system feedback content (e.g. validation errors).
   */
  addSystemFeedback(content: string): void {
    this.#push({ role: 'user', content: `[System Feedback] ${content}` });
  }

  /**
   * Reset the conversation, removing all messages.
   */
  clear(): void {
    this.#messages = [];
  }

  // -----------------------------------------------------------------------
  // Branching
  // -----------------------------------------------------------------------

  /**
   * Create an independent copy of this conversation for what-if refinement.
   *
   * The forked context shares the same `maxMessages` setting and starts with
   * a snapshot of the current message history. Subsequent mutations to either
   * the original or the fork do not affect the other.
   *
   * @returns A new {@link ConversationContext} with a copy of the current history.
   */
  fork(): ConversationContext {
    const forked = new ConversationContext({ maxMessages: this.#maxMessages });
    forked.#messages = [...this.#messages];
    return forked;
  }

  // -----------------------------------------------------------------------
  // Internal helpers
  // -----------------------------------------------------------------------

  /**
   * Push a message and trim the history if it exceeds `maxMessages`.
   *
   * Trimming removes the oldest non-system messages first. The very first
   * system message (if present at index 0) is always preserved.
   */
  #push(message: LLMMessage): void {
    this.#messages.push(message);
    this.#trim();
  }

  /**
   * Trim the conversation to `maxMessages` by removing the oldest
   * non-system messages. If the first message is a system message it is
   * always preserved.
   */
  #trim(): void {
    while (this.#messages.length > this.#maxMessages) {
      // Preserve the leading system message (index 0) if present.
      const firstIsSystem =
        this.#messages.length > 0 && this.#messages[0]!.role === 'system';

      if (firstIsSystem && this.#messages.length > 1) {
        // Remove the second message (oldest non-system).
        this.#messages.splice(1, 1);
      } else {
        // Remove the very first message.
        this.#messages.shift();
      }
    }
  }
}
