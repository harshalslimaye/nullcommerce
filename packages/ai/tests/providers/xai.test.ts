import { expect, test } from 'bun:test';
import { createXaiConfig } from '../../src/providers/xai';

test('returns the model and provider options', () => {
  const config = createXaiConfig({ apiKey: 'test-key', model: 'grok-test', effort: 'low' });
  expect(config.model.modelId).toBe('grok-test');
  expect(config.providerOptions).toEqual({ xai: { reasoningEffort: 'low' } });
});

test('omits reasoning effort when not set', () => {
  const config = createXaiConfig({ apiKey: 'test-key', model: 'grok-test' });
  expect(config.providerOptions).toEqual({ xai: {} });
});
