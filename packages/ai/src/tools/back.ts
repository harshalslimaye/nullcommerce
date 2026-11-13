import { tool } from 'ai';
import { z } from 'zod';
import { thoughtField } from './fields';
import { act, type Visit } from './visit';

export const createBackTool = (visit: Visit) =>
  tool({
    description: 'Go back to the previous page.',
    inputSchema: z.object({ thought: thoughtField }),
    execute: ({ thought }) =>
      act(visit, { kind: 'back', label: 'Went back', thought }, () => visit.browser.back()),
  });
