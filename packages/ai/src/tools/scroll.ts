import { tool } from 'ai';
import { z } from 'zod';
import { thoughtField } from './fields';
import { act, type Visit } from './visit';

export const createScrollTool = (visit: Visit) =>
  tool({
    description: 'Scroll the current page up or down by most of a screen. Does not use up time.',
    inputSchema: z.object({ direction: z.enum(['down', 'up']), thought: thoughtField }),
    execute: ({ direction, thought }) =>
      act(visit, { kind: 'scroll', label: `Scrolled ${direction}`, thought }, () =>
        visit.browser.scroll(direction),
      ),
  });
