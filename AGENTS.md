# AGENTS.md

Guidance for coding agents (and humans) working in this repository.

## Note

DON'T READ personas-titled.jsonl directly. It has 200000+ rows, it'll exhaust my tokens

## What Null Commerce is

Null Commerce helps online store owners see their store the way their shoppers do, and find out why people leave without buying. It sends fictional shoppers through a merchant's real store and reports which products they nearly bought, why they didn't, and what the merchant could fix.

### How it works

1. **Scan the store.** The merchant enters their store's address. The platform reads the store to understand what it sells, at what prices, how it presents itself, and who it's likely to appeal to.
2. **Choose the shopper mix.** The platform suggests which kinds of shoppers to simulate: ages, life stages, budgets, and reasons for buying (gift, replacement, upgrade, treat). The merchant can adjust the mix.
3. **Create simulated shoppers.** Each fictional shopper gets a background, a budget, a device, and a concrete mission, e.g. "a gift for my sister's birthday next week, under a set amount, shopping on a phone".
4. **Send them through the store.** Each shopper browses the real store the way a person would: searching, filtering, comparing products, reading pages. Each one stops at the point of deciding whether to buy.
5. **Report what they ran into.** Every shopper reports:
   - products they considered but rejected, and why
   - information they couldn't find
   - prices that didn't feel worth it
   - pages that were hard to navigate, search or filter

   Each finding points to the page where it happened and, where it applies, says what would have changed the shopper's mind.

### What merchants get

- **Product-level reasons for rejection**, not just a conversion number.
- **Fixable problems kept apart from simple mismatches.** A missing size chart is fixable; a shopper who wanted something else is not.
- **Evidence for every finding**, tied to the pages actually visited.
- **Honest counts**, e.g. "4 of 10 simulated shoppers…".

## Hard rules

These are product requirements, not nice-to-haves. Enforce them in code (browser layer, job runner, API), never only in model prompts.

- **Never transact.** Simulated shoppers must never place orders, enter payment details, create accounts, log in, subscribe, or submit any form that changes store state. Checkout, payment, account and sign-up flows must be blocked at the browser/network layer.
- **Authorised stores only.** Only run against stores the merchant owns or is authorised to test. In production, verify ownership before any run; development skips the check but still runs only against stores we may test.
- **Respect automated-visitor rules.** Honour `robots.txt` and the store's rules for bots, and rate-limit requests.
- **Honest reporting.** Results are counts of simulated shoppers ("4 of 10 simulated shoppers…"). Never present them as real-customer percentages, predicted conversion rates, or guaranteed sales impact. Phrase recommendations as things to test, not promises. This applies to UI copy, reports, exports and model output alike.
- **Evidence or it didn't happen.** Every finding must reference the page(s) it came from. Drop or flag findings that have no supporting evidence.

## Personas

Decisions on how a simulated shopper's details are chosen. Anything not listed here is still open.

- **Country comes from the scan, not the persona generator.** A persona's country is the scan's `market.country`, which the merchant confirms (and may change) when choosing the shopper mix. When the scan found no country, no personas are created until the merchant picks one. Never fall back to a guess, and never work out the country from the currency alone. Country is stored on each persona, not only on the scan.
- **One country per scan.** Every persona in a scan has the same country. Spreading shoppers across countries is not supported in v1.
- **v1 supports India (`IN`) only.** A scan whose country is anything else cannot create personas; there is no fallback. A supported country needs a Faker locale (`en_IN` for India), full postal codes in GeoNames, and a payment methods list made for that country (`payment_methods_basis = 'specific'`); add a country only when it has all three.
- **The name comes from Faker** (`@faker-js/faker`), using the locale for the persona's country. The first name matches the persona's `gender`. It is generated in code, never by a model.
- **City, region and postal code come together from GeoNames,** never from Faker, whose city and zip are random and need not match. All three come from the GeoNames postal code file for the country (`IN.txt`), with one row per postal code. `city` is the sub-district listed most often for that code, and `region` is its state. Coordinates in the file are not used, because many are district centres. Because the values are real, a shopper may use the postal code to check delivery. GeoNames data is CC BY 4.0 and must be credited.
- **Faker is seeded at runtime**, when a scan's personas are generated. The values are saved with the persona, and the saved persona is the record. Don't expect a rebuild to reproduce them.
- **Device is `mobile` or `desktop`, split 50/50** across a scan's shoppers. The browser emulates the device (screen size, user agent, touch), so it is never only a label in the prompt.
- **Payment preference is drawn from the persona's country list** in `payment_methods`, with an equal chance for each method by default. `position` is never a weight. The preference is only checked against what the store shows outside checkout, never used to pay (see `docs/plans/payment-methods-table.md`).
- **Browsing limits (`max_pages`, `max_products_opened`) stand for how much time the shopper has.** They belong to the persona and can differ between shoppers. The runner stops a shopper at the limit, and the report keeps "ran out of time" apart from "decided not to buy". Each persona gets one of four tiers, picked at random on its own with an equal chance for each, so a scan's mix varies from run to run and all its shoppers may share one tier:

  | Tier       | `max_pages` | `max_products_opened` |
  | ---------- | ----------- | --------------------- |
  | `quick`    | 10          | 5                     |
  | `normal`   | 20          | 10                    |
  | `thorough` | 30          | 15                    |
  | `casual`   | 50          | 25                    |

- **The v1 mission has exactly six fields:** `product_interest`, `budget` (`min`, `max`, `currency`), `needed_within_days`, `product_preferences`, `constraints` and `must_confirm`. There is no reason-for-buying field (gift, replacement, upgrade, treat) or gift recipient in v1, even though "How it works" mentions them.

  **Planned: a reason for buying.** Without one, many realistic shoppers read as wrong, because nothing says why they are there: a shopper with no children on a baby store (a gift, or expecting), a taxi driver on a 3D printer store (a hobby, or a side business). The persona writer may not invent family circumstances or motivations, so it cannot explain them. The fix is a mission field drawn in code, never by a model, such as `own_use`, `own_hobby`, `side_business`, `gift` (with a recipient), `for_family`, `replacement` or `upgrade`, picked from the reasons that fit the store. The scan may suggest which reasons fit, as a fact the merchant confirms. It also changes how a shopper shops (a gift buyer cares about delivery and returns, a hobbyist about specs), so visits find different things. It means a new `personaSchema` version and changing this rule. Prefer it to filtering shoppers by occupation, marital status or children, which would cut real buyers (expecting parents, hobbyists) instead of explaining them.
- **`product_interest` is the name of one of the scan's categories** (`scan.profile.categories`, see `categorySchema` in `packages/shared/src/schemas/store.ts`), picked at random in code, never by a model. So the shopper only ever looks for something the store was seen to sell. It is as specific as the category (e.g. "Watches"), and is not narrowed to a single product in v1.
- **`budget` comes from that category's `priceRange` and the persona's `income_level`,** worked out in code. The range is split into one band on a log scale per income level the scan's shoppers were drawn from (five when there is no income filter), from the lowest (cheapest) to the highest, and the budget is the persona's band, so every price in the range still has a shopper. There is no random shift, so the budget always lies within the category's range. Amounts are rounded to two significant figures, and `currency` is the scan's `market.currency`.
- **`must_confirm` holds only product-agnostic checks,** from this fixed list, grouped for reports. Anything about the product itself (size, material, specs) belongs in `constraints`. Payment is covered by `payment_preference`, not here.
  - `pricing_and_availability`: `shipping_cost`, `discount_validity`, `stock_availability`
  - `delivery_and_fulfillment`: `delivery_date`, `shipping_method`, `tracking`
  - `returns_and_after_sales`: `returns_policy`, `exchange_policy`, `cancellation_policy`
  - `trust_and_credibility`: `reviews`, `customer_photos`, `seller_reputation`
  - `customer_service`: `customer_support`

- **A persona is one versioned JSON document (`personaSchema`) in `personas.persona`,** so its shape can change without a migration, with its description beside it in `personas.description`. Bumping `version` means adding a way to read older documents: `readPersona` turns any saved version into the current one, and the API returns only the current one. Version 2 added `identity.region`; version 1 documents read with `region: null`. Values are copied into the document, with no foreign keys to `locations` or `payment_methods`.
- **`description` is Markdown, built in code** from the saved facts and what the model writes. It has a fixed opening sentence and headings, and no front matter. The model writes only `product_preferences`, `constraints`, `past_experiences`, `about_you` and `how_you_shop`, and it never chooses a fact. A persona has no email, street address or phone number.
- **The occupation in the description's opening sentence comes from a lookup,** `packages/shared/src/lib/occupation-phrases.json`, written once and reviewed, never from a model at runtime. A new occupation in `templates` needs an entry there.
- **A scan gets its shoppers only once.** A repeat request writes its failed shoppers again and leaves the rest alone, and does nothing when none failed. It never adds shoppers, so `count` is ignored.
- **A location is drawn with an equal chance per postal code,** so cities with more codes are more likely.
- **A scan's shoppers are drawn from an audience: age range, gender and income levels,** each optional (null means no filter). See `docs/plans/shopper-audience.md`.
  - The Audience agent suggests it during the scan (`profile.audience`), from what the store shows. Age is the range most of the store's buyers fall in, from what it sells and who its pages speak to (starting at an age check's age), at least 20 years wide, and null only for stores bought from across all adult ages (groceries, general stores). Gender and income stay strict: gender only from the store's own words, income only from prices against the market. A failed suggestion is null and never fails the scan.
  - The merchant confirms or changes it before shoppers are created; it is a scan-level fact, like the country. The model never picks a shopper.
  - Every filter is hard: every shopper is inside the audience. Income levels are at least two, next to each other. If too few templates match, the draw drops the age range, then the income levels, and says so; gender is never dropped.
  - Occupation, marital status and children are never filtered: they cut real buyers instead of explaining them (see the planned reason for buying).
  - What the shoppers were drawn from is saved once on the scan (`shopper_audience`, with what was dropped) and shown wherever their counts are, with who chose it and that it describes the simulated shoppers, not real customers.
- **`needed_within_days` is drawn from 2, 3, 5, 7, 14 or 30, and `must_confirm` has 3 to 5 items,** each with an equal chance.
- **`past_experiences` come from three reviews:** one negative, one positive and one of any sentiment. They are rewritten, never quoted.

## Git and commits

- **Never commit changes directly.** No coding agent may run `git commit` (or otherwise create commits, amend, or push) on its own. Leave changes in the working tree.
- **Manual review comes first.** The user reviews all changes by hand before every commit, and makes the commit themselves (or explicitly asks for it after review).

## Tests

- **Tests live beside `src/`, not inside it.** Every app (`apps/*`) and package (`packages/*`) has a `tests/` folder at the same level as its `src/` folder. Never put test files inside `src/`.
- **Mirror the `src/` structure.** The test for `src/schema/scans.ts` goes in `tests/schema/scans.test.ts`.
- **Name test files `*.test.ts`** (or `*.test.tsx` for screens).
- **Shared test helpers** go in that workspace's `tests/helpers/`.

```
packages/db/
├── src/
│   └── schema/
│       └── scans.ts
└── tests/
    ├── helpers/
    └── schema/
        └── scans.test.ts
```

## Project status

Early build. The monorepo, tooling and database are set up. The database has nine tables: `scans`, `templates` (a library of shopper identities that a later per-scan persona will reference), `reviews` (real shoppers' reviews from public datasets, loaded by hand, that a later step rewrites into a persona's past experiences), and `countries` and `payment_methods` (heuristic candidate payment methods per country, loaded from `packages/db/data/payment-methods.json`, that a persona's payment preference is drawn from; not market data), and `locations` (real city, region and postal code rows from GeoNames per country, loaded from `packages/db/data/locations.json`, that a persona's location is drawn from), and `personas` (the simulated shoppers of a scan, each a versioned JSON document plus a Markdown description, with the state of its one visit to the store in `visit_*` columns), and `messages` and `screenshots` (a shopper's visit as an ordered story of messages, with screenshots as evidence; see `docs/plans/shopper-visits.md`; written by the visit runner). The API serves, under `/rest/v01`:

- `GET /health`
- `GET /scans` (newest first), `GET /scans/:id` and `POST /scans`. Each scan has `createdAt`, `shoppers`, a count of its personas by state (`total`, `ready`, `failed`, `loading`), and `visits`, a count of their visits by state (`queued`, `running`, `finished`, `failed`). Its `profile` is always the current version (`readProfile`), with `audience`, who the store's shoppers are likely to be as the Audience agent suggested it (null when it gave no valid answer, or for scans from before it), and `shopperAudience` is who its shoppers were actually drawn from (null until they are created; see `docs/plans/shopper-audience.md`)
- `GET /templates`, filtered with a subset of OData `$filter` (e.g. `?$filter=age ge 25 and gender eq 'female'`) and paged with `$top` (default 100, at most 1000) and `$skip`
- `GET /reviews`, filtered and paged the same way (`sentiment`, `category`, `source`); the table is empty until data is loaded
- `GET /payment-methods`, filtered and paged the same way (`country`, `code`, `type`, `branded`, `source`)
- `GET /locations`, filtered and paged the same way (`country`, `city`, `region`, `postalCode`, `source`)
- `POST /scans/:id/personas` (optional `country`, `count` and `audience`) and `GET /scans/:id/personas`: create a scan's shoppers, which are written in the background, and list them. Shoppers are drawn from the `audience` given (age range, gender, income levels; null for no filter), else the scan's suggested one; budgets are split over its income levels. A repeat `POST` writes only the failed shoppers again, with the audience saved the first time
- `POST /scans/:id/visits`: start a visit for every ready shopper of the scan, run in the background (202 with `queued`). Each shopper visits once; a repeat runs only failed visits again, after deleting what they wrote. Needs a model key and `SCREENSHOTS_DIR`, and is refused in production until store ownership can be verified
- `GET /personas/:id`, with the state of the shopper's visit (`visitStatus`, `visitOutcome`…)
- `GET /personas/:id/messages` (optional `after`, a message id): the shopper's story of their visit in order, each message with its screenshots.
- `GET /screenshots/:id`: a screenshot's image, read from `SCREENSHOTS_DIR` (local files for now; where they live in production is still open)

Scans, shoppers and visits are finished by background runs inside the API process. Visits run at most `MAX_CONCURRENT_VISITS` (default 2) at once across all scans, each stopped after `MAX_VISIT_MINUTES` (default 20), with page loads to each store spaced by its robots.txt crawl delay or 1 s. A shopper's browser runs in a Daytona sandbox when `DAYTONA_API_KEY` is set, otherwise in local Chromium. A scan fails at once (`model_unavailable`) when no model key is set, and on startup the API fails anything still loading, and visits still queued or running (`interrupted`, `apps/api/src/lib/recover.ts`), since its run was lost. This assumes a single API process.

Shopper browsers are cleaned up however a visit ends: the visit runner closes its own, and on Ctrl+C, a reload or a crash the API closes all of its open browsers before exiting (`apps/api/src/lib/shutdown.ts`). On startup it also deletes every Daytona sandbox labelled `nullcommerce: shopper-browser` (`deleteLeftoverSandboxes`), for when the process was killed outright.

**Must be fixed before we introduce users (or run more than one API process, or share a Daytona key between environments):** startup cleanup deletes every labelled sandbox on the account and fails every queued or running visit, so a second process starting (another server, an overlapping deploy, dev on the production key) would kill other users' live visits. Before then:

- Label each sandbox with its visit (persona id) and environment, and name it after the visit.
- At startup, delete only this environment's sandboxes whose visit is no longer running in the database, never one for a live visit.
- Make `failInterruptedRuns` fail only the visits this process was running (record which process runs each visit), not every queued or running one.

The web app (`apps/web`) has the scans list, a scan's Overview, its Shoppers page and a page for each shopper's visit (`/scans/$scanId/shoppers/$shopperId`) so far, built from the Claude Design screens. The scans list starts a scan with `POST /scans` from its "New scan" dialog (also in its empty state), which asks for the store's address and for the merchant to confirm they own the store or may test it, then opens the new scan's Overview; that confirmation is the merchant's word, not ownership verification. The Overview creates shoppers with `POST /scans/:id/personas`, asking how many (1 to 50, 10 by default), who shops there (ages, gender and household income, prefilled from the scan's suggestion) and for a country when the scan found none; its "How we know" and country "Change" links are left out until the API keeps evidence and can change a scan's country. A scan's status there is worked out from the scan and its shopper counts: "Reading store", "Couldn't read store", "Check what we found" (no shoppers yet), "Creating shoppers", "Shoppers ready", "Shoppers visiting" and "Visits finished" (the design's "Report ready" waits for the report). Once shoppers are ready, the Overview sends them through the store with `POST /scans/:id/visits`, and sends failed visits again; the Shoppers page shows each shopper's visit state or outcome on their card. The shopper page shows the visit as a stream of messages (thoughts, actions, issues with screenshots, notes from our own code, and the decision), keeps "ran out of time" apart from "not buying", and polls while a visit is queued or running.

## Commands

Needs Node 22 (`.nvmrc`; `nvm use`) and pnpm (the version in `packageManager`). First-time setup: `cp .env.example .env`, then `pnpm install`, `pnpm --filter @nullcommerce/sandbox install-browser` (Chromium for the browser tests, about 100 MB) and `pnpm db:up`.

`pnpm install` also installs the Lefthook git hooks (`lefthook.yml`). Before every commit they run Biome on the staged files and the full test suite; the commit is blocked if either fails. Fix the problem rather than skipping the hook.

All commands run from the repo root.

- `pnpm dev`: start the API with reload on save (http://localhost:3000)
- `pnpm dev:web`: start the web app (http://localhost:5173). It proxies `/rest` to the API, so run `pnpm dev` too; set `API_URL` to use another API
- `pnpm test`: run every workspace's tests (Vitest), one workspace at a time because `db` and `api` share the test database
- `pnpm --filter @nullcommerce/sandbox test:daytona`: also run the test that starts a real Daytona sandbox (needs `DAYTONA_API_KEY`; costs money; visits only Books to Scrape, a site made for testing scrapers)
- `pnpm typecheck`: type-check every workspace
- `pnpm lint`: lint and format check (Biome)
- `pnpm format`: apply Biome fixes and formatting
- `pnpm db:up` / `pnpm db:down`: start or stop Postgres 18 in Docker
- `pnpm db:generate`: generate a migration from schema changes
- `pnpm db:migrate`: apply migrations
- `pnpm db:load-templates <file> [--source <name>] [--dry-run]`: load a JSON Lines persona dataset into `templates` (age 18 to 80 only). Safe to re-run. Use `--dry-run` first; it prints counts only
- `pnpm db:load-payment-methods <file> [--dry-run]`: load the payment methods seed file (`packages/db/data/payment-methods.json`) into `countries` and `payment_methods`. Safe to re-run. Use `--dry-run` first; it prints counts only
- `pnpm db:load-locations <file> [--dry-run]`: load the location seed file (`packages/db/data/locations.json`) into `locations`. Load payment methods first, because it needs the country to exist. Safe to re-run. Use `--dry-run` first; it prints counts only

Single test file: `cd apps/api && pnpm test tests/routes/health.test.ts`. Filter by test name with `pnpm test -t "responds with ok"`.

## Architecture

pnpm workspaces monorepo on Node 22. TypeScript runs with `tsx` (it allows the extensionless imports used throughout), tests with Vitest. Apps are things that run; packages are imported by apps.

- **`apps/api`** (`@nullcommerce/api`): Hono server. `src/app.ts` builds the app and exports `AppType` for Hono's typed client; `src/index.ts` starts the server. Each route group lives in `src/routes/` and is mounted in `app.ts`.
- **`apps/web`** (`@nullcommerce/web`): the merchant's web app. Vite, React, TanStack Router (file-based routes in `src/routes/`; `src/routeTree.gen.ts` is generated by the Vite plugin and committed), TanStack Query and Tailwind CSS v4. It calls the API through Hono's typed client (`src/lib/api.ts`), importing only the `AppType` type from `@nullcommerce/api`. The design tokens (light and dark) are CSS variables in `src/styles.css`, used as Tailwind colours such as `bg-card` and `text-stone`. Logic that shapes API data for screens lives in `src/lib/` as plain functions, so it can be tested without rendering.
- **`packages/db`** (`@nullcommerce/db`): Drizzle ORM with postgres.js. Tables go in `src/schema/`, one file per table, re-exported from `src/schema/index.ts`. Migrations are generated into `drizzle/`. `createDb(url)` takes the URL explicitly so tests can point at the test database.
- **`packages/shared`** (`@nullcommerce/shared`): Zod schemas and inferred types used across workspaces, such as `storeProfileSchema` for the `scans.profile` column. Must stay browser-safe: Zod is its only dependency and it imports no other workspace. Schema files group related schemas together (e.g. `schemas/store.ts`), with all the inferred types (`z.infer`) together at the bottom.

- **`packages/ai`** (`@nullcommerce/ai`): the AI side of a scan. `src/agents/` holds the agents (audience, categoriser, identity, market, persona writer, and the shopper, which drives a shopper's browser through one visit and hands each step's messages to a `record` callback), `src/tools/` the shopper's tools (one file per tool, sharing one visit's state in `visit.ts`), `src/lib/` the store-reading helpers (availability and robots.txt, page fetching, origin resolution, price ranges, and how a browser page is shown to the shopper), `src/providers/` model settings (xAI and OpenAI, picked with `AI_PROVIDER`), and `src/shared/` what several agents use (agent helpers, `ScanError`). Everything is exported from `src/index.ts`. The API wires these together in `apps/api/src/lib/run.ts`.
- **`packages/sandbox`** (`@nullcommerce/sandbox`): a simulated shopper's browser. `guard.ts` decides for every request whether it may go out (no writes, no cart, checkout, account or payment pages, nothing off the store, robots.txt), `shopper-browser.ts` drives one shopper's browser through a small set of actions (open, click, search, check delivery, choose, scroll, back) with the guard in front, page and product limits, and a screenshot after every action, `page-view.ts` reads what the shopper sees, `devices.ts` emulates the phone or desktop, and `providers.ts` starts the browser in a Daytona sandbox (Chromium only; our process connects with `chromium.connect`) or locally. Redirects are followed in our code so every hop passes the guard. Uses `playwright-core` at an exact version that must match the sandbox image.

Internal packages are referenced with `workspace:*` and export their `.ts` source directly; there is no build step.

Configuration lives at the root: `tsconfig.base.json` (each workspace extends it), `biome.json`, `docker-compose.yml` and `.env`. Scripts load the root `.env` with `--env-file` (`tsx` or `node`), and the `api` and `db` Vitest configs read it themselves; variables already set in the shell win. Docker Compose creates two databases: `nullcommerce` for development and `nullcommerce_test` for tests.
