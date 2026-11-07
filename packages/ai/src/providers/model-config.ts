// Picks the model settings for a named provider. It never falls back to another provider, because
// that would send this provider's API key to the wrong company.
import type { ModelConfig } from '../shared/store-agent-helpers';
import { createOpenAiConfig } from './openai';
import { createXaiConfig } from './xai';

export type ModelConfigOptions = {
  provider: string | undefined;
  apiKey: string;
  model: string;
  effort?: 'none' | 'low' | 'medium' | 'high' | 'xhigh';
};

// Throws on a bad setting, so the server stops at startup rather than failing every model call.
export function createModelConfig({
  provider,
  apiKey,
  model,
  effort,
}: ModelConfigOptions): ModelConfig {
  if (provider !== 'xai' && provider !== 'openai') {
    throw new Error(`Unknown model provider "${provider ?? ''}". Use "xai" or "openai".`);
  }
  if (!model) throw new Error(`No model name set for provider "${provider}".`);

  return provider === 'openai'
    ? createOpenAiConfig({ apiKey, model, effort })
    : createXaiConfig({ apiKey, model, effort });
}
