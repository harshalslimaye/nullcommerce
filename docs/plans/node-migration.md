# Plan: move from Bun to Node

Status: built (not committed). All seven steps are done. Node 22 is pinned (`.nvmrc`, `engines.node:
"^22.12.0"`), by choice over the newer Node 26 LTS; `@types/node` stays at 22 to match.

Notes from step 6:

- pnpm 10.15.1 (the version installed here) is pinned in `packageManager`. `pnpm-workspace.yaml` lists the
  workspaces and lets only `esbuild` and `lefthook` run install scripts. `bun.lock` is deleted.
- `pnpm import` cannot read `bun.lock`, so versions were resolved fresh. 30 of 34 direct dependencies match
  what Bun had; four moved up within their ranges: `ai` 7.0.156 → 7.0.170, `@ai-sdk/xai` 5.0.32 → 5.0.43,
  `hono` 4.13.14 → 4.13.18, `@biomejs/biome` 2.6.3 → 2.6.7 (its schema URL in `biome.json` updated to match).
- No workspace imported an undeclared package, so pnpm's strict layout needed no fixes.
- Lefthook runs `pnpm exec biome …` and `pnpm test`; the loaders' usage text says `pnpm db:…`.
- Checked: all 914 tests, type checks and lint; `pnpm db:migrate` (test database), `pnpm db:generate`, a
  loader dry run; the Lefthook pre-commit hook; the API and web app started with pnpm. A copy of the working
  tree with no `node_modules` and no `.env` installs with `pnpm install --frozen-lockfile` and passes tests,
  type checks and lint.
- Node 22 is pinned: `.nvmrc` says `22` and `engines.node` is `^22.12.0` (the lowest Vitest 5 supports). Node
  26 was the Active LTS at the time; moving to it later means `nvm install 26`, changing both pins and
  `@types/node`.

Notes from step 7:

- `AGENTS.md` commands, first-time setup and architecture now describe Node 22, pnpm, `tsx` and Vitest.
- `biome.json` ignores `pnpm-lock.yaml` instead of `bun.lock`.
- Older plans (`personas-table.md`, `locations-table.md`, `payment-methods-table.md`) still show `bun run …`;
  they record how those features were built and are left as they are.

Notes from steps 1–4:

- Baseline on Bun was 904 tests in 60 files; the 10 pinned id tests make 914, and all 914 pass on Vitest
  (Node 22.20) with the same 60 files.
- Vitest 5.1 is a dev dependency of each workspace with tests. `api` and `db` read the root `.env` in their
  `vitest.config.ts` (shell variables win) and run files one at a time.
- Tests used two Bun-only matchers: `toBeString()` (11) became `toBeTypeOf('string')`, `toStartWith()` (4)
  became `toMatch(/^…/)`.
- Five `expect(…).rejects` checks were never awaited, so on Bun they checked nothing. Vitest flagged them; they
  are awaited now and pass.
- `bun run test` still drives everything until step 6; it runs Vitest on Node.

Notes from step 5:

- The API serves with `@hono/node-server` 2.x and runs with `tsx` (`tsx watch` for `dev`). Its startup line is
  written with `process.stdout.write`, since Biome's `noConsole` rule allows only `console.warn`.
- The loaders run with `tsx --env-file=.env`; `drizzle-kit` runs as `node --env-file=../../.env
  node_modules/drizzle-kit/bin.cjs`. Node's `--env-file` lets variables already set in the shell win.
- `@types/bun` is replaced by `@types/node` 22, matching the Node on this machine; bump it with the Node pin
  in step 6.
- Checked on Node: health, scans and templates routes; the web app's `/rest` proxy; `db:migrate` and
  `db:generate`; a loader dry run.
- `bun` is still the package manager and script runner until step 6, so `bun run dev` and the other
  commands in `AGENTS.md` are unchanged.

The shopper visits (`docs/plans/shopper-visits.md`) drive a browser inside a Daytona sandbox with Playwright.
A spike showed that Playwright's remote connection (`chromium.connect`) hangs under Bun 1.3.14 and connects
in about two seconds under Node, with the same code. Rather than run the visit runner on Node beside a Bun
API, the whole repo moves to Node, while it is still small. Playwright, the Daytona SDK and the AI SDK are
all Node-first, so this also avoids the next surprise of the same kind.

## What changes

| Today (Bun)                                  | After (Node)                                    |
| -------------------------------------------- | ----------------------------------------------- |
| Runtime: `bun src/index.ts`                  | `tsx src/index.ts` on Node (current Active LTS) |
| Package manager: `bun install`, `bun.lock`   | pnpm workspaces, `pnpm-lock.yaml`               |
| Scripts: `bun --filter '*' test`             | `pnpm -r test`                                  |
| Tests: `bun:test`                            | Vitest                                          |
| Env: `bun --env-file=…`                      | `node --env-file=…` (or `tsx --env-file=…`)     |
| API server: `export default { port, fetch }` | `serve()` from `@hono/node-server`              |
| Types: `@types/bun`, `"types": ["bun"]`      | `@types/node`, `"types": ["node"]`              |
| Hooks: `bunx biome …`, `bun run test`        | `pnpm exec biome …`, `pnpm test`                |

Unchanged: Hono, Drizzle and postgres.js, Zod, the AI SDK, Vite and the web app, Biome, Lefthook, TypeScript
(`tsc --noEmit` for type checks), Docker Compose, `workspace:*` references, and packages exporting their `.ts`
source with no build step.

## Why `tsx`, not Node's own TypeScript support

Node can run `.ts` files itself, but only when every relative import names its file extension
(`./app.ts`). The repo has 117 extensionless relative imports (`./app`), which `moduleResolution: "bundler"`
allows. `tsx` resolves them as they are, handles JSON imports (`occupation-phrases.json`) and loads the
workspace packages' `.ts` source, so no import is rewritten. Switching to plain Node later means adding
extensions everywhere, and is not part of this plan.

## Bun APIs in use

| Where                                                                                         | Use                              | Replacement                                              |
| --------------------------------------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------- |
| `packages/db/src/load-templates.ts`, `load-payment-methods.ts`, `load-locations.ts` (4 calls) | `Bun.randomUUIDv5`               | `v5` from the `uuid` package                             |
| `packages/db/scripts/load-*.ts` (3 files)                                                     | `Bun.file().exists()`, `.json()` | `node:fs/promises` (`access`, `readFile` + `JSON.parse`) |
| `apps/api/tests/services/personas.test.ts`                                                    | `Bun.sleep`                      | `setTimeout` from `node:timers/promises`                 |
| `apps/api/src/index.ts`                                                                       | Bun's default-export server      | `serve({ fetch, port })` from `@hono/node-server`        |

### The one real risk: v5 ids

The ids of `templates`, `countries`, `payment_methods` and `locations` are v5 UUIDs built from their natural
keys. They are already saved, and the loaders are "safe to re-run" only because the same input gives the same
id. v5 is a standard (RFC 9562), so `uuid`'s `v5` must give the same values as `Bun.randomUUIDv5`, but this is
proved before the switch, not assumed:

1. While still on Bun, add tests that pin the exact ids for a few known inputs per function. The literals are
   ids already saved in the development database, so the tests prove the new code gives the saved ids.
   Done: `packages/db/tests/load-*.test.ts`, "gives the saved id …".
2. Swap in `uuid`'s `v5`. The same tests must pass unchanged, on Bun and then on Node. Done on Bun.

A loader's `--dry-run` never connects to the database, so it cannot show whether ids match; the pinned tests
are the check.

## Tests

60 test files import from `bun:test`. They use `describe`, `test`, `test.each` (44), `expect`, `beforeAll` /
`afterAll` (34), `.rejects` and `.toThrow`, and `expect.any` / `objectContaining` / `arrayContaining`. No test
uses `mock`, `spyOn`, `mock.module` or fake timers. All of these exist in Vitest under the same names, so the
change is the import line (`from 'bun:test'` → `from 'vitest'`), done by a codemod and reviewed.

Things that behave differently and need settings:

- **Parallel files and the shared test database.** `bun test` runs a workspace's files one after another;
  Vitest runs them in parallel. `packages/db` and `apps/api` truncate every table between tests
  (`resetTestDb`), so parallel files would wipe each other's data. Set `fileParallelism: false` in their
  Vitest config.
- **Parallel workspaces.** Both of those workspaces use the same `nullcommerce_test` database, so they must not
  run at the same time either: `pnpm -r --workspace-concurrency=1 test`, or give each its own test database
  later.
- **Env.** `packages/db` and `apps/api` read `TEST_DATABASE_URL` from the root `.env`. Load it in their Vitest
  config (`loadEnv` from Vite, or `process.loadEnvFile('../../.env')`).
- **Test location.** Vitest's `include` is set to `tests/**/*.test.{ts,tsx}`, matching the rule that tests live
  beside `src/`, never inside it.
- **Globals off.** Tests keep importing `describe` / `test` / `expect` explicitly, as now.

One `vitest.config.ts` per workspace that has tests (`apps/api`, `apps/web`, `packages/ai`, `packages/db`,
`packages/shared`), so `cd apps/api && pnpm vitest run tests/routes/health.test.ts` still works for one file.

## Package manager: pnpm

- `pnpm-workspace.yaml` lists `apps/*` and `packages/*`. `workspace:*` stays as it is.
- **Lockfile.** Try `pnpm import` first. If it cannot read `bun.lock`, install fresh and review which resolved
  versions moved within their ranges before accepting the lockfile. Delete `bun.lock`.
- **Strict dependencies.** pnpm does not let a workspace import a package it does not declare (Bun's hoisting
  did). Any import that breaks gets its package added to that workspace's `package.json`.
- **Install scripts.** pnpm blocks dependency install scripts unless allowed. Allow the ones that need it
  (for example `lefthook`, `esbuild` used by `tsx` and Vite) in `pnpm-workspace.yaml`.
- `packageManager` in the root `package.json` pins the pnpm version (used by Corepack), and `engines.node` plus
  `.nvmrc` pin Node.

## Scripts after the move

Root `package.json`:

```json
{
  "dev": "pnpm --filter @nullcommerce/api dev",
  "dev:web": "pnpm --filter @nullcommerce/web dev",
  "test": "pnpm -r --workspace-concurrency=1 test",
  "typecheck": "pnpm -r typecheck",
  "lint": "biome check .",
  "format": "biome check --write .",
  "db:up": "docker compose up -d --wait",
  "db:down": "docker compose down",
  "db:generate": "pnpm --filter @nullcommerce/db generate",
  "db:migrate": "pnpm --filter @nullcommerce/db migrate",
  "db:load-templates": "tsx --env-file=.env packages/db/scripts/load-templates.ts",
  "db:load-payment-methods": "tsx --env-file=.env packages/db/scripts/load-payment-methods.ts",
  "db:load-locations": "tsx --env-file=.env packages/db/scripts/load-locations.ts",
  "prepare": "lefthook install"
}
```

Workspaces:

- `apps/api`: `dev` → `tsx watch --env-file=../../.env src/index.ts`, `start` → `tsx --env-file=../../.env src/index.ts`,
  `test` → `vitest run`.
- `packages/db`: `generate` / `migrate` → `node --env-file=../../.env node_modules/.bin/drizzle-kit …` (or
  `dotenv -e ../../.env -- drizzle-kit …`), `test` → `vitest run`.
- `apps/web`, `packages/ai`, `packages/shared`: `test` → `vitest run`.

Passing a file still works: `pnpm db:load-templates personas-titled.jsonl --dry-run`.

## Order of work

Each step leaves the repo green (tests, type checks and lint pass) and is reviewable on its own. Nothing is
committed by an agent (`AGENTS.md`).

1. **Baseline.** On Bun, record the number of test files and tests that pass, so the move can be checked against
   it.
2. **Pin the v5 ids** (tests above), still on Bun.
3. **Remove Bun APIs**, still on Bun: `uuid`'s `v5`, `node:fs/promises` in the loaders, `node:timers/promises`
   in the one test. All of these also work on Bun, so the suite stays green on Bun.
4. **Vitest.** Add the configs, change the imports, set `fileParallelism: false` for `db` and `api`. Run the
   suite with Vitest (on Node) and match the baseline: same files, same test count, all passing.
5. **Runtime.** `@hono/node-server` in `apps/api/src/index.ts`, `tsx` for `dev`, `start` and the loaders,
   `@types/node` and `"types": ["node"]`. Check `bun run dev` is no longer needed: the API serves `/rest/v01/health`,
   the web app's `/rest` proxy reaches it, and startup recovery (`failInterruptedRuns`) still runs.
6. **pnpm.** Workspace file, lockfile, scripts, `packageManager`, `engines`, `.nvmrc`, Lefthook commands. Fresh
   clone test: `pnpm install`, `pnpm db:up`, `pnpm db:migrate`, `pnpm test`.
7. **Docs.** `AGENTS.md` (Commands, first-time setup, "Bun workspaces monorepo", single test file example,
   `--env-file` note), `README.md`, comments that mention Bun (`lefthook.yml`).

## Checks before calling it done

- Same test files and test count as the baseline, all passing; `pnpm typecheck` and `pnpm lint` clean.
- The pinned v5 id tests pass under Vitest on Node.
- `pnpm dev` and `pnpm dev:web` work together; a scan can be created and its shoppers written end to end with a
  model key set.
- The Lefthook pre-commit hook runs Biome and the full suite with pnpm.
- `grep -rn "Bun\.\|bun:test\|bunx\|bun run\|bun --" .` finds nothing outside `node_modules` and old plans.

## Out of scope

- Adding file extensions to imports so plain `node` can run the code without `tsx`.
- A build step or bundling for production.
- Upgrading dependencies beyond what the lockfile move forces.
- The visit runner itself, which starts on Node after this lands.

## Open questions

1. **Node version.** Pin the current Active LTS (check at the start; this machine has 22.20, which is older).
2. **pnpm or npm workspaces.** pnpm is suggested (fast, strict, good `--filter`); npm workspaces would add no
   new tool but have weaker filtering.
