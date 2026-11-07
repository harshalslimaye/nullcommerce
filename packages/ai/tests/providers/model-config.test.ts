import { expect, test } from 'bun:test';
import { createModelConfig } from '../../src/providers/model-config';

const options = { apiKey: 'test-key', model: 'test-model' };

test('uses OpenAI when the provider is openai', () => {
  const config = createModelConfig({ ...options, provider: 'openai', effort: 'low' });
  expect(config.providerOptions).toEqual({
    openai: { strictJsonSchema: false, reasoningEffort: 'low' },
  });
});

test('uses xAI when the provider is xai', () => {
  const config = createModelConfig({ ...options, provider: 'xai', effort: 'low' });
  expect(config.providerOptions).toEqual({ xai: { reasoningEffort: 'low' } });
});

test.each([
  ['missing', undefined],
  ['empty', ''],
  ['unknown', 'other'],
])('throws rather than picking a provider when it is %s', (_, provider) => {
  expect(() => createModelConfig({ ...options, provider })).toThrow('Unknown model provider');
});

test('throws when no model name is set', () => {
  expect(() => createModelConfig({ ...options, provider: 'openai', model: '' })).toThrow(
    'No model name set',
  );
});
