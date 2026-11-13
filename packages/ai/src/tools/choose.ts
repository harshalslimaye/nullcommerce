import { tool } from 'ai';
import { z } from 'zod';
import { refField, thoughtField } from './fields';
import { act, type Visit } from './visit';

export const createChooseTool = (visit: Visit) =>
  tool({
    description:
      'Pick an option of a choice on the page, such as a size, a variant, a filter or a sort order.',
    inputSchema: z.object({ ref: refField, option: z.string(), thought: thoughtField }),
    execute: ({ ref, option, thought }) =>
      act(visit, { kind: 'filter', label: `Chose “${option}”`, thought }, () =>
        visit.browser.choose(ref, option),
      ),
  });
