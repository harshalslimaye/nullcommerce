// Model settings for xAI (Grok) in the shape the AI SDK takes. The API key is passed in; this file
// never reads env.
import { createXai, type XaiLanguageModelResponsesOptions } from '@ai-sdk/xai';

export type XaiConfigOptions = {
  apiKey: string;
  model: string;
  effort?: XaiLanguageModelResponsesOptions['reasoningEffort'];
};

// Spread into `generateText({ ...config, prompt })` or `new ToolLoopAgent({ ...config, tools })`.
export const createXaiConfig = ({ apiKey, model, effort }: XaiConfigOptions) => ({
  model: createXai({ apiKey })(model),
  providerOptions: {
    xai: { ...(effort && { reasoningEffort: effort }) } satisfies XaiLanguageModelResponsesOptions,
  },
});
