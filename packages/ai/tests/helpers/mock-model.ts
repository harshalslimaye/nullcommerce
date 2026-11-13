// Scripted model steps for agent tests, so no test calls a real model.
import type { MockLanguageModelV4 } from 'ai/test';

// What the mock model returns for one step.
export type ModelStep = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
};

// One model step that answers with the given object as JSON.
export const answer = (output: unknown): ModelStep => ({
  content: [{ type: 'text', text: JSON.stringify(output) }],
  finishReason: { unified: 'stop', raw: 'stop' },
  usage,
  warnings: [],
});

// One model step that asks the fetchPage tool for a page.
export const fetchCall = (url: string, id = 'call-1'): ModelStep => ({
  content: [
    { type: 'tool-call', toolCallId: id, toolName: 'fetchPage', input: JSON.stringify({ url }) },
  ],
  finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
  usage,
  warnings: [],
});

// One model step that calls a tool with the given input.
export const toolCall = (toolName: string, input: unknown, id = toolName): ModelStep => ({
  content: [{ type: 'tool-call', toolCallId: id, toolName, input: JSON.stringify(input) }],
  finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
  usage,
  warnings: [],
});

// One model step that only writes text.
export const say = (text: string): ModelStep => ({
  content: [{ type: 'text', text }],
  finishReason: { unified: 'stop', raw: 'stop' },
  usage,
  warnings: [],
});
