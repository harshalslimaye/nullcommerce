import { tool } from 'ai';
import { z } from 'zod';
import { pageKey } from '../lib/page-text';
import { productField } from './fields';
import { evidenceFor, type Visit } from './visit';

// An issue must name a page this visit loaded, and is backed by that page's screenshot. It is flagged
// when our guard blocked something on that page, since the problem may then be ours.
export const createReportIssueTool = (visit: Visit) =>
  tool({
    description: 'Report a real problem you ran into on a page you have opened in this visit.',
    inputSchema: z.object({
      category: z.enum(['content', 'navigation']),
      text: z.string().min(1).max(1000).describe('What is wrong, in your own words, first person'),
      page_url: z
        .string()
        .describe('The address of the page where it happened, which you must have opened'),
      fixable: z.boolean(),
      product: productField,
    }),
    execute: async ({ category, text, page_url: pageUrl, fixable, product }) => {
      const evidence = evidenceFor(visit, pageUrl);
      if (!evidence) {
        return 'Not saved: you can only report problems on pages you have opened in this visit. Use the exact address of one of them.';
      }
      const productPage = product ? visit.seen.get(pageKey(product.url)) : undefined;
      if (product && !productPage) {
        return "Not saved: the product's address must be a page you have opened in this visit.";
      }
      const url = evidence.view.url;
      await visit.save([
        {
          message: {
            role: 'persona',
            type: category === 'content' ? 'content_issue' : 'ux_issue',
            text,
            url,
            data: {
              fixable,
              ...(product && productPage ? { product: { ...product, url: productPage.url } } : {}),
              ...(visit.browser.blockedOn(url) ? { blockedOnPage: true as const } : {}),
            },
          },
          screenshots: evidence.screenshots,
        },
      ]);
      return 'Noted.';
    },
  });
