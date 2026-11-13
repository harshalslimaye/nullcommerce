# Plan: shopper visits and their messages

Status: sections 2 to 6 (schemas, tables, `packages/sandbox`, the shopper agent, the runner) and the shopper
page are built and committed. The rest of section 7 (the Overview's "Send shoppers", the scan states
"Shoppers visiting" and "Visits finished", and each shopper's visit on the Shoppers page) is built, not
committed. Nothing has run against a real store with a real model yet. "Report ready" waits for the report.
Ownership verification is a production-only check (open question 1).

Notes from building the runner (`apps/api`):

- `lib/visit-runner.ts` runs one visit: reads robots.txt again, starts a browser from the provider, opens
  the shopper's browser with the guard, runs the agent, and always closes both. It saves nothing; it hands
  each step's messages, with their screenshot images, to the service.
- `services/visits.ts` queues and runs visits and saves messages (one transaction per step) and screenshot
  files (`<uuid>.jpg` in `SCREENSHOTS_DIR`). A visit's state is updated only from the state its run
  expects, so a late result never overwrites a newer one. Raw errors are never saved: a failure is saved as
  a kind (`robots_disallowed`, `unreachable`, `browser_unavailable`, `timed_out`, `visit_failed`,
  `interrupted`) and a fixed message.
- `lib/limiter.ts` caps visits at once across all scans (`MAX_CONCURRENT_VISITS`, default 2), and
  `lib/store-turns.ts` spaces page loads to each store across all its visits.
- Each visit is stopped after `MAX_VISIT_MINUTES` (default 20). A Daytona sandbox lives 5 minutes longer,
  and one left behind by a restart stops and deletes itself when idle, so recovery does not delete
  sandboxes.
- `POST /scans/:id/visits` answers 202 with `{ queued }`. It refuses in production (`store_not_verified`),
  without a model key (`model_unavailable`) or without `SCREENSHOTS_DIR` (`screenshots_unavailable`).

Notes from building the shopper agent (`packages/ai/src/agents/shopper.ts`, its tools in
`packages/ai/src/tools/`, one file per tool, sharing the visit's state in `tools/visit.ts`, and page
formatting in `packages/ai/src/lib/page-text.ts`):

- `createShopperAgent({ modelConfig, maxSteps })` returns a function that runs one visit:
  `{ browser, record, origin, description, limits, abortSignal }` in, `{ outcome, pagesLoaded,
  productsOpened }` out. It never touches the database: `record(entries)` is given each step's messages
  together (checked by `messageSchema`) with the screenshot ids that back them, and the runner saves them.
- Code opens the homepage first, so the first page is always the store's own, and writes the `started`
  and closing notes.
- The system prompt is the persona's description followed by the visit rules (`shopperInstructions`), so the
  rules come last. The first user message only says the shopper has arrived, then shows the homepage.
- Thoughts come from a `thought` field on every browser tool, so a thought and its action are saved
  together and in order. Text beside a tool call is not saved. While there is time, every step must call a
  tool (`toolChoice: 'required'`).
- Action messages are written by code ("Clicked “Silver coins”", "Searched for “coin”"), never by the model.
- Issues and decisions must name a page this visit loaded; a decision's product must be a product page it
  loaded, and `would_buy` needs one. Each is backed by that page's latest screenshot; an issue gets
  `blockedOnPage` when our guard blocked something on its page.
- A shopper's own action blocked by the guard, or a page that did not load, becomes a `system` `error` note.
  A call that did nothing (a wrong element number) saves nothing.
- Time runs out when the browser refuses a page at the limit. The shopper may then only report issues for
  up to three steps, then say a last word as plain text; it can no longer decide. The visit ends
  `ran_out_of_time`. Without a decision by `maxSteps` (60 by default) it ends `stopped`.
- Only the latest page is kept in full in the model's context; older ones are cut to their address and
  title.
- A homepage that cannot be opened throws `ScanError('unreachable')`, for the runner to fail the visit.

Notes from building the shopper page:

- The design is the Claude Design "messages" screen, without its issues/decision strip and "Issues only"
  switch, which were removed.
- `systemEvents` gains `finished`: the closing note of a visit that ends with a decision, carrying
  `pagesLoaded` and `productsOpened` like `ran_out_of_time` and `stopped`. The header's "18 of 20 pages · 6 of
  10 products" comes from that note, or shows the shopper's limits until the visit ends.
- `GET /screenshots/:id` serves files from `SCREENSHOTS_DIR`, refusing any file name that resolves outside it
  (including through a symbolic link) and anything that is not a JPEG, PNG or WebP image.
- The page reads every message again on each poll (every 3 s while queued or running). `?after=` exists for
  when that gets heavy.
- No "Try again" on a failed visit yet, since there is no way to start visits; it comes with the runner.
- Phone breadcrumbs show only the last two crumbs, on every page.

Notes from building section 4:

- **Redirects got past the guard.** Playwright calls a route handler only for the first address of a redirect
  chain, and the browser follows the rest without asking again, even when we hand it the redirect: a
  `/buy-now` that redirected to `/checkout` reached the store. For pages, and for the store's own script
  requests (`xhr`, `fetch`), the route now fetches with redirects off, checks every hop with the guard, and
  sends the browser straight to the final checked address (pages) or hands back the final response
  (script requests). If the main page ever lands on an address the guard refuses, the browser goes back at
  once and the block is recorded. Images, fonts, styles and scripts load as usual.
- A page whose load the guard stopped (a checkout link, a redirect, a form that posts) makes the action a
  refusal (`blocked`); a script request the guard stopped leaves the action done, with the block listed.
- The bot token (`NullCommerceBot/1.0`, now in `packages/shared`) is added to the emulated device's user
  agent, so a store can tell a simulated shopper from a real one. The blocked-path list also moved to
  `packages/shared`, so the scan's fetcher and the browser share it.
- Service workers are blocked, since their requests would get past the route; downloads and all
  permissions are off; dialogs are dismissed; a link that opens a new tab is followed in the same one.
- Elements are numbered with a `data-nc-ref` attribute each time a page is read. A shopper types only into
  an element marked as a search box, and only its own postal code into one marked as a postal code box;
  both are recognised from the element's type, role, name, label and placeholder.
- `blockReasons` gains `payment_host`.
- Tested in local Chromium against a fixture store that records every request it receives, so tests prove
  blocked requests never reached it (62 tests). One opt-in test starts a real Daytona sandbox; it passed in
  68 s, including building the image.

Notes from building sections 2 and 3:

- `messageSchema` and its values are in `packages/shared/src/schemas/message.ts`; the visit's statuses and
  outcomes are in their own `visit.ts`. `messageSchema` is a discriminated union on `type`, with `info` split
  by `role`, so a thought has no `data` and a system note must have an `event`. It also caps `text` at 2,000
  characters, accepts only http(s) page URLs, and fills a missing `url` or `data` with null.
- `messages` has a composite foreign key `(persona_id, scan_id)` → `personas(id, scan_id)`, so a message's
  persona always belongs to its scan; `personas` gains `unique(id, scan_id)` for it. Drizzle generated the
  unique constraint after the foreign key that needs it, so migration `0009_soft_marvex.sql` was reordered by
  hand.
- `screenshots.filename` is unique, since it names one image in storage.
- Two more `personas` checks than listed below: a running or finished visit needs `visit_started_at`
  (`personas_visit_started_has_time`), and the outcome check also requires `finished`.
- The API returns the new visit columns on personas already (null until visits exist).

Follows the `personas` work. Each ready shopper is sent through the merchant's real store, in a real
browser inside its own Daytona sandbox, and stops at the point of deciding whether to buy. Everything the
shopper thinks, does and runs into is saved as an ordered list of **messages**, with **screenshots** as
evidence. The merchant reads the messages as the shopper's story of their visit, the report counts them,
and in v2 a merchant chats with the shopper by adding to the same list.

## Words

- **Visit**: one shopper's one trip through the store. A persona has at most one visit in v1, so the
  visit's state lives on the persona, not in a table of its own.
- **Message**: one entry in a shopper's story: a thought, an action, an issue, the decision, or an error.
  In v2 also a chat line.
- **Screenshot**: an image of the page as the shopper saw it, attached to a message as evidence.

## Hard rules for this feature

From `AGENTS.md`. Each is enforced in code, never only in the prompt.

- **Never transact.** The browser blocks cart, checkout, account, login, sign-up and subscribe pages, every
  non-GET request the page makes, and typing into anything other than a search box or a delivery (postal
  code) checker. The model has no tool that can submit a form.
- **Authorised stores only.** In production, no visit starts for a store whose ownership is not verified (open
  question 1). Development skips the check, but runs only against stores we may test.
- **Respect automated-visitor rules.** Every navigation passes `robots.txt` (the scan's `checkAvailability`)
  and one rate limiter **per store**, shared by all of that store's shoppers.
- **Budgets are enforced by the runner.** `max_pages` and `max_products_opened` are counted in code. When
  one runs out, the visit ends as `ran_out_of_time`, which is never the same as `not_buying`.
- **Evidence or it didn't happen.** Every issue and decision has the `url` of a page this visit loaded and
  at least one screenshot, both checked in code. The database also refuses an issue or decision without a
  `url`.
- **Honest reporting.** Messages are a simulated shopper's words. The UI labels them that way, and nothing
  turns them into real-customer percentages or predicted conversion.

## 1. What a visit produces

An example, as the merchant will read it.

| Role    | Type            | Text                                                                    | Screenshot |
| ------- | --------------- | ----------------------------------------------------------------------- | ---------- |
| system  | `info`          | Started on mobile, with time for 20 pages and 10 products.              |            |
| persona | `info`          | I need a silver coin under ₹8,000 within five days. I'll search first.  |            |
| persona | `action`        | Searched for "silver coin".                                             |            |
| persona | `ux_issue`      | There's no way to filter results by price on my phone.                  | ✓          |
| persona | `action`        | Opened "Pure Silver Coin".                                              |            |
| persona | `content_issue` | It says 10 kg for ₹1,000. That must mean 10 g, but I can't be sure.     | ✓          |
| system  | `error`         | Blocked a request to `/cart/add` (not allowed for simulated shoppers).  |            |
| persona | `decision`      | Not buying: I couldn't trust the weight, and I found no returns policy. | ✓          |

The messages are the record. The report (a later plan) is built from the issue and decision messages.

## 2. Shared values and Zod schemas (`packages/shared/src/schemas/message.ts`)

```ts
export const messageRoles = ['persona', 'system'] as const; // v2 adds 'user'
export const messageTypes = [
  'info',
  'action',
  'content_issue',
  'ux_issue',
  'decision',
  'error',
] as const;

export const visitStatuses = ['queued', 'running', 'finished', 'failed'] as const;
// `ran_out_of_time` and `stopped` are set by code, never by the model.
export const visitOutcomes = ['would_buy', 'not_buying', 'ran_out_of_time', 'stopped'] as const;
```

- **Types.** `info` is a thought, or (from `system`) a note such as "started" or "ran out of time".
  `content_issue` is information on a page that is missing, wrong or contradicts itself (a size chart that
  isn't there, "10 kg for ₹1,000"). `ux_issue` is navigation, search or filtering getting in the way. A
  product turned down on price or fit is a `decision` with reasons, not an issue. `error` is from `system`
  only: something our safety rules blocked, or a page that failed to load.
- **`messageSchema`** is a discriminated union on `type` that checks `data` (below) on every write. The
  database cannot check JSON fields, so every write goes through it, as with personas.

### `data` by type

`data` holds only what the report needs to count; `text` is what people read.

| Type                        | `data`                                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `info` (system)             | `{ event: 'started' \| 'ran_out_of_time' \| 'stopped', pagesLoaded?, productsOpened? }`                                              |
| `info` (persona)            | none                                                                                                                                 |
| `action`                    | `{ kind: 'open' \| 'click' \| 'search' \| 'filter' \| 'scroll' \| 'back' \| 'check_delivery' }`                                      |
| `content_issue`, `ux_issue` | `{ fixable: boolean, product?: { name, url, price? }, blockedOnPage?: true }`                                                        |
| `decision`                  | `{ outcome: 'would_buy' \| 'not_buying', product?: { name, url, price? }, reasons: string[] }`                                       |
| `error`                     | `{ reason: 'blocked_path' \| 'non_get' \| 'typing' \| 'robots_disallowed' \| 'off_site' \| 'http_error' \| 'unreachable', method? }` |
- `fixable` keeps fixable problems apart from simple mismatches, as `AGENTS.md` asks. The model sets it.
- `blockedOnPage` is set by code when our own guard blocked a request on that page, so an issue our
  blocking may have caused (a delivery checker that needs POST) is flagged for review, not blamed on the
  store.

## 3. Database (`packages/db/src/schema/`)

Two new tables, and visit columns on `personas`.

### `messages.ts`

| Column       | Type                     | Notes                                                    |
| ------------ | ------------------------ | -------------------------------------------------------- |
| `id`         | uuid pk, `uuidv7()`      | Time-ordered, so `order by id` is the order of the story |
| `scan_id`    | uuid → scans, cascade    | For a scan's messages in the report                      |
| `persona_id` | uuid → personas, cascade | The shopper the conversation is with                     |
| `role`       | text                     | `messageRoles`                                           |
| `type`       | text                     | `messageTypes`                                           |
| `text`       | text                     | Non-empty                                                |
| `url`        | text null                | The page it happened on                                  |
| `data`       | jsonb null               | Checked by `messageSchema`                               |
| `created_at` | timestamptz              | For display only, never for ordering                     |
- Index `(persona_id, id)`: reading a shopper's messages in order and polling with `?after=<id>`.
- Index `(scan_id, type)`: the report reading a scan's issues and decisions.
- Checks: `role` and `type` in their lists; `length(trim(text)) > 0`; `data` null or an object;
  `type <> 'error' or role = 'system'`; `url is not null` when `type` is `content_issue`, `ux_issue` or
  `decision`.
- **Append only.** Messages are never edited. Each shopper has one writer (its runner), so `uuidv7()` from
  that one connection keeps them in order. If messages are ever saved in one multi-row insert, generate the
  ids in code in the order wanted.

### `screenshots.ts`

| Column       | Type                     | Notes                                       |
| ------------ | ------------------------ | ------------------------------------------- |
| `id`         | uuid pk                  |                                             |
| `message_id` | uuid → messages, cascade | A message can have more than one            |
| `filename`   | text                     | Key in screenshot storage (open question 2) |
| `caption`    | text null                | E.g. "Product page, weight and price"       |
| `created_at` | timestamptz              |                                             |

Index on `message_id`. Deleting a message's row does not delete the file; the service deletes files when it
deletes a visit's messages (section 6).

### New columns on `personas`

`status` already means "description written", so the visit gets its own columns. All are null until the
visit is started.

| Column                | Type             | Notes                                     |
| --------------------- | ---------------- | ----------------------------------------- |
| `visit_status`        | text null        | `visitStatuses`                           |
| `visit_outcome`       | text null        | `visitOutcomes`; required when `finished` |
| `visit_error_kind`    | text null        | Required when `failed`                    |
| `visit_error_message` | text null        |                                           |
| `visit_started_at`    | timestamptz null |                                           |
| `visit_finished_at`   | timestamptz null | Set when finished or failed               |

Checks: `visit_status` in its list; `visit_outcome` null or in its list and set only when `finished`;
`failed` needs `visit_error_kind`; a visit can start only on a `ready` persona.

Pages and products used are not columns: the runner counts them in memory and writes them in the closing
`system` `info` message.

### Migration

One generated migration for both tables and the new columns. `uuidv7()` is built into Postgres 18, so
`messages.id` defaults to `uuidv7()` rather than using `defaultRandom()`.

## 4. The sandbox and browser

Each shopper gets its **own Daytona sandbox**, which runs only the browser. Everything else (the guard,
device emulation, screenshots, the agent and every rule) runs in our own Node process and drives that
browser remotely. Daytona's client and the browser code go in a new `packages/sandbox`, which the API uses.

### How the pieces connect (settled by a spike, November 2026)

- **Image.** `mcr.microsoft.com/playwright:v1.65.0-noble` with `playwright@1.65.0` installed, built once by
  `daytona.create({ image })`. The first build took about 40 s; after that a sandbox starts in 1–5 s. The
  Playwright version in the image and in our `playwright-core` must match exactly.
- **Browser server.** In the sandbox, `npx playwright run-server --port 3000 --host 0.0.0.0`, started in its
  own process session (Daytona runs a session's commands one after another, so a long-running server needs
  a session to itself). Wait until it answers on the port before connecting.
- **Connection.** Our process calls `chromium.connect()` on the sandbox's preview URL for port 3000 (`wss://…`).
  `getSignedPreviewUrl(port, seconds)` puts the token in the URL, so no header is needed and the sandbox is
  never made public. Connected about 9 s after asking for a sandbox.
- **Node only.** `chromium.connect` hangs under Bun 1.3.14 and connects in about 2 s under Node, which is why
  the repo moved to Node (`docs/plans/node-migration.md`).
- **SDK.** `@daytona/sdk` (0.231 at the time; `@daytonaio/sdk` publishes the same version). Sandboxes are
  created `ephemeral` and deleted when the visit ends.
- **What the spike confirmed.** `context.route` set on our side blocks requests made by the page's own
  scripts (a `POST /cart/add` from `fetch`) and navigations (`/checkout`); the store never saw them. Pixel 7
  emulation gave an Android user agent, touch and its pixel ratio; Desktop Chrome gave 1280×720. Full-page
  and element screenshots came back as bytes (about 165 KB for a full mobile page as JPEG; use
  `scale: 'css'` to keep mobile ones smaller). The sandbox could reach public sites.

- **Lifetime.** One sandbox per visit: created when the visit starts, deleted when it ends, fails or is
  recovered. No cookies or storage carry between shoppers.
- **Device.** Playwright emulates the persona's device: an Android phone profile for `mobile` (screen,
  user agent, touch) or Desktop Chrome. Locale and time zone come from the persona's country (`en-IN`,
  `Asia/Kolkata`). No geolocation, notification or other permission is granted. Headless.
- **Guard on our side** (`context.route('**/*')`, applied over the remote connection), on every request:
  - Navigations: same store only, `BLOCKED_PATH` (moved out of `fetch-page.ts` so both share one list),
    and `robots.txt`.
  - Any non-GET/HEAD request is aborted, which blocks add-to-cart, sign-up, newsletter and checkout calls
    even when made by script.
  - Known payment and checkout hosts are aborted.
  - Off-site GETs for images, fonts and scripts are allowed, so pages render.
  - Every abort becomes a `system` `error` message.
- **Rate limit in our process.** Before each action that may navigate, the browser code waits for a turn
  from the per-store limiter, so all shoppers of one store share it. Waiting does not count against the
  shopper's time.
- **Actions** the model can take, each by element reference from the latest page view: `open(url)`,
  `click(ref)`, `search(text)` (only into a search box), `choose(ref, option)` for filters and sort,
  `check_delivery(ref)` (types only the persona's own postal code), `scroll`, `back`. No free-form typing,
  no submit.
- **What the model sees** after each action: URL, title, readable text (capped like `fetch-page`'s
  `MAX_TEXT_CHARS`) and the interactive elements with references. No screenshots go to the model in v1.
- **Product pages** are recognised in code (JSON-LD `Product`, `og:type=product`, or the platform's
  product path) so `max_products_opened` is counted the same way for everyone.
- **Budgets.** Every page load and in-page URL change counts toward `max_pages`; every distinct product
  page toward `max_products_opened`. Over budget, the action is refused and the visit ends.

### Screenshots

Taken by code, never left to the model to remember.

- After every action that loads or changes the page (navigation, click, filter, accordion, variant,
  delivery check), code takes a full-page screenshot and keeps it for the length of the visit (in memory or
  a temporary file on our side), labelled with the page's URL and the action it followed.
- When the shopper reports an issue or decision, it names the page (by URL) and optionally the element it
  means. Code attaches the latest screenshot of that page, and an element screenshot (`locator.screenshot()`)
  when the page is still open. An issue about a page seen earlier still gets the right image.
- When the visit ends, only screenshots attached to a message are saved to storage. The rest are thrown
  away.
- Daytona's own Computer Use screenshot is not used: it captures the virtual desktop, not the emulated
  phone screen, and only what is visible.

## 5. The shopper agent (`packages/ai/src/agents/shopper.ts`)

A tool loop, like the existing agents, running in the API and driving the sandbox's browser.

- **Instructions** (the system prompt): the persona's `description`, then fixed rules: think aloud in short first-person
  sentences, stop at the decision, never try to buy or sign up, report issues only about pages you saw, and
  don't go looking for faults.
- **Tools**: the browser actions in section 4, plus `report_issue(type, text, url, fixable, product?,
  element?)` and `decide(outcome, text, url, product?, reasons)`. Each tool writes its message before it
  returns, so a crash keeps what was written. Text the model writes between tool calls is saved as a
  `persona` `info` message; each browser action is saved as an `action` message with its `url`.
- **Checks in code**: an issue's or decision's `url` must be a page this visit loaded; a decision's product
  must be a product page this visit loaded; a screenshot must be attached.
- **Context.** `prepareStep` keeps only the latest page view in full and shortens older ones to a line
  (title and URL). The shopper's own messages stay, as its memory.
- **Ending.** The visit finishes when `decide` is called (`would_buy` or `not_buying`), when the budget
  runs out (`ran_out_of_time`; the shopper may write one last `info` without browsing), or when a step or
  time cap is hit (`stopped`).

## 6. Runner, service and routes (`apps/api`)

- `services/visits.ts`: `start(scanId)`, `messages(personaId, { after })`.
- `lib/visit-runner.ts`: an in-process queue, like the persona runs. A few visits at once (set in env),
  each in its own sandbox, one rate limiter per store.
- **Starting** follows the personas rule: every ready persona of the scan gets one visit, once. A repeat
  request re-runs only failed visits, deleting their messages and screenshot files first (a failed visit is
  not a story), and does nothing when none failed.
- **Recovery**: `failInterruptedRuns` also fails visits left `queued` or `running` (`interrupted`). Their
  sandboxes delete themselves once idle.
- **Scan status** on the web gains "Shoppers visiting" and "Visits finished", worked out from the visit
  counts `GET /scans` now returns. "Report ready" comes with the report.

Routes, under `/rest/v01`:

- `POST /scans/:id/visits`: start the scan's visits. 409 when no persona is ready, or, in production, when
  the store is not verified.
- `GET /scans/:id/personas` and `GET /personas/:id` also return the visit columns.
- `GET /personas/:id/messages?after=<id>`: messages in order, each with its screenshots. `after` lets the
  web poll while the visit runs.
- `GET /screenshots/:id`: the image.

## 7. Web (`apps/web`)

A shopper's page shows its messages as a conversation: thoughts as speech, actions as small timeline rows,
issues as cards with their screenshot and page link, and the decision at the end. It polls while the visit
runs. Copy says "simulated shopper" throughout.

## 8. Ready for v2 chat

v1 builds none of this, but nothing in v1 has to change for it.

- Several users may chat with the same shopper, each in their own conversation, all after the same visit.
- v2 adds `messages.user_id` (nullable, → `users`) and the role `user`. `user_id` says whose conversation a
  message belongs to, not who wrote it: the user's messages and the shopper's replies in one chat share it.
  Visit messages keep `user_id = null` and are shared by everyone.
- One user's conversation: `where persona_id = $1 and (user_id is null or user_id = $2) order by id`. Add
  an index on `(persona_id, user_id, id)`.
- No chat before the visit is finished, so chat messages never fall between visit messages. Every query
  filters by `user_id`, so no user sees another's chat, and the shopper's memory in a chat is the visit plus
  that user's messages only.
- Every conversation with a shopper starts with the same visit messages, so they can be cached once as a
  shared prompt prefix.
- If users later want several chats with one shopper, a `conversations` table replaces `user_id` on chat
  messages. Not before someone asks.

## 9. Tests

Beside `src/`, mirroring it, as `AGENTS.md` asks.

- `packages/shared`: `messageSchema` per type; issues and decisions without a `url` rejected; `error` only
  from `system`.
- `packages/db`: the checks on `messages` and the visit columns; `uuidv7()` ids sort in insert order.
- `packages/sandbox` and the browser guard, against a local fixture store (a small Node server): checkout
  and cart blocked, POST from script blocked, typing into a non-search input refused, robots.txt honoured,
  budgets counted, mobile emulation sets screen and user agent, product pages recognised, a screenshot taken
  after a click that opens an accordion.
- `packages/ai`: the shopper's tools with a fake browser and a mock model; an issue naming a page not
  loaded is rejected; text between tool calls saved as `info`.
- `apps/api`: start once, repeat re-runs only failed (and deletes their files), recovery, routes, `after`
  paging.

## 10. Order of work

1. Schemas, tables and the `personas` columns, with the migration.
2. Sandbox and browser guard, with tests. The guard is the riskiest part, so it comes before the agent.
3. Shopper agent and screenshots.
4. Runner, service and routes.
5. Web pages.
6. The report (a separate plan).
7. Ownership verification (open question 1), before production.

## Out of scope

The report and its counts, more than one visit per persona, v2 chat, comparing visits across scans, saving
page text.

## Decisions

- **Two tables, not four.** No `visits` table (one visit per persona, so its state is on `personas`) and no
  saved page text (screenshots are the evidence).
- **`persona_id` is the conversation, `role` is the author.** Never one id column that can mean either.
- **Order by `uuidv7()` ids, no `seq`.** `created_at` alone ties within a transaction.
- **`data` jsonb on messages**, so the report counts outcomes, fixable issues and products without reading
  the text back with a model.
- **Code takes screenshots**, after every page change, and keeps only those attached to a message.
- **v2 chat** is per user per shopper, keyed by a nullable `user_id`.
- **The sandbox runs only the browser.** Our Node process connects with `chromium.connect` over a signed
  preview URL and keeps the guard, emulation, screenshots, agent and rate limiter. No secrets go into the
  sandbox.

## Open questions

1. **Ownership verification (production only).** Development runs without it. Before launch, production
   needs a check before `POST /scans/:id/visits`. Suggested: a token the merchant places as a `<meta>` tag or
   at `/.well-known/nullcommerce.txt`.
2. **Screenshot storage.** Local disk (`SCREENSHOTS_DIR`) in development; which object store in production?
3. **Concurrency and cost.** How many visits may run at once, and a step and token cap per visit.
