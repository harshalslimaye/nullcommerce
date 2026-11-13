// Shapes a shopper's visit for the shopper page: the status line, the outcome, and the stream of
// messages as the screen draws them. Plain functions, so they can be tested without rendering.
import type { ActionKind, BlockReason, Message as SavedMessage } from '@nullcommerce/shared';
import type { Message, Shopper } from './api';
import type { Tone } from './scans';
import type { ReadyShopper } from './shoppers';

export const firstName = (name: string) => name.split(/\s+/)[0] ?? name;

// "14 min", "1 h 5 min", or "under a minute".
export function durationLabel(start: Date, end: Date): string {
  const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export type VisitStatus = { tone: Tone | 'waiting' | 'none'; label: string };

// The line beside the shopper's name: where their visit is.
export function visitStatus(shopper: Shopper): VisitStatus {
  switch (shopper.visitStatus) {
    case 'queued':
      return { tone: 'waiting', label: 'Queued' };
    case 'running':
      return { tone: 'progress', label: 'Visiting…' };
    case 'finished': {
      const { visitStartedAt: start, visitFinishedAt: end } = shopper;
      const took = start && end ? ` · ${durationLabel(new Date(start), new Date(end))}` : '';
      return { tone: 'stone', label: `Finished${took}` };
    }
    case 'failed':
      return { tone: 'brick', label: 'Stopped early' };
    default:
      return { tone: 'none', label: 'Not visited yet' };
  }
}

export type OutcomeBadge = {
  label: string;
  tone: 'olive' | 'terra' | 'stone';
  icon: 'check' | 'no' | 'clock';
};

// The badge for how a finished visit ended. Running out of time is never shown as not buying.
export function outcomeBadge(outcome: Shopper['visitOutcome']): OutcomeBadge | null {
  switch (outcome) {
    case 'would_buy':
      return { label: 'Would buy', tone: 'olive', icon: 'check' };
    case 'not_buying':
      return { label: 'Not buying', tone: 'terra', icon: 'no' };
    case 'ran_out_of_time':
      return { label: 'Ran out of time', tone: 'stone', icon: 'clock' };
    case 'stopped':
      return { label: 'Stopped before deciding', tone: 'stone', icon: 'clock' };
    default:
      return null;
  }
}

// One line for a shopper's card: how their visit ended, or where it is. Null before it is started.
export function visitLine(shopper: Shopper): { label: string; tone: Tone } | null {
  if (!shopper.visitStatus) return null;
  const badge = shopper.visitStatus === 'finished' ? outcomeBadge(shopper.visitOutcome) : null;
  if (badge) return { label: badge.label, tone: badge.tone };
  const status = visitStatus(shopper);
  return {
    label: status.label,
    tone: status.tone === 'waiting' || status.tone === 'none' ? 'stone' : status.tone,
  };
}

// "18 of 20 pages · 6 of 10 products" from the visit's closing note, or the shopper's limits before
// the visit has ended.
export function usageLine(shopper: ReadyShopper, messages: Message[]): string {
  const { max_pages: maxPages, max_products_opened: maxProducts } =
    shopper.persona.digital_behavior.browsing;
  const closing = messages.findLast((message) => {
    const data = message.data as { pagesLoaded?: number } | null;
    return message.role === 'system' && message.type === 'info' && data?.pagesLoaded !== undefined;
  });
  const data = closing?.data as { pagesLoaded?: number; productsOpened?: number } | undefined;
  if (data?.pagesLoaded === undefined) {
    return `Up to ${maxPages} pages and ${maxProducts} products`;
  }
  return `${data.pagesLoaded} of ${maxPages} pages · ${data.productsOpened ?? 0} of ${maxProducts} products`;
}

// A page's address as the merchant reads it: path and query, without the store's own address.
export function pathOf(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

// Reasons our own rules blocked something, rather than the store failing.
const safetyReasons = new Set<BlockReason>([
  'blocked_path',
  'non_get',
  'payment_host',
  'typing',
  'off_site',
  'robots_disallowed',
]);

export type ActionIcon = 'search' | 'open' | 'scroll' | 'back';

const actionIcons: Record<ActionKind, ActionIcon> = {
  search: 'search',
  open: 'open',
  click: 'open',
  filter: 'open',
  check_delivery: 'open',
  scroll: 'scroll',
  back: 'back',
};

type Shot = Message['screenshots'][number];

type Base = { id: string; time: Date; spaceAbove: number };

export type StreamItem =
  | (Base & { kind: 'thought'; text: string; showName: boolean })
  | (Base & {
      kind: 'action';
      text: string;
      path: string | null;
      url: string | null;
      icon: ActionIcon;
      railUp: boolean;
      railDown: boolean;
    })
  | (Base & {
      kind: 'issue';
      category: 'content' | 'navigation';
      text: string;
      path: string | null;
      url: string | null;
      fixable: boolean;
      product: string | null;
      mayBeOurs: boolean;
      screenshot: Shot | null;
    })
  | (Base & { kind: 'note'; text: string; icon: 'none' | 'lock' | 'warning' })
  | (Base & {
      kind: 'decision';
      outcome: 'would_buy' | 'not_buying';
      text: string;
      product: string | null;
      reasons: string[];
      screenshot: Shot | null;
    });

type Kind = StreamItem['kind'];

// Space above an item, from the design: thoughts in a row sit closer, actions in a row touch, and
// notes, issues and the decision stand apart.
function spaceAbove(kind: Kind, previous: Kind | null): number {
  if (previous === null) return 0;
  let space: number;
  if (kind === 'thought') space = previous === 'thought' ? 10 : 20;
  else if (kind === 'action') space = previous === 'action' ? 0 : 12;
  else if (kind === 'issue') space = 16;
  else if (kind === 'note') space = 28;
  else space = 36;
  if (previous === 'note' && kind !== 'note') space = Math.max(space, 24);
  return space;
}

const kindOf = (message: Message): Kind => {
  if (message.type === 'info') return message.role === 'system' ? 'note' : 'thought';
  if (message.type === 'error') return 'note';
  if (message.type === 'content_issue' || message.type === 'ux_issue') return 'issue';
  return message.type;
};

// The messages as the screen draws them, in order.
export function streamItems(messages: Message[]): StreamItem[] {
  const kinds = messages.map(kindOf);

  return messages.map((raw, index) => {
    // The API returns what `messageSchema` checked on the way in.
    const message = raw as unknown as SavedMessage & { id: string };
    const kind = kinds[index] as Kind;
    const previous = kinds[index - 1] ?? null;
    const next = kinds[index + 1] ?? null;
    const base: Base = {
      id: raw.id,
      time: new Date(raw.createdAt),
      spaceAbove: spaceAbove(kind, previous),
    };
    const screenshot = raw.screenshots[0] ?? null;

    switch (message.type) {
      case 'info':
        return message.role === 'system'
          ? { ...base, kind: 'note', text: message.text, icon: 'none' }
          : { ...base, kind: 'thought', text: message.text, showName: previous !== 'thought' };
      case 'error':
        return {
          ...base,
          kind: 'note',
          text: message.text,
          icon: safetyReasons.has(message.data.reason) ? 'lock' : 'warning',
        };
      case 'action':
        return {
          ...base,
          kind: 'action',
          text: message.text,
          path: pathOf(message.url),
          url: message.url,
          icon: actionIcons[message.data.kind],
          railUp: previous === 'action',
          railDown: next === 'action',
        };
      case 'content_issue':
      case 'ux_issue':
        return {
          ...base,
          kind: 'issue',
          category: message.type === 'ux_issue' ? 'navigation' : 'content',
          text: message.text,
          path: pathOf(message.url),
          url: message.url,
          fixable: message.data.fixable,
          product: message.data.product?.name ?? null,
          mayBeOurs: message.data.blockedOnPage === true,
          screenshot,
        };
      default:
        return {
          ...base,
          kind: 'decision',
          outcome: message.data.outcome,
          text: message.text,
          product: message.data.product?.name ?? null,
          reasons: message.data.reasons,
          screenshot,
        };
    }
  });
}

export type EndCard = { title: string; text: string };

// The closing card of a visit that finished without the shopper deciding.
export function endCard(shopper: ReadyShopper): EndCard | null {
  const name = firstName(shopper.persona.identity.name);
  const pages = shopper.persona.digital_behavior.browsing.max_pages;
  if (shopper.visitStatus !== 'finished') return null;
  if (shopper.visitOutcome === 'ran_out_of_time') {
    return {
      title: 'Ran out of time before deciding',
      text: `${name} used the time for ${pages} pages without choosing. This is not the same as deciding not to buy.`,
    };
  }
  if (shopper.visitOutcome === 'stopped') {
    return {
      title: 'Stopped before deciding',
      text: `${name}'s visit reached our limit on steps before choosing. This is not the same as deciding not to buy.`,
    };
  }
  return null;
}

// "10:02 am", for the time shown on hover.
export const formatTime = (date: Date) =>
  date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
