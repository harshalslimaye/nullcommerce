import { expect, test } from 'bun:test';
import { createOpenAiConfig } from '../../src/providers/openai';

test('returns the model and provider options', () => {
  const config = createOpenAiConfig({ apiKey: 'test-key', model: 'gpt-test', effort: 'low' });
  expect(config.model.modelId).toBe('gpt-test');
  expect(config.providerOptions).toEqual({
    openai: { strictJsonSchema: false, reasoningEffort: 'low' },
  });
});

test('omits reasoning effort when not set', () => {
  const config = createOpenAiConfig({ apiKey: 'test-key', model: 'gpt-test' });
  expect(config.providerOptions).toEqual({ openai: { strictJsonSchema: false } });
});
