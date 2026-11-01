# Plan: `templates` table and `GET /templates`

Status: planned, not started.

## What a template is

A template is the reusable identity behind a simulated shopper: who they are. It is not tied to a scan
or a user. A later per-scan persona will reference a template and add what depends on the store:
a budget in the store's currency, a device and a mission.

`income_level` is therefore a relative band, not an amount. A template's band becomes a real budget
only once the store's market and price ranges are known (`StoreProfile.market` and
`categories[].priceRange`).

Example template:

```json
{
  "age": 52,
  "gender": "male",
  "occupation": "Graphic designers",
  "marital_status": "married",
  "children": 1,
  "income_level": "middle",
  "source": "manual"
}
```

### Sample dataset

The enums and ranges below are taken from a sample dataset (JSON Lines, one template per line, no
`source`). What it contains:

| Field            | Values seen                                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `age`            | 18 to 94                                                                                                                                 |
| `gender`         | `female`, `male`                                                                                                                         |
| `occupation`     | job titles, e.g. `Graphic designers`, `Driver/sales workers and truck drivers`; a few slugs (`software_engineer`); and the string `none` |
| `marital_status` | `married`, `separated`, `divorced`, `widowed`, `never_married`                                                                           |
| `children`       | 0 to 7                                                                                                                                   |
| `income_level`   | `low`, `lower_middle`, `middle`, `upper_middle`, `high`                                                                                  |

The sample also has `employment_status` and `occupation_code` (e.g. `occp_2634`). Templates store
neither: the incoming dataset has no employment status, and the code adds nothing to a persona that
the title does not.

Mapping a dataset row to a template:

- The snake_case keys map to the columns of the same name.
- `"occupation": "none"` becomes `null`, so there is only one way to say "no occupation".
- `source` is not in the rows. Whoever loads the file sets it, the same value for every row.
- Any other field (such as `employment_status` or `occupation_code`) is ignored.

### What `occupation` means

`occupation` is the shopper's current **or most recent** job. It does not say whether they still
work. In the sample, plenty of rows with an occupation are retired, unemployed, not working or
students: a 67-year-old retired detective, a 74-year-old retired stocker, an unemployed office clerk.
And `none` covers retirees, students and people not working alike.

So the persona step must not read "has an occupation" as "is working". Age is the best remaining
hint (a 74-year-old stocker is probably retired). One title is explicit: "Unemployed, with no work
experience in the last 5 years or earlier or never worked".

## 1. Shared enums and Zod schemas

New file: `packages/shared/src/schemas/template.ts`, re-exported from `schemas/index.ts`.

The value lists live in `shared` (as `categoryRoles` already does) because the DB, the AI agents and
the API all need them.

| Constant          | Values                                                         |
| ----------------- | -------------------------------------------------------------- |
| `genders`         | `female`, `male`                                               |
| `maritalStatuses` | `married`, `separated`, `divorced`, `widowed`, `never_married` |
| `incomeLevels`    | `low`, `lower_middle`, `middle`, `upper_middle`, `high`        |

These are exactly the values in the sample dataset. Adding a value later means updating the enum and
its check constraint in a migration.

### `templateSchema`

A strict object:

- `age`: an integer, 18 or over (shoppers are adults). No upper limit.
- `gender`, `marital_status`, `income_level`: enums from the lists above.
- `occupation`: a trimmed, non-empty job title, or `null`. Titles are free text (they contain spaces,
  commas and slashes), not an enum. The literal `none` is rejected, because no occupation is `null`.
- `children`: an integer, 0 or over. No upper limit.
- `source`: a trimmed, non-empty string saying where the template's data came from, e.g. `manual`
  or the name of a dataset. It is free text, not an enum, until the set of sources settles.

### `listTemplatesQuerySchema`

New file: `packages/shared/src/schemas/template-filter.ts`, re-exported from `schemas/index.ts`. It
holds the `$filter` parser and the schema for the query parameters of `GET /templates` (see
section 3). The schema is a strict object whose only key is `$filter`, an optional string of at most
1000 characters, so any other parameter is rejected rather than silently ignored. Its transform
parses `$filter` into `{ filters: TemplateFilter[] }`, or reports a syntax error against `$filter`.

`parseTemplateFilter(input)` supports a small subset of OData's `$filter`:

- A comparison is `property operator value`; comparisons are joined by `and`. There is no `or`,
  `not`, parenthesis or function. An empty expression matches everything.
- Properties are camelCase, to match the JSON the API returns: `age`, `children`, `gender`,
  `maritalStatus`, `incomeLevel`.
- `age` and `children` take whole numbers and the operators `eq`, `ne`, `gt`, `ge`, `lt`, `le`.
- `gender`, `maritalStatus` and `incomeLevel` take a single-quoted value from the matching enum and
  only `eq` and `ne`. A quote inside a string is written twice, as in OData.
- Operators and `and` are lowercase. A bound is not range-checked: `age lt 18` is valid and simply
  matches nothing.

The parser returns `{ ok: true, filters }` or `{ ok: false, message }`. `TemplateFilter` is a
discriminated union on `field`, so the service gets a value of the right type for each property.

`Template` (in `template.ts`) and `ListTemplatesQuery` (`{ filters: TemplateFilter[] }`, in
`template-filter.ts`) are the inferred and exported types.

## 2. Database table

New file: `packages/db/src/schema/templates.ts`, re-exported from `schema/index.ts`. The enum lists
are imported from `@nullcommerce/shared`.

| Column           | Type        | Notes                                |
| ---------------- | ----------- | ------------------------------------ |
| `id`             | `uuid`      | primary key, `defaultRandom()`       |
| `age`            | `integer`   | not null                             |
| `gender`         | `text` enum | not null                             |
| `occupation`     | `text`      | nullable, current or most recent job |
| `marital_status` | `text` enum | not null                             |
| `children`       | `integer`   | not null, default `0`                |
| `income_level`   | `text` enum | not null                             |
| `source`         | `text`      | not null, where the data came from   |

There is no `created_at`, matching `scans`. There are no indexes yet: the library is small, so the
filters below scan the whole table. Add indexes if it grows.

Check constraints, named the way `scans` names its constraints so tests can assert on them:

| Constraint                       | Rule                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------- |
| `templates_age_check`            | `age >= 18`                                                                     |
| `templates_children_check`       | `children >= 0`                                                                 |
| `templates_gender_check`         | `gender in (...)`                                                               |
| `templates_marital_status_check` | `marital_status in (...)`                                                       |
| `templates_income_level_check`   | `income_level in (...)`                                                         |
| `templates_source_check`         | `length(trim(source)) > 0`                                                      |
| `templates_occupation_check`     | `occupation is null or (length(trim(occupation)) > 0 and occupation <> 'none')` |

The `in (...)` lists are written out in SQL by hand, as `scans_status_check` does.

`resetTestDb` finds the new table automatically, because it truncates every table in the schema.

## 3. API: `GET /rest/v01/templates`

Read-only. There are no routes to create, update or delete templates.

### Request

One optional query parameter, `$filter`, in the OData syntax described in section 1. Comparisons are
joined by `and`, so all of them must hold. With no `$filter`, every template is returned.

| Property        | Type    | Operators                     | Example                         |
| --------------- | ------- | ----------------------------- | ------------------------------- |
| `age`           | integer | `eq` `ne` `gt` `ge` `lt` `le` | `age ge 25`                     |
| `children`      | integer | `eq` `ne` `gt` `ge` `lt` `le` | `children le 2`                 |
| `gender`        | enum    | `eq` `ne`                     | `gender eq 'female'`            |
| `maritalStatus` | enum    | `eq` `ne`                     | `maritalStatus eq 'married'`    |
| `incomeLevel`   | enum    | `eq` `ne`                     | `incomeLevel eq 'upper_middle'` |

Example (URL-encoded by the client):
`GET /rest/v01/templates?$filter=age ge 25 and age le 40 and gender eq 'female'`

Other OData options (`$orderby`, `$top`, `$skip`, `$select`, …) are not supported and are rejected.

### Responses

- `200`: an array of templates, ordered by `age`, then `id`, so the output is stable. Rows are
  returned as Drizzle selects them (camelCase keys: `maritalStatus`, `incomeLevel`, …). An empty
  array when nothing matches.
- `400`: `{ "error": "invalid_request", "issues": [...] }`, the same shape the scans routes use. It
  is returned for any parameter other than `$filter`, or a `$filter` that does not parse: an unknown
  property or operator, a value of the wrong type, an unknown enum value, `or`, `not`, parentheses,
  or a dangling `and`. The issue's message says what is wrong.

### Code

- **Service** (`apps/api/src/services/templates.ts`): `createTemplates(db)` returns
  `{ list(query: ListTemplatesQuery) }`, and the file exports `TemplateService`. This mirrors
  `createScan` and `ScanService`. `list` turns each parsed comparison into a Drizzle condition (`eq`, `ne`, `gt`, `gte`, `lt`,
  `lte`) and joins them with `and(...)`.
- **Route** (`apps/api/src/routes/templates.ts`): `createTemplatesRoute(service)`. Its `GET /`
  parses `c.req.query()` with `listTemplatesQuerySchema.safeParse` and returns `400` or the
  service's result. This mirrors `createScansRoute`.
- **App** (`apps/api/src/app.ts`): mount the route at `${prefix}/templates`. `createApp` changes
  from `createApp(scanService)` to `createApp({ scans, templates })`, so more services can be added
  without a growing list of positional arguments. Update the callers:
  - `apps/api/src/index.ts`
  - `apps/api/tests/helpers/app.ts`
  - `apps/api/tests/routes/scans.test.ts`, which calls `createApp` directly

## 4. Migration

1. `bun run db:generate` creates `packages/db/drizzle/0002_*.sql`.
2. Review the generated SQL by hand.
3. `bun run db:migrate` applies it.

## 5. Tests

`packages/shared/tests/schemas/template.test.ts`:

- `templateSchema` accepts the example template above and a template with a `null` occupation.
- `templateSchema` rejects an `age` under 18, negative `children`, an unknown enum value, a blank
  `occupation`, the occupation `none`, and a blank `source`.

`packages/shared/tests/schemas/template-filter.test.ts`:

- `parseTemplateFilter` parses every operator, string and number values, and several comparisons
  joined by `and`; accepts an empty expression and extra whitespace.
- It rejects an unknown property or operator, a missing value, a fractional or quoted number, an
  unknown or unquoted enum value, an order comparison on an enum, `or`, `not`, parentheses, a
  dangling `and`, two comparisons without `and`, and an unclosed string.
- `listTemplatesQuerySchema` accepts an empty query, turns `$filter` into `filters`, reports a bad
  expression against `$filter`, and rejects any other parameter.

`packages/db/tests/schema/templates.test.ts`:

- Inserting a valid template returns it unchanged.
- `children` defaults to `0`.
- Each check constraint rejects a bad row (asserted with `violatedConstraint`).

`apps/api/tests/services/templates.test.ts` (against the test database):

- With no filters, returns every template, ordered by `age`, then `id`.
- Each operator on a number, and `eq`/`ne` on each enum property, narrows the results correctly.
- Comparisons combine with AND.
- Returns an empty array when nothing matches.

`apps/api/tests/routes/templates.test.ts` (with a stub service, no database):

- Passes the parsed `$filter` to the service and returns its result with `200`; passes no filters
  when `$filter` is absent or empty.
- Returns `400` with `invalid_request`, without calling the service, for each invalid query listed
  under Responses.

`apps/api/tests/helpers/app.ts`: add `stubTemplateService`, alongside `stubScanService`.

## 6. Docs

- In `AGENTS.md`, fix the stale "The database schema has no tables yet" line under Project status,
  and mention the API's routes.

## Decisions

- **Purpose:** a template's only job is to be the base for an AI persona. A field earns its place
  only if it shapes the persona.
- **Table name:** `templates`.
- **Scope:** a global library, with no foreign key to scans or users.
- **API:** `GET /templates` only, filtered with a subset of OData `$filter` (comparisons joined by
  `and`) on age, children, gender, marital status and income level, with camelCase property names.
  No `$orderby`, `$top` or `$skip`.
- **Enums:** exactly the values in the sample dataset.
- **No employment status:** the incoming dataset does not have it. `occupation` is the current or
  most recent job and does not imply the shopper is working.
- **No occupation code:** the title is what the persona uses; the code adds nothing to it.
- **Out of scope:** seeding a starter set of templates, the per-scan persona table that will
  reference templates, and routes that change templates.

## Open questions

- Should this change include a script that loads the dataset into `templates`, or does loading stay
  a separate task?
- What `source` value should the dataset's rows get? Where does the dataset come from?
- A few rows use a slug (`software_engineer`, `qa_engineer`) instead of a title like the rest. Turn
  them into titles ("Software developers") when loading, or keep them as they are?
- Should `$orderby`, `$top` and `$skip` be added? Without them the order is fixed (`age`, then
  `id`) and every match is returned, which is fine while the library is small.
- Should `or`, `in` and parentheses be supported? The subset only joins comparisons with `and`.
