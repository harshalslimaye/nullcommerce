import { afterEach, describe, expect, test, vi } from 'vitest';
import { closeBrowsersOnExit } from '../../src/lib/shutdown';

afterEach(() => {
  vi.restoreAllMocks();
});

function setup(closeAll: () => Promise<number> = async () => 2, timeoutMs?: number) {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const exited: number[] = [];
  const closing = vi.fn(closeAll);
  let exit!: () => void;
  const done = new Promise<void>((resolve) => {
    exit = resolve;
  });
  closeBrowsersOnExit({
    closeAll: closing,
    timeoutMs,
    exit: (code) => {
      exited.push(code);
      exit();
    },
    on: (event, listener) => listeners.set(event, listener),
  });
  const emit = (event: string, ...args: unknown[]) => listeners.get(event)?.(...args);
  return { emit, exited, closing, done };
}

describe('closeBrowsersOnExit', () => {
  test.each(['SIGINT', 'SIGTERM'])('closes the browsers, then exits, on %s', async (signal) => {
    const { emit, exited, closing, done } = setup();

    emit(signal);
    await done;

    expect(closing).toHaveBeenCalledOnce();
    expect(exited).toEqual([0]);
  });

  test.each(['uncaughtException', 'unhandledRejection'])(
    'closes the browsers, then exits with an error, on %s',
    async (event) => {
      const { emit, exited, closing, done } = setup();

      emit(event, new Error('Fetch response has been disposed'));
      await done;

      expect(closing).toHaveBeenCalledOnce();
      expect(exited).toEqual([1]);
    },
  );

  test('closes them only once, however often it is told to stop', async () => {
    const { emit, exited, closing, done } = setup();

    emit('SIGTERM');
    emit('SIGINT');
    emit('uncaughtException', new Error('again'));
    await done;

    expect(closing).toHaveBeenCalledOnce();
    expect(exited).toEqual([0]);
  });

  test('exits anyway when closing takes too long', async () => {
    const { emit, exited, done } = setup(() => new Promise(() => undefined), 10);

    emit('SIGTERM');
    await done;

    expect(exited).toEqual([0]);
  });

  test('exits anyway when closing fails', async () => {
    const { emit, exited, done } = setup(async () => {
      throw new Error('Daytona down');
    });

    emit('SIGTERM');
    await done;

    expect(exited).toEqual([0]);
  });
});
