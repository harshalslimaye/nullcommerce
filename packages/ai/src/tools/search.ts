import { tool } from 'ai';
import { z } from 'zod';
import { refField, thoughtField } from './fields';
import { act, type Visit } from './visit';

export const createSearchTool = (visit: Visit) =>
  tool({
    description:
      "Search the store: types your words into its search box and presses Enter. Without a ref, uses the page's first search box.",
    inputSchema: z.object({
      words: z.string().min(1).max(100),
      ref: refField.optional(),
      thought: thoughtField,
    }),
    execute: ({ words, ref, thought }) =>
      act(visit, { kind: 'search', label: `Searched for “${words.trim()}”`, thought }, () =>
        visit.browser.search(words, ref),
      ),
  });
