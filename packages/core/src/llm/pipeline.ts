// LLM pipeline — orchestrates prompt construction and LLM calls.

import type {
  LLMAdapter,
  LLMAdapterOptions,
  LLMStreamChunk,
} from './adapter.js';
import type { PromptContext } from './prompts.js';
import {
  createNLToDescriptionPrompt,
  createDescriptionToWDLPrompt,
} from './prompts.js';

// ---------------------------------------------------------------------------
// Pipeline configuration
// ---------------------------------------------------------------------------

/** Configuration for creating an {@link LLMPipeline}. */
export interface LLMPipelineConfig {
  /** The LLM adapter to use for completions. */
  adapter: LLMAdapter;
  /** Default options applied to every LLM call (can be overridden per-call). */
  defaultOptions?: LLMAdapterOptions;
}

// ---------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------

/**
 * Orchestrates the two-phase Vertebra LLM pipeline:
 *
 * 1. **Phase 1** — Natural language to structured workflow description.
 * 2. **Phase 2** — Structured description to WDL v1 JSON.
 *
 * Each phase constructs the appropriate prompt (system + user messages) using
 * the factories in `prompts.ts` and delegates the actual LLM call to the
 * provided {@link LLMAdapter}.
 *
 * @example
 * ```ts
 * import { LLMPipeline } from '@vertebra/core';
 *
 * const pipeline = new LLMPipeline({ adapter: myAdapter });
 *
 * const description = await pipeline.generateDescription(
 *   'When a customer signs up, send a welcome email.',
 *   { apis: [...], triggers: [...] },
 * );
 *
 * const wdl = await pipeline.generateWorkflow(description, {
 *   apis: [...],
 *   triggers: [...],
 *   wdlSchema: '{ ... }',
 * });
 * ```
 */
export class LLMPipeline {
  private readonly adapter: LLMAdapter;
  private readonly defaultOptions: LLMAdapterOptions | undefined;

  constructor(config: LLMPipelineConfig) {
    this.adapter = config.adapter;
    this.defaultOptions = config.defaultOptions;
  }

  // -----------------------------------------------------------------------
  // Phase 1 — NL → structured description
  // -----------------------------------------------------------------------

  /**
   * Convert free-form natural language into a structured workflow description.
   *
   * Uses {@link createNLToDescriptionPrompt} to build the system and user
   * messages, then calls {@link LLMAdapter.complete}.
   *
   * @param naturalLanguage - The user's free-form workflow request.
   * @param context - Available APIs, triggers, and integrations.
   * @returns The structured workflow description produced by the LLM.
   */
  async generateDescription(
    naturalLanguage: string,
    context: PromptContext,
  ): Promise<string> {
    const prompt = createNLToDescriptionPrompt();
    const userMessage = prompt.buildUserMessage(naturalLanguage, context);

    const response = await this.adapter.complete(
      [
        { role: 'system', content: prompt.system },
        { role: 'user', content: userMessage },
      ],
      this.defaultOptions,
    );

    return response.content;
  }

  /**
   * Streaming variant of {@link generateDescription}.
   *
   * Returns an async iterable of {@link LLMStreamChunk} objects so callers
   * can display partial results as they arrive.
   *
   * @param naturalLanguage - The user's free-form workflow request.
   * @param context - Available APIs, triggers, and integrations.
   * @returns An async iterable of stream chunks.
   */
  async generateDescriptionStream(
    naturalLanguage: string,
    context: PromptContext,
  ): Promise<AsyncIterable<LLMStreamChunk>> {
    const prompt = createNLToDescriptionPrompt();
    const userMessage = prompt.buildUserMessage(naturalLanguage, context);

    return this.adapter.stream(
      [
        { role: 'system', content: prompt.system },
        { role: 'user', content: userMessage },
      ],
      this.defaultOptions,
    );
  }

  // -----------------------------------------------------------------------
  // Phase 2 — structured description → WDL JSON
  // -----------------------------------------------------------------------

  /**
   * Convert a structured workflow description into WDL v1 JSON.
   *
   * Uses {@link createDescriptionToWDLPrompt} to build the system and user
   * messages, then calls {@link LLMAdapter.complete}.
   *
   * @param description - The Phase 1 structured description.
   * @param context - Available APIs, triggers, integrations, and the WDL schema.
   * @returns The raw WDL JSON string produced by the LLM.
   */
  async generateWorkflow(
    description: string,
    context: PromptContext & { wdlSchema: string },
  ): Promise<string> {
    const prompt = createDescriptionToWDLPrompt();
    const userMessage = prompt.buildUserMessage(description, context);

    const response = await this.adapter.complete(
      [
        { role: 'system', content: prompt.system },
        { role: 'user', content: userMessage },
      ],
      this.defaultOptions,
    );

    return response.content;
  }
}
