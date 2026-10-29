import { describe, expect, test } from 'bun:test';
import { APICallError, NoObjectGeneratedError } from 'ai';
import { z } from 'zod';
import { ScanError, scanFailure } from '../../src/shared/scan-error';

describe('scanFailure', () => {
  test('keeps the kind and message of a ScanError', () => {
    const error = new ScanError('unreachable', 'Could not read the homepage (http_error).');

    expect(scanFailure(error)).toEqual({
      errorKind: 'unreachable',
      errorMessage: 'Could not read the homepage (http_error).',
    });
  });

  test('reports a model answer that did not fit its schema as invalid output', () => {
    const error = new NoObjectGeneratedError({
      message: 'No object generated',
      text: '{"country":"India"}',
      response: { id: 'r1', timestamp: new Date(), modelId: 'test' },
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } as never,
      finishReason: 'stop',
    });

    expect(scanFailure(error).errorKind).toBe('invalid_output');
  });

  test('reports a profile that did not validate as invalid output', () => {
    const result = z.object({ name: z.string() }).safeParse({});
    if (result.success) throw new Error('Expected a validation error');

    expect(scanFailure(result.error).errorKind).toBe('invalid_output');
  });

  test('reports a failed model call as model failed, without its details', () => {
    const error = new APICallError({
      message: 'Unauthorized: invalid key xai-secret',
      url: 'https://api.x.ai/v1/responses',
      requestBodyValues: {},
      statusCode: 401,
    });

    expect(scanFailure(error)).toEqual({
      errorKind: 'model_failed',
      errorMessage: 'The model could not finish reading the store.',
    });
  });

  test('reports any other error as model failed', () => {
    expect(scanFailure(new Error('boom')).errorKind).toBe('model_failed');
  });
});
