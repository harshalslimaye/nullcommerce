import { tool } from 'ai';
import { z } from 'zod';
import { pathOf } from '../lib/page-text';
import { thoughtField } from './fields';
import { act, type Visit } from './visit';

export const createOpenTool = (visit: Visit) =>
  tool({
    description: 'Open a page of this store by its address, absolute or relative to the store.',
    inputSchema: z.object({ url: z.string(), thought: thoughtField }),
    execute: ({ url, thought }) =>
      act(visit, { kind: 'open', label: `Opened ${pathOf(url, visit.origin)}`, thought }, () =>
        visit.browser.open(url),
      ),
  });
