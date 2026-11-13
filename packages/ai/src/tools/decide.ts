import { tool } from 'ai';
import { z } from 'zod';
import { pageKey } from '../lib/page-text';
import { productField } from './fields';
import { evidenceFor, ranOutMessage, type Visit } from './visit';

// The shopper's decision, which ends the visit. It must name a page this visit loaded; a product must
// be a product page it loaded, and "would buy" needs one. It is backed by the product page's
// screenshot when there is one.
export const createDecideTool = (visit: Visit) =>
  tool({
    description: 'Say whether you would buy, which ends your visit.',
    inputSchema: z.object({
      outcome: z.enum(['would_buy', 'not_buying']),
      text: z.string().min(1).max(1000).describe('Your decision in your own words, first person'),
      page_url: z.string().describe('The page you decided on, which you must have opened'),
      product: productField.describe('The product you would buy, or the one you came closest to'),
      reasons: z.array(z.string().min(1).max(300)).min(1).max(5),
    }),
    execute: async ({ outcome, text, page_url: pageUrl, product, reasons }) => {
      if (visit.ranOutAtStep !== null) return ranOutMessage;
      const evidence = evidenceFor(visit, pageUrl);
      if (!evidence) {
        return 'Not saved: decide on a page you have opened in this visit. Use its exact address.';
      }
      const productPage = product ? visit.seen.get(pageKey(product.url)) : undefined;
      if (product && !productPage?.isProduct) {
        return 'Not saved: the product must be a product page you have opened in this visit.';
      }
      if (outcome === 'would_buy' && !productPage) {
        return 'Not saved: say which product you would buy.';
      }
      const screenshots = productPage
        ? (evidenceFor(visit, productPage.url)?.screenshots ?? evidence.screenshots)
        : evidence.screenshots;
      await visit.save([
        {
          message: {
            role: 'persona',
            type: 'decision',
            text,
            url: evidence.view.url,
            data: {
              outcome,
              reasons,
              ...(product && productPage ? { product: { ...product, url: productPage.url } } : {}),
            },
          },
          screenshots,
        },
      ]);
      visit.decided = outcome;
      return 'Your visit ends here.';
    },
  });
