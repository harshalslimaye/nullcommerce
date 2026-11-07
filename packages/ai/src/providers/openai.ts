// Model settings for OpenAI in the shape the AI SDK takes. The API key is passed in; this file never
// reads env.
import { createOpenAI, type OpenAILanguageModelResponsesOptions } from '@ai-sdk/openai';

export type OpenAiConfigOptions = {
  apiKey: string;
  model: string;
  effort?: OpenAILanguageModelResponsesOptions['reasoningEffort'];
};

// Spread into `generateText({ ...config, prompt })` or `new ToolLoopAgent({ ...config, tools })`.
export const createOpenAiConfig = ({ apiKey, model, effort }: OpenAiConfigOptions) => ({
  model: createOpenAI({ apiKey })(model),
  providerOptions: {
    openai: {
      // OpenAI's strict mode rejects schema rules ours use, such as string lengths. The AI SDK still
      // checks every answer against the full Zod schema.
      strictJsonSchema: false,
      ...(effort && { reasoningEffort: effort }),
    } satisfies OpenAILanguageModelResponsesOptions,
  },
});
