import { tool } from 'ai';
import { z } from 'zod';
import { refField, thoughtField } from './fields';
import { act, type Visit } from './visit';

// The shopper's postal code is typed by the browser, never by the model.
export const createCheckDeliveryTool = (visit: Visit) =>
  tool({
    description:
      'Check delivery to your own postal code with a delivery checker on the page. Your postal code is typed for you.',
    inputSchema: z.object({ ref: refField, thought: thoughtField }),
    execute: ({ ref, thought }) =>
      act(
        visit,
        { kind: 'check_delivery', label: 'Checked delivery to their postal code', thought },
        () => visit.browser.checkDelivery(ref),
      ),
  });
