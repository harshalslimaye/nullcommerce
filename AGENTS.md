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
- **Authorised stores only.** Only run against stores the merchant owns or is authorised to test. Verify ownership before any run.
- **Respect automated-visitor rules.** Honour `robots.txt` and the store's rules for bots, and rate-limit requests.
- **Honest reporting.** Results are counts of simulated shoppers ("4 of 10 simulated shoppers…"). Never present them as real-customer percentages, predicted conversion rates, or guaranteed sales impact. Phrase recommendations as things to test, not promises. This applies to UI copy, reports, exports and model output alike.
- **Evidence or it didn't happen.** Every finding must reference the page(s) it came from. Drop or flag findings that have no supporting evidence.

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

Early build. The monorepo, tooling and database are set up. The database has five tables: `scans`, `templates` (a library of shopper identities that a later per-scan persona will reference), `reviews` (real shoppers' reviews from public datasets, loaded by hand, that a later step rewrites into a persona's past experiences), and `countries` and `payment_methods` (heuristic candidate payment methods per country, loaded from `packages/db/data/payment-methods.json`, that a persona's payment preference is drawn from; not market data). The API serves, under `/rest/v01`:

- `GET /health`
- `GET /scans`, `GET /scans/:id` and `POST /scans`
- `GET /templates`, filtered with a subset of OData `$filter` (e.g. `?$filter=age ge 25 and gender eq 'female'`) and paged with `$top` (default 100, at most 1000) and `$skip`
- `GET /reviews`, filtered and paged the same way (`sentiment`, `category`, `source`); the table is empty until data is loaded
- `GET /payment-methods`, filtered and paged the same way (`country`, `code`, `type`, `branded`, `source`)

## Commands

First-time setup: `cp .env.example .env`, then `bun install` and `bun run db:up`.

`bun install` also installs the Lefthook git hooks (`lefthook.yml`). Before every commit they run Biome on the staged files and the full test suite; the commit is blocked if either fails. Fix the problem rather than skipping the hook.

All commands run from the repo root.

- `bun run dev`: start the API with reload on save (http://localhost:3000)
- `bun run test`: run every workspace's tests
- `bun run typecheck`: type-check every workspace
- `bun run lint`: lint and format check (Biome)
- `bun run format`: apply Biome fixes and formatting
- `bun run db:up` / `bun run db:down`: start or stop Postgres 18 in Docker
- `bun run db:generate`: generate a migration from schema changes
- `bun run db:migrate`: apply migrations
- `bun run db:load-templates <file> [--source <name>] [--dry-run]`: load a JSON Lines persona dataset into `templates` (age 18 to 80 only). Safe to re-run. Use `--dry-run` first; it prints counts only
- `bun run db:load-payment-methods <file> [--dry-run]`: load the payment methods seed file (`packages/db/data/payment-methods.json`) into `countries` and `payment_methods`. Safe to re-run. Use `--dry-run` first; it prints counts only

Single test file: `cd apps/api && bun test tests/routes/health.test.ts`. Filter by test name with `bun test -t "responds with ok"`.

## Architecture

Bun workspaces monorepo. Apps are things that run; packages are imported by apps.

- **`apps/api`** (`@nullcommerce/api`): Hono server. `src/app.ts` builds the app and exports `AppType` for Hono's typed client; `src/index.ts` starts the server. Each route group lives in `src/routes/` and is mounted in `app.ts`.
- **`packages/db`** (`@nullcommerce/db`): Drizzle ORM with postgres.js. Tables go in `src/schema/`, one file per table, re-exported from `src/schema/index.ts`. Migrations are generated into `drizzle/`. `createDb(url)` takes the URL explicitly so tests can point at the test database.
- **`packages/shared`** (`@nullcommerce/shared`): Zod schemas and inferred types used across workspaces, such as `storeProfileSchema` for the `scans.profile` column. Must stay browser-safe: Zod is its only dependency and it imports no other workspace. Schema files group related schemas together (e.g. `schemas/store.ts`), with all the inferred types (`z.infer`) together at the bottom.

- **`packages/ai`** (`@nullcommerce/ai`): the AI side of a scan. `src/agents/` holds the agents (categoriser, identity, market), `src/lib/` the store-reading helpers (availability and robots.txt, page fetching, origin resolution, price ranges), `src/providers/` model settings (xAI), and `src/shared/` what several agents use (agent helpers, `ScanError`). Everything is exported from `src/index.ts`. The API wires these together in `apps/api/src/lib/run.ts`.

Internal packages are referenced with `workspace:*` and export their `.ts` source directly; there is no build step.

Configuration lives at the root: `tsconfig.base.json` (each workspace extends it), `biome.json`, `docker-compose.yml` and `.env`. Workspace scripts load the root `.env` with `--env-file=../../.env`. Docker Compose creates two databases: `nullcommerce` for development and `nullcommerce_test` for tests.
