import { z } from 'zod';

// One entry in a shopper's story of their visit: a thought, an action, an issue, the decision, or
// something our own code noted. Messages are the record the merchant reads and the report counts, and
// in v2 a merchant chats with the shopper by adding to them.

// Who wrote it. `system` is our own code, never the shopper. v2 adds `user`.
export const messageRoles = ['persona', 'system'] as const;

// `info` is a thought, or from `system` a note such as "started". `content_issue` is information on a
// page that is missing, wrong or contradicts itself; `ux_issue` is navigation, search or filtering
// getting in the way. A product turned down on price or fit is a `decision`, not an issue. `error` is
// from `system` only: something our safety rules blocked, or a page that failed to load.
export const messageTypes = [
  'info',
  'action',
  'content_issue',
  'ux_issue',
  'decision',
  'error',
] as const;

// Issues and decisions must name the page they came from: evidence or it didn't happen.
export const messageTypesNeedingUrl = ['content_issue', 'ux_issue', 'decision'] as const;

// What code notes about the visit itself. The closing note (`finished`, `ran_out_of_time` or
// `stopped`) carries the pages and products the shopper used.
export const systemEvents = ['started', 'finished', 'ran_out_of_time', 'stopped'] as const;

export const actionKinds = [
  'open',
  'click',
  'search',
  'filter',
  'scroll',
  'back',
  'check_delivery',
] as const;

// The shopper's own outcomes. Running out of time or being stopped is decided by code, so it is a
// system note, never a decision.
export const decisionOutcomes = ['would_buy', 'not_buying'] as const;

// Why our code blocked a request or could not load a page. Several match `fetch-page`'s refusal
// reasons; `non_get`, `payment_host` and `typing` come from the shopper's browser guard.
export const blockReasons = [
  'blocked_path',
  'non_get',
  'payment_host',
  'typing',
  'robots_disallowed',
  'off_site',
  'http_error',
  'unreachable',
] as const;

export const maxMessageTextLength = 2000;

const text = z.string().trim().min(1);
const messageText = text.max(maxMessageTextLength);
const pageUrl = z.url({ protocol: /^https?$/ });
const count = z.number().int().min(0);

const product = z.strictObject({
  name: text,
  url: pageUrl,
  // In the scan's currency.
  price: z.number().positive().optional(),
});

// A message without a page, such as a thought between pages, saves its url as null.
const optionalUrl = pageUrl.nullable().default(null);

const systemInfo = z.strictObject({
  role: z.literal('system'),
  type: z.literal('info'),
  text: messageText,
  url: optionalUrl,
  data: z.strictObject({
    event: z.enum(systemEvents),
    pagesLoaded: count.optional(),
    productsOpened: count.optional(),
  }),
});

const personaInfo = z.strictObject({
  role: z.literal('persona'),
  type: z.literal('info'),
  text: messageText,
  url: optionalUrl,
  data: z.null().default(null),
});

const action = z.strictObject({
  role: z.literal('persona'),
  type: z.literal('action'),
  text: messageText,
  url: optionalUrl,
  data: z.strictObject({ kind: z.enum(actionKinds) }),
});

const issueData = z.strictObject({
  // A fixable problem (a missing size chart) is kept apart from a simple mismatch (the shopper wanted
  // something else).
  fixable: z.boolean(),
  product: product.optional(),
  // Set by code when our own guard blocked a request on the same page, so the issue may be ours.
  blockedOnPage: z.literal(true).optional(),
});

const contentIssue = z.strictObject({
  role: z.literal('persona'),
  type: z.literal('content_issue'),
  text: messageText,
  url: pageUrl,
  data: issueData,
});

const uxIssue = z.strictObject({
  role: z.literal('persona'),
  type: z.literal('ux_issue'),
  text: messageText,
  url: pageUrl,
  data: issueData,
});

const decision = z.strictObject({
  role: z.literal('persona'),
  type: z.literal('decision'),
  text: messageText,
  url: pageUrl,
  data: z.strictObject({
    outcome: z.enum(decisionOutcomes),
    product: product.optional(),
    reasons: z.array(text).min(1),
  }),
});

const error = z.strictObject({
  role: z.literal('system'),
  type: z.literal('error'),
  text: messageText,
  url: optionalUrl,
  data: z.strictObject({
    reason: z.enum(blockReasons),
    method: z
      .string()
      .regex(/^[A-Z]+$/)
      .optional(),
  }),
});

// What a writer supplies for one message; the database adds its id, scan, persona and time. The
// database cannot check `data`, so every write goes through this.
export const messageSchema = z.discriminatedUnion('type', [
  z.discriminatedUnion('role', [systemInfo, personaInfo]),
  action,
  contentIssue,
  uxIssue,
  decision,
  error,
]);

// The query of listing a shopper's messages: only those after a message id, for polling.
export const messagesQuerySchema = z.strictObject({
  after: z.uuid().optional(),
});

// The path parameters of fetching one screenshot.
export const screenshotIdParamSchema = z.strictObject({
  id: z.uuid(),
});

export type MessageRole = (typeof messageRoles)[number];
export type MessageType = (typeof messageTypes)[number];
export type SystemEvent = (typeof systemEvents)[number];
export type ActionKind = (typeof actionKinds)[number];
export type DecisionOutcome = (typeof decisionOutcomes)[number];
export type BlockReason = (typeof blockReasons)[number];
export type MessageInput = z.input<typeof messageSchema>;
export type Message = z.infer<typeof messageSchema>;
export type MessageData = Message['data'];
export type MessagesQuery = z.infer<typeof messagesQuerySchema>;
