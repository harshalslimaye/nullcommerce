import { tool } from 'ai';
import { z } from 'zod';
import { refField, thoughtField } from './fields';
import { act, type Visit } from './visit';

export const createClickTool = (visit: Visit) =>
  tool({
    description: 'Click a link, button or other element on the current page.',
    inputSchema: z.object({ ref: refField, thought: thoughtField }),
    execute: ({ ref, thought }) => {
      const name = visit.current?.elements.find((element) => element.ref === ref)?.name;
      const label = `Clicked “${name || `element ${ref}`}”`;
      return act(visit, { kind: 'click', label, thought }, () => visit.browser.click(ref));
    },
  });
