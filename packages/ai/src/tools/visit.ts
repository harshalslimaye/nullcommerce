// What the shopper's tools share during one visit: the browser, the pages seen so far, how the visit
// stands, and the one way to save messages. Each tool reads and updates this; the agent creates it.
import type { ActionResult, PageView, ShopperBrowser } from '@nullcommerce/sandbox';
import {
  type ActionKind,
  type BlockReason,
  type DecisionOutcome,
  type Message,
  type MessageInput,
  messageSchema,
} from '@nullcommerce/shared';
import { describeView, pageKey } from '../lib/page-text';

// The browser the shopper uses, from `createShopperBrowser`. Only what the tools need, so tests can
// give it a fake.
export type VisitBrowser = Pick<
  ShopperBrowser,
  | 'open'
  | 'click'
  | 'search'
  | 'checkDelivery'
  | 'choose'
  | 'scroll'
  | 'back'
  | 'latestScreenshotOf'
  | 'blockedOn'
  | 'usage'
>;

export type VisitLimits = { maxPages: number; maxProductsOpened: number };

// One message to save, with the screenshots that back it (ids from the browser).
export type VisitEntry = { message: Message; screenshots: { id: string; caption: string }[] };

// Saves messages in order. Called once per step, with that step's messages together.
export type RecordVisit = (entries: VisitEntry[]) => Promise<void>;

type Unsaved = { message: MessageInput; screenshots?: VisitEntry['screenshots'] };

export type Visit = {
  browser: VisitBrowser;
  origin: string;
  limits: VisitLimits;
  // Pages this visit loaded, by address without fragment: the only pages findings may name.
  seen: Map<string, PageView>;
  current: PageView | null;
  decided: DecisionOutcome | null;
  // The step at which the browser refused a page at the shopper's limit.
  ranOutAtStep: number | null;
  stepNumber: number;
  // Checks each message with `messageSchema` and saves them together.
  save: (entries: Unsaved[]) => Promise<void>;
};

export function createVisit(options: {
  browser: VisitBrowser;
  record: RecordVisit;
  origin: string;
  limits: VisitLimits;
}): Visit {
  const { record, ...rest } = options;
  return {
    ...rest,
    seen: new Map(),
    current: null,
    decided: null,
    ranOutAtStep: null,
    stepNumber: 0,
    save: async (entries) => {
      if (entries.length === 0) return;
      await record(
        entries.map((entry) => ({
          message: messageSchema.parse(entry.message),
          screenshots: entry.screenshots ?? [],
        })),
      );
    },
  };
}

// The shopper is now on this page.
export function see(visit: Visit, view: PageView) {
  visit.current = view;
  visit.seen.set(pageKey(view.url), view);
}

// The shopper's thought, as a message to save beside what it did. Nothing when it had none.
export const thoughtOf = (visit: Visit, text: string | undefined): Unsaved[] =>
  text?.trim()
    ? [
        {
          message: {
            role: 'persona',
            type: 'info',
            text: text.trim(),
            url: visit.current?.url ?? null,
            data: null,
          },
        },
      ]
    : [];

export function timeLeft(visit: Visit) {
  const usage = visit.browser.usage();
  return {
    pages: Math.max(0, visit.limits.maxPages - usage.pagesLoaded),
    products: Math.max(0, visit.limits.maxProductsOpened - usage.productsOpened),
  };
}

// A finding must point at a page this visit loaded, backed by that page's latest screenshot.
export function evidenceFor(visit: Visit, url: string) {
  const view = visit.seen.get(pageKey(url));
  const shot = view ? visit.browser.latestScreenshotOf(view.url) : null;
  if (!view || !shot) return null;
  return { view, screenshots: [{ id: shot.id, caption: view.title || view.url }] };
}

export const ranOutMessage =
  'You have run out of time and must leave the store now. You cannot open more pages or decide. ' +
  'If you ran into a problem you have not reported yet, report it now. Then write one last short thought, as plain text.';

// What our safety rules or the store did, as the merchant should read it.
const blockText: Record<BlockReason, string> = {
  blocked_path: 'Our safety rules kept the shopper away from a cart, checkout or account page.',
  non_get:
    'Our safety rules stopped something that would change the store, such as adding to cart.',
  payment_host: 'Our safety rules kept the shopper away from a payment page.',
  typing: 'Our safety rules let the shopper type only into search and delivery boxes.',
  robots_disallowed: "The store's robots.txt asks visitors like ours not to open that page.",
  off_site: 'Our safety rules keep the shopper on this store, so a page elsewhere was not opened.',
  http_error: 'The store answered with an error page.',
  unreachable: 'The page did not load.',
};

// Why a call did nothing, for the model. Nothing is saved for these.
const mistakeText: Record<string, string> = {
  no_such_element: 'There is no element with that number on the current page.',
  not_a_search_box: 'That is not a search box. You can only type into search boxes.',
  not_a_postal_code_box: 'That is not a delivery postal code box.',
  not_a_choice: 'That is not a choice on this page, or it has no such option.',
  no_history: 'There is no page to go back to.',
};

// Runs one browser action, saves the thought and what happened, and returns what the shopper sees.
// The action's text is written here, never by the model.
export async function act(
  visit: Visit,
  action: { kind: ActionKind; label: string; thought: string | undefined },
  run: () => Promise<ActionResult>,
): Promise<string> {
  if (visit.ranOutAtStep !== null) return ranOutMessage;
  const result = await run();
  const thought = thoughtOf(visit, action.thought);

  if (result.ok) {
    see(visit, result.view);
    await visit.save([
      ...thought,
      {
        message: {
          role: 'persona',
          type: 'action',
          text: action.label,
          url: result.view.url,
          data: { kind: action.kind },
        },
      },
    ]);
    const blocked = result.blocked.length
      ? '\n\nSome requests on this page were blocked by our safety rules. That is expected and not a problem with the store.'
      : '';
    return describeView(result.view, timeLeft(visit)) + blocked;
  }

  if (result.refusal === 'budget_exhausted') {
    visit.ranOutAtStep = visit.stepNumber;
    await visit.save(thought);
    return ranOutMessage;
  }

  if (result.refusal === 'blocked' || result.refusal === 'unreachable') {
    const reason: BlockReason = result.blockReason ?? 'unreachable';
    await visit.save([
      ...thought,
      {
        message: {
          role: 'system',
          type: 'error',
          text: blockText[reason],
          url: visit.current?.url ?? null,
          data: { reason },
        },
      },
    ]);
    return result.refusal === 'blocked'
      ? `That was blocked by our safety rules (${reason}). This is expected, not the store's fault. You are still on the same page; try something else.`
      : 'That page did not load. You are still on the same page; try something else.';
  }

  return `${mistakeText[result.refusal] ?? 'That did not work.'} You are still on the same page.`;
}
