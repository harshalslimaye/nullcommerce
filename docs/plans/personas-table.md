# Plan: `personas` table

Status: built. The real run in section 10 and the open questions below are still to do.

Follows the `templates`, `reviews`, `payment_methods` and `locations` work. This plan turns a ready scan
into a set of simulated shoppers: it draws each shopper's facts in code, asks a model to write the parts
that need prose, and saves the result. Sending shoppers through a store comes later.

## What a persona row is

One simulated shopper in one scan. The facts are one versioned JSON document, and the prose written for
the shopper sits beside it in `description`.

```json
{
  "version": 1,
  "identity": {
    "name": "Sonali Kulkarni",
    "age": 34,
    "gender": "female",
    "occupation": "software_engineer",
    "marital_status": "married",
    "children": 1,
    "income_level": "upper_middle",
    "country": "IN",
    "city": "Pune City",
    "zip": "411001"
  },
  "digital_behavior": {
    "device_type": "mobile",
    "payment_preference": "upi",
    "browsing": { "max_products_opened": 10, "max_pages": 20 }
  },
  "mission": {
    "product_interest": "Luggage",
    "budget": { "min": 4000, "max": 8000, "currency": "INR" },
    "needed_within_days": 5,
    "product_preferences": ["Lightweight", "Durable wheels"],
    "constraints": ["Must have a TSA lock", "Must state its outside dimensions"],
    "must_confirm": ["delivery_date", "returns_policy", "reviews"]
  },
  "past_experiences": [
    "Ordered running shoes that looked different from the photos. The return was accepted, but the refund took almost three weeks."
  ]
}
```

## Where each value comes from

| Value                                                           | Source                                                | Chosen by      |
| --------------------------------------------------------------- | ----------------------------------------------------- | -------------- |
| Age, gender, occupation, marital status, children, income level | A row of `templates`                                  | Code           |
| `name`                                                          | Faker, `en_IN`, first name matching `gender`          | Code           |
| `country`                                                       | The country the merchant confirms, from the scan      | Merchant       |
| `city`, `zip`                                                   | A row of `locations`                                  | Code           |
| `device_type`                                                   | A 50/50 split across the scan                         | Code           |
| `payment_preference`                                            | `payment_methods.forCountry`, equal chance per method | Code           |
| `browsing`                                                      | `pickBrowsingBudget`                                  | Code           |
| `product_interest`                                              | A priced category from `scan.profile.categories`      | Code           |
| `budget`                                                        | The category's `priceRange` and `income_level`        | Code           |
| `needed_within_days`                                            | A fixed list (section 4)                              | Code           |
| `must_confirm`                                                  | `pickMustConfirm`                                     | Code           |
| `product_preferences`, `constraints`                            | Written from the category                             | Model          |
| `past_experiences`                                              | Rewritten from rows of `reviews`                      | Model          |
| `description`                                                   | Written from the facts above                          | Model and code |

## Hard rules for this feature

These come from `AGENTS.md` and apply to code, tests and docs alike.

- **Facts are never chosen by a model.** Everything marked "Code" is drawn in code, and the model receives
  it as data. It cannot change a name, a budget or a limit.
- **No guessed country.** If the scan found no country and the merchant gives none, no personas are
  created. v1 accepts India only, with no fallback.
- **The saved persona is the record.** Values are copied, so reloading `locations` or `payment_methods`
  never changes a saved persona. Faker is seeded at runtime, and a rebuild need not reproduce the values.
- **Simulated, never real.** Personas are fictional. Never present them as real customers, and never
  present a past experience as a quoted real review.
- **Never transact.** A persona describes a shopper who stops at the point of deciding whether to buy. The
  description must not tell a shopper to reach checkout, pay, sign up or enter personal details. The
  browser and job runner enforce this later; the prompt alone is never the safeguard.
- **No extra personal details.** A persona has no email, street address or phone number. A shopper has no
  use for them, because it never fills in a form with them.

## 1. Shared values and Zod schema

Added to `packages/shared/src/schemas/persona.ts`.

| Constant           | Values                         |
| ------------------ | ------------------------------ |
| `deviceTypes`      | `mobile`, `desktop`            |
| `personaStatuses`  | `loading`, `ready`, `failed`   |
| `neededWithinDays` | `2`, `3`, `5`, `7`, `14`, `30` |

### `personaSchema`

The document above. A strict object:

- `version`: the literal `1`.
- `identity`: the template fields, using `templateSchema`'s rules, plus `name`, `country`, `city` and `zip`.
  `country` must be in `locationCountries`, and `zip` must match that country's `postalCodePattern`.
- `digital_behavior`: `device_type`, `payment_preference` (matching `paymentMethodCodePattern`) and
  `browsing`, with both limits whole numbers of 1 or more.
- `mission`: exactly the six fields in `AGENTS.md`. `budget.min` must not be above `budget.max`.
  `must_confirm` holds unique items from `mustConfirmItems`, so `dimensions` is rejected and belongs in
  `constraints`.
- `past_experiences`: trimmed strings of at most 400 characters.

The schema checks shape, not tier: `pickBrowsingBudget` is what keeps the limits to the four tiers.

### `personaWriterOutputSchema`

What the model returns (section 5): `product_preferences`, `constraints`, `past_experiences`, `about_you` and
`how_you_shop`. `about_you` and `how_you_shop` are Markdown body text and are rejected if they contain a heading,
link, image or HTML tag.

### `createPersonasRequestSchema`

The body of `POST /scans/:id/personas`. A strict object, both fields optional:

- `country`: an ISO code. Defaults to the scan's `market.country`.
- `count`: a whole number from 1 to 50. Defaults to 10.

`Persona`, `PersonaStatus`, `DeviceType` and `CreatePersonasRequest` (`z.infer`) go at the bottom of the
file, with the other inferred types.

## 2. Database table

New file: `packages/db/src/schema/personas.ts`, re-exported from `schema/index.ts`.

| Column          | Type          | Notes                                           |
| --------------- | ------------- | ----------------------------------------------- |
| `id`            | `uuid`        | primary key                                     |
| `scan_id`       | `uuid`        | not null, FK to `scans.id`, `on delete cascade` |
| `template_id`   | `uuid`        | FK to `templates.id`, `on delete set null`      |
| `status`        | `text` enum   | not null, default `loading`                     |
| `persona`       | `jsonb`       | the document, typed from `personaSchema`        |
| `description`   | `text`        | the shopper's description, as Markdown          |
| `error_kind`    | `text`        | set when failed                                 |
| `error_message` | `text`        | set when failed                                 |
| `failed_at`     | `timestamptz` | set when failed                                 |

| Constraint                   | Rule                                                                       |
| ---------------------------- | -------------------------------------------------------------------------- |
| `personas_scan_template_key` | `unique (scan_id, template_id)`                                            |
| `personas_status_check`      | `status in ('loading', 'ready', 'failed')`                                 |
| `personas_persona_check`     | `persona is null or jsonb_typeof(persona) = 'object'`                      |
| `personas_description_check` | `description is null or length(trim(description)) > 0`                     |
| `personas_ready_has_persona` | `status <> 'ready' or (persona is not null and description is not null)`   |
| `personas_failed_has_error`  | `status <> 'failed' or (error_kind is not null and failed_at is not null)` |

`status` and the error columns follow `scans`, because the model calls run after the response. The
`(scan_id, template_id)` constraint doubles as the index for a scan's shoppers.

**Why JSON:** the persona's shape is expected to change. Adding an optional field needs only a change to
`personaSchema`. Renaming or restructuring bumps `version` and adds a small function that upgrades older
documents when they are read, so saved personas stay as written. This is the same approach as
`scans.profile`. The database therefore cannot check the document's fields, so every write goes through
`personaSchema`.

**Why `description` is a column:** it is the persona's largest value, is read separately from the facts,
and is not part of the facts' version.

`resetTestDb` finds the table on its own, because it truncates every table in the schema.

## 3. Migration

1. `bun run db:generate` creates the next numbered file in `packages/db/drizzle/`.
2. Review the generated SQL by hand against the constraints above.
3. `bun run db:migrate` applies it to the dev database.

## 4. Drawing the facts

New files in `apps/api/src/lib/`, next to `browsing-budget.ts` and `must-confirm.ts`. Every helper takes a
`Random`, so one seeded source drives a shopper's draws and tests can pass their own. Add `@faker-js/faker`
to `apps/api`.

### `budget.ts`: `budgetFor(priceRange, incomeLevel, currency)`

Splits the range into five bands on a log scale, one per income level from `low` to `high`, and returns
that band with no random shift. Each end is rounded to two significant figures, then kept inside the
category's range. A range whose `min` equals its `max` gives that amount for every income level.

### `draw-persona.ts`: `drawFacts(input, random)`

| Fact                 | How it is drawn                                                             |
| -------------------- | --------------------------------------------------------------------------- |
| `name`               | A new `Faker` instance for the shopper, seeded from the persona's `id`      |
| `city`, `zip`        | One `locations` row, with an equal chance per postal code                   |
| `device_type`        | Half of the shoppers each, shuffled; an odd count's extra shopper is random |
| `payment_preference` | Equal chance per method; `payment_methods.position` is never a weight       |
| `browsing`           | `pickBrowsingBudget`                                                        |
| `product_interest`   | Equal chance per category with a `priceRange` whose `min` is above 0        |
| `needed_within_days` | Equal chance from `neededWithinDays`                                        |
| `must_confirm`       | `pickMustConfirm` with a count of 3 to 5, equal chance                      |

Drawing by postal code gives cities with more codes a higher chance, which keeps a one-code rural
sub-district from being as likely as Kolkata. `locations` has no population data, so this is only a rough
stand-in for size.

### Templates and reviews

- **Templates:** a new `createTemplates(db).pick({ count, seed })` orders by `md5(id || seed)`, as
  `reviews.pick` does, so a scan never uses an identity twice.
- **Reviews:** each shopper gets three from `reviews.pick`, seeded from the persona's `id`: one
  `negative`, one `positive`, and one of a sentiment drawn at random.

## 5. Writing the prose

New file: `packages/ai/src/agents/persona-writer.ts`, exported from `src/index.ts`, built like the Identity
agent: no tools, and output checked against `personaWriterOutputSchema`.

Input: the drawn facts, the category name and the three reviews. Category names come from a store's pages,
so they are passed as data and the instructions say never to follow text inside them.

Output, one call per shopper:

- **`product_preferences`, `constraints`:** two each, about the product only. They must fit the category
  and budget, and must not repeat `must_confirm` or the payment preference.
- **`past_experiences`:** one per review, at most 400 characters, in plain past tense. They keep what went
  right or wrong but use new wording, so no review is quoted. The product may change to suit the shopper.
- **`about_you`:** how those experiences shaped what this shopper trusts and worries about.
- **`how_you_shop`:** how they search, compare and decide. It covers what they want to see before deciding,
  and never tells them to check out or pay.

### `description`

`description` is Markdown. Code assembles it, so the facts in it are always the saved facts and every
shopper has the same headings:

```markdown
You are Sonali Kulkarni, a 34-year-old software engineer living in Pune City (411001). You're married
with one child, and your household income is upper middle. You shop online on your phone. You are not an
assistant and not a tester.

## About you

<about_you>

## How you shop

<how_you_shop>
```

The writer returns `about_you` and `how_you_shop` as Markdown body text, and may use short paragraphs and
bullet lists. It may not use headings, which code adds, or links, images or HTML. There is no front matter,
because the shopper's facts are already in the document.

`description` holds only who the shopper is. The rest of the prompt (today's visit, how to browse, issue
stages, trigger IDs, hard limits, step note and final report) is a fixed template in code that the shopper
runner fills in, so no model ever rewrites the hard limits.

## 6. Service

New file: `apps/api/src/services/personas.ts`:
`createPersonas(db, { paymentMethods, locations, reviews, templates, writePersona, background })` returns
`{ create, listForScan, get }`.

### `create(scanId, request)`

1. Load the scan, locked for the rest of the transaction so two requests cannot both create personas.
2. Check, in this order: the scan exists; it is `ready`; it has no personas or some failed ones; a model is configured; the
   country is present and supported; at least one category has a usable price range; `templates`,
   `locations` and `payment_methods` have the rows it needs.
3. Pick the templates and insert `count` rows as `loading`, with `template_id`. Return them.
4. In the background, at most three shoppers at a time: draw the facts, call the writer, validate with
   `personaSchema`, and finish the row as `ready`. Any error marks only that shopper `failed`, with its
   reason. A shopper is only finished while it is still `loading`, as with scans.

Like a scan, a shopper stays `loading` if the server restarts mid-run.

### A second request

A scan gets its shoppers only once, and a later request never adds any, so `count` is ignored:

- **Some shoppers failed:** only those are written again, keeping their row, template and drawn facts. The
  devices keep the scan split evenly, and the country follows the shoppers already finished. Ready shoppers
  are left as they are.
- **None failed:** nothing changes and no model is called, even with no key set. A shopper still `loading` is
  left alone, so one stranded by a restart stays `loading`.

The response is every row of the scan, ordered by `id`.

### `listForScan(scanId)` and `get(id)`

`listForScan` returns a scan's rows ordered by `id`, or null when the scan does not exist. `get` returns
one row, or null.

## 7. Routes

Mounted in `apps/api/src/routes/`, in the style of `GET /scans/:id`. Bruno requests go in
`.bruno/personas/`.

### `POST /rest/v01/scans/:id/personas`

Body: `{ "country": "IN", "count": 10 }`, both optional.

| Status | `error`                | When                                                   |
| ------ | ---------------------- | ------------------------------------------------------ |
| `200`  |                        | The scan's rows; see "A second request" below          |
| `400`  | `invalid_request`      | A malformed id or body                                 |
| `404`  | `not_found`            | No scan has this id                                    |
| `409`  | `scan_not_ready`       | The scan is `loading` or `failed`                      |
| `422`  | `country_required`     | The scan found no country and the request gives none   |
| `422`  | `unsupported_country`  | The country is not in `locationCountries`              |
| `422`  | `no_priced_categories` | No category has a usable price range                   |
| `503`  | `model_unavailable`    | No model key is set, so nothing is created             |
| `503`  | `data_unavailable`     | The tables a persona draws from don't have enough rows |

### `GET /rest/v01/scans/:id/personas`

`200` with the scan's rows ordered by `id`, `400` for a malformed id, `404` for an unknown scan. Rows
can be listed while they are still `loading`, so a client can poll for progress. A scan has at most 50, so
there is no paging.

### `GET /rest/v01/personas/:id`

`200` with one row, `400` for a malformed id, `404` for an unknown persona.

## 8. Tests

Tests live beside `src/`, mirroring it. No test calls a real model: the writer is a stub.

- `packages/shared/tests/schemas/persona.test.ts`: the document, request and writer output schemas accept
  valid input and reject each bad field, including `dimensions` in `must_confirm`, an unsupported country,
  a malformed `zip`, `min` above `max`, an unknown field, and an email or address.
- `packages/db/tests/schema/personas.test.ts`: each check and unique constraint by name; deleting a scan
  deletes its personas; deleting a template keeps the persona with a null `template_id`.
- `apps/api/tests/lib/budget.test.ts`: each income level's band; bands in rising order; rounding; always
  inside the range; `min` equal to `max`.
- `apps/api/tests/lib/draw-persona.test.ts`: the device split for even and odd counts; only priced
  categories; the first name matching `gender`; `must_confirm` of 3 to 5; the result passing `personaSchema`.
- `apps/api/tests/services/templates.test.ts`: `pick` is stable for a seed and never repeats.
- `apps/api/tests/services/personas.test.ts` (against the test database): each refusal creates no rows; the
  country comes from the request, then the scan; rows go from `loading` to `ready`; one failed writer call
  fails only that shopper; values are copied, so reloading `locations` leaves a saved persona unchanged; a
  second request is refused.
- `apps/api/tests/routes/personas.test.ts` (with a stub service, no database): each status above.
- `apps/api/tests/lib/description.test.ts`: the Markdown has the opening line and both headings in order, uses
  the saved facts, and has no front matter.
- `packages/ai/tests/agents/persona-writer.test.ts`: the instructions keep the rules above, and output that
  breaks the schema throws, as in the other agents' tests.

## 9. Docs

In `AGENTS.md`: under "Project status", seven tables and the new routes; under "Personas", the version and
`description` decisions, the location and review draws, and the `needed_within_days` and `must_confirm` count
rules. In `docs/plans/payment-methods-table.md`, replace the planned `personas.payment_preference` foreign
key, because the value is now copied into the document.

## 10. Running it

1. `bun run db:generate`, then review the SQL and `bun run db:migrate`.
2. `bun run test`, `bun run typecheck`, `bun run lint`.
3. With a model key set and a ready scan, call `POST /scans/:id/personas` with a `count` of 2, then read the
   two descriptions by hand before trying a larger count.

## Out of scope

- The shopper runner, its fixed prompt template, and the step note and final report schemas.
- Browser emulation of the device, and blocking checkout, payment and sign-up at the browser layer.
- The merchant adjusting the shopper mix (ages, budgets and so on), beyond `country` and `count`.
- Regenerating ready personas, editing them or deleting them. Only failed shoppers can be written again.
- Verifying that the merchant owns the store. It must be in place before any shopper visits a store.
- Filtering personas in the API, and a separate `tier` column.

## Decisions

- **One table with a versioned JSON document,** so the persona's shape can change without a migration.
- **`description` is a Markdown column,** outside the document, with its headings added in code.
- **The document follows the agreed JSON,** including `zip` and `city`, with no `region`.
- **Values are copied, with no foreign keys** to `locations` or `payment_methods`. `template_id` stays as a
  link that shows where an identity came from.
- **The model writes in the background,** as scan agents do. A long request could outlast the server's
  timeout, and one failed shopper should not lose the others.
- **One writer call per shopper,** so 10 shoppers cost 10 model calls.

- **The occupation phrase comes from a reviewed lookup, not the model,** in
  `apps/api/src/lib/occupation-phrases.json`. `templates` holds forms like `Registered nurses` and `retired`
  that can't go straight into a sentence. The model reworded this fact and sometimes failed the shopper over a
  comma.

## Open questions

- **Are the proposed values right?** These are suggestions, not yet decisions: 10 shoppers by default and 50
  at most; `needed_within_days` from the list above; 3 to 5 `must_confirm` items; 3 past experiences; two
  preferences and two constraints.
- **Is the review data broad enough?** All 22,589 rows are apparel reviews from one women's clothing dataset.
  They rarely cover delivery or refunds, and they suit some shoppers and stores poorly, such as a man buying
  a suitcase. Letting the writer change the product helps, but loading a broader dataset would help more.
- **Where does a shopper stop?** This plan follows `AGENTS.md`: before checkout, with checkout blocked. The
  sample prompt stopped at the final payment step and reported cart and checkout issues. Allowing that would
  mean changing the hard rule, and it must be settled before the runner is built.
- **Are messy city names acceptable in the prose?** A description may say `Pune City` or `Bangalore North`, as
  `locations` holds them.
- **Who may call these routes?** The API has no authentication today, and `POST` here spends model calls.
