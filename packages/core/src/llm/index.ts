// LLM prompts — public API
export {
  createNLToDescriptionPrompt,
  createDescriptionToWDLPrompt,
} from './prompts.js';

export type {
  PromptContext,
  NLToDescriptionPrompt,
  DescriptionToWDLPrompt,
} from './prompts.js';

// LLM adapter — provider-agnostic interface
export {
  LLMAdapter,
  LLMError,
  LLMRateLimitError,
  LLMTimeoutError,
} from './adapter.js';

export type {
  LLMMessage,
  LLMResponse,
  LLMStreamChunk,
  LLMAdapterOptions,
} from './adapter.js';

// Anthropic Claude adapter
export {
  AnthropicAdapter,
  ANTHROPIC_MODELS,
  WDL_GENERATION_TOOL,
} from './anthropic-adapter.js';

export type {
  AnthropicAdapterConfig,
  AnthropicModelId,
  AnthropicToolDefinition,
  AnthropicToolChoice,
  ToolInputSchema,
  ToolUseCompletionOptions,
  ToolUseResponse,
} from './anthropic-adapter.js';

// OpenAI adapter
export { OpenAIAdapter } from './openai-adapter.js';

export type { OpenAIAdapterConfig, StructuredOutputOptions } from './openai-adapter.js';

// LLM pipeline — orchestration layer
export { LLMPipeline } from './pipeline.js';

export type { LLMPipelineConfig } from './pipeline.js';

// Validation pipeline — LLM output validation chain
export { ValidationPipeline, ValidationPipelineError } from './validation-pipeline.js';

export type {
  ValidationStage,
  ValidationPipelineOptions,
  ValidationPipelineResult,
  ValidationSuccess,
  ValidationFailure,
  PipelineError,
} from './validation-pipeline.js';

// Conversation context — multi-turn message history
export { ConversationContext } from './conversation.js';

export type { ConversationContextOptions } from './conversation.js';

// Workflow refinement session — iterative workflow generation
export { WorkflowRefinementSession } from './refinement.js';

export type { RefinementSessionState } from './refinement.js';
