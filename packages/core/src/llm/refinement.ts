// Workflow refinement session — manages multi-turn conversation context for
// iterative workflow generation and refinement through the two-phase pipeline.

import type { LLMAdapter, LLMAdapterOptions, LLMMessage } from './adapter.js';
import type { PromptContext } from './prompts.js';
import type { LLMPipeline } from './pipeline.js';
import type { PipelineError, ValidationStage } from './validation-pipeline.js';
import { ConversationContext } from './conversation.js';
import {
  createNLToDescriptionPrompt,
  createDescriptionToWDLPrompt,
} from './prompts.js';

// ---------------------------------------------------------------------------
// State machine
// ---------------------------------------------------------------------------

/**
 * The possible states of a {@link WorkflowRefinementSession}.
 *
 * - `idle` — no workflow generation has started.
 * - `describing` — Phase 1 has produced an initial description.
 * - `refining_description` — the description is being iteratively refined.
 * - `generating_wdl` — Phase 2 has produced WDL JSON.
 * - `refining_wdl` — the WDL is being iteratively refined.
 * - `accepted` — the workflow has been accepted by the caller.
 */
export type RefinementSessionState =
  | 'idle'
  | 'describing'
  | 'refining_description'
  | 'generating_wdl'
  | 'refining_wdl'
  | 'accepted';

// ---------------------------------------------------------------------------
// Internal helper to extract adapter from LLMPipeline
// ---------------------------------------------------------------------------

/**
 * Runtime shape of {@link LLMPipeline} — TypeScript `private` fields are
 * accessible at runtime; this interface mirrors the relevant internal fields.
 *
 * @internal
 */
interface LLMPipelineInternals {
  adapter: LLMAdapter;
  defaultOptions?: LLMAdapterOptions;
}

// ---------------------------------------------------------------------------
// WorkflowRefinementSession
// ---------------------------------------------------------------------------

/**
 * Manages a multi-turn conversation for iterative workflow generation.
 *
 * Wraps the two-phase {@link LLMPipeline} with a {@link ConversationContext}
 * so that users can refine their workflow description and WDL output across
 * multiple turns.
 *
 * ## Lifecycle
 *
 * 1. {@link startNewWorkflow} — Phase 1: NL to structured description.
 * 2. {@link refineDescription} — Iterate on the description with feedback.
 * 3. {@link acceptDescription} — Move to Phase 2 and generate WDL JSON.
 * 4. {@link refineWorkflow} — Iterate on the WDL with feedback.
 * 5. {@link handleValidationFailure} — Auto-refine WDL based on validation errors.
 *
 * @example
 * ```ts
 * const session = new WorkflowRefinementSession(pipeline, promptContext);
 *
 * await session.startNewWorkflow('Send welcome email on signup');
 * console.log(session.getCurrentDescription());
 *
 * await session.refineDescription('Also post a message to Slack');
 * console.log(session.getCurrentDescription());
 *
 * const wdl = await session.acceptDescription();
 * console.log(wdl);
 * ```
 */
export class WorkflowRefinementSession {
  readonly #adapter: LLMAdapter;
  readonly #defaultOptions: LLMAdapterOptions | undefined;
  readonly #promptContext: PromptContext;
  readonly #descriptionConversation: ConversationContext;
  readonly #wdlConversation: ConversationContext;

  #state: RefinementSessionState = 'idle';
  #currentDescription: string | undefined;
  #currentWDL: string | undefined;

  /**
   * Create a new refinement session.
   *
   * @param pipeline - The LLM pipeline whose adapter will be used for completions.
   * @param promptContext - Contextual information (APIs, triggers, integrations).
   */
  constructor(pipeline: LLMPipeline, promptContext: PromptContext) {
    // Extract the adapter from the pipeline. TypeScript's `private` keyword
    // is compile-time only; the property exists at runtime.
    const internals = pipeline as unknown as LLMPipelineInternals;
    this.#adapter = internals.adapter;
    this.#defaultOptions = internals.defaultOptions;
    this.#promptContext = promptContext;
    this.#descriptionConversation = new ConversationContext();
    this.#wdlConversation = new ConversationContext();
  }

  // -----------------------------------------------------------------------
  // Accessors
  // -----------------------------------------------------------------------

  /**
   * The current state of the refinement session.
   */
  getState(): RefinementSessionState {
    return this.#state;
  }

  /**
   * The latest structured workflow description, or `undefined` if Phase 1
   * has not been run yet.
   */
  getCurrentDescription(): string | undefined {
    return this.#currentDescription;
  }

  /**
   * The latest WDL JSON string, or `undefined` if Phase 2 has not been run.
   */
  getCurrentWDL(): string | undefined {
    return this.#currentWDL;
  }

  // -----------------------------------------------------------------------
  // Phase 1 — Description
  // -----------------------------------------------------------------------

  /**
   * Start a new workflow by converting natural language to a structured
   * description (Phase 1).
   *
   * Clears any existing conversation history and begins a fresh session.
   *
   * @param naturalLanguage - The user's free-form workflow request.
   * @returns The structured workflow description produced by the LLM.
   * @throws If the session is not in `idle` state. Call {@link reset} first.
   */
  async startNewWorkflow(naturalLanguage: string): Promise<string> {
    if (this.#state !== 'idle') {
      throw new Error(
        `Cannot start a new workflow in state "${this.#state}". Call reset() first.`,
      );
    }

    const prompt = createNLToDescriptionPrompt();
    const userContent = prompt.buildUserMessage(
      naturalLanguage,
      this.#promptContext,
    );

    // Seed the conversation with the system prompt and initial user message.
    this.#descriptionConversation.clear();
    this.#descriptionConversation.addSystemFeedback(prompt.system);
    this.#descriptionConversation.addUserMessage(userContent);

    // Call the LLM with the full conversation.
    const description = await this.#complete(
      this.#descriptionConversation.getMessages(),
    );
    this.#descriptionConversation.addAssistantMessage(description);

    this.#currentDescription = description;
    this.#state = 'describing';

    return description;
  }

  /**
   * Refine the current description by providing additional user feedback.
   *
   * The full conversation history is sent to the LLM so it can produce an
   * updated description that incorporates the feedback.
   *
   * @param feedback - The user's refinement feedback.
   * @returns The updated structured workflow description.
   * @throws If the session is not in `describing` or `refining_description` state.
   */
  async refineDescription(feedback: string): Promise<string> {
    if (this.#state !== 'describing' && this.#state !== 'refining_description') {
      throw new Error(
        `Cannot refine description in state "${this.#state}". ` +
          'Must be in "describing" or "refining_description" state.',
      );
    }

    this.#descriptionConversation.addUserMessage(feedback);

    const description = await this.#complete(
      this.#descriptionConversation.getMessages(),
    );
    this.#descriptionConversation.addAssistantMessage(description);

    this.#currentDescription = description;
    this.#state = 'refining_description';

    return description;
  }

  // -----------------------------------------------------------------------
  // Phase 2 — WDL generation
  // -----------------------------------------------------------------------

  /**
   * Accept the current description and move to Phase 2 (WDL generation).
   *
   * @returns The WDL JSON string produced by the LLM.
   * @throws If there is no current description to accept.
   */
  async acceptDescription(): Promise<string> {
    if (
      this.#state !== 'describing' &&
      this.#state !== 'refining_description'
    ) {
      throw new Error(
        `Cannot accept description in state "${this.#state}". ` +
          'Must be in "describing" or "refining_description" state.',
      );
    }

    if (!this.#currentDescription) {
      throw new Error('No description available to accept.');
    }

    const prompt = createDescriptionToWDLPrompt();
    const userContent = prompt.buildUserMessage(this.#currentDescription, {
      ...this.#promptContext,
      wdlSchema: '{}',
    });

    // Start a fresh WDL conversation.
    this.#wdlConversation.clear();
    this.#wdlConversation.addSystemFeedback(prompt.system);
    this.#wdlConversation.addUserMessage(userContent);

    const wdl = await this.#complete(this.#wdlConversation.getMessages());
    this.#wdlConversation.addAssistantMessage(wdl);

    this.#currentWDL = wdl;
    this.#state = 'generating_wdl';

    return wdl;
  }

  /**
   * Refine the current WDL by providing additional user feedback.
   *
   * The full WDL conversation history is sent to the LLM so it can produce
   * an updated WDL that incorporates the feedback.
   *
   * @param feedback - The user's refinement feedback.
   * @returns The updated WDL JSON string.
   * @throws If the session is not in `generating_wdl` or `refining_wdl` state.
   */
  async refineWorkflow(feedback: string): Promise<string> {
    if (this.#state !== 'generating_wdl' && this.#state !== 'refining_wdl') {
      throw new Error(
        `Cannot refine workflow in state "${this.#state}". ` +
          'Must be in "generating_wdl" or "refining_wdl" state.',
      );
    }

    this.#wdlConversation.addUserMessage(feedback);

    const wdl = await this.#complete(this.#wdlConversation.getMessages());
    this.#wdlConversation.addAssistantMessage(wdl);

    this.#currentWDL = wdl;
    this.#state = 'refining_wdl';

    return wdl;
  }

  /**
   * Handle a validation failure by formatting the errors as feedback and
   * automatically requesting a refined WDL from the LLM.
   *
   * @param errors - The validation errors to feed back to the LLM.
   * @param stage - The validation stage that failed (for context).
   * @returns The updated WDL JSON string.
   * @throws If the session is not in `generating_wdl` or `refining_wdl` state.
   */
  async handleValidationFailure(
    errors: PipelineError[],
    stage?: ValidationStage,
  ): Promise<string> {
    if (this.#state !== 'generating_wdl' && this.#state !== 'refining_wdl') {
      throw new Error(
        `Cannot handle validation failure in state "${this.#state}". ` +
          'Must be in "generating_wdl" or "refining_wdl" state.',
      );
    }

    const errorLines = errors
      .map((e) => {
        const path = e.path ? ` (at ${e.path})` : '';
        return `- ${e.message}${path}`;
      })
      .join('\n');

    const stageLabel = stage ? ` at stage "${stage}"` : '';
    const feedback =
      `The generated WDL failed validation${stageLabel}. ` +
      `Please fix the following errors and regenerate the complete WDL JSON:\n\n${errorLines}`;

    this.#wdlConversation.addSystemFeedback(feedback);

    const wdl = await this.#complete(this.#wdlConversation.getMessages());
    this.#wdlConversation.addAssistantMessage(wdl);

    this.#currentWDL = wdl;
    this.#state = 'refining_wdl';

    return wdl;
  }

  // -----------------------------------------------------------------------
  // Reset
  // -----------------------------------------------------------------------

  /**
   * Clear all state and start over.
   */
  reset(): void {
    this.#descriptionConversation.clear();
    this.#wdlConversation.clear();
    this.#currentDescription = undefined;
    this.#currentWDL = undefined;
    this.#state = 'idle';
  }

  // -----------------------------------------------------------------------
  // Internal helpers
  // -----------------------------------------------------------------------

  /**
   * Run an LLM completion with the given messages.
   */
  async #complete(messages: LLMMessage[]): Promise<string> {
    const response = await this.#adapter.complete(messages, this.#defaultOptions);
    return response.content;
  }
}
