# Plan: a scan's shopper audience (age, gender, income)

Status: all eight phases built, not committed. See Phase 8 for what the real-store checks found.

## Why

A scan's shoppers are drawn at random from the whole `templates` library, whatever the store sells. About
half the library is 54 or older and only 3% is under 27, so every store gets roughly half its shoppers
over 54: a 72-year-old on an adult store, a low-income household on a premium watch store. The findings
may still be right, but the shoppers look wrong, and merchants stop trusting the report.

## What we are building

The scan suggests who the store's shoppers are, the merchant confirms or changes it, and code draws
templates within it.

- **Filters:** age range, gender, income levels. All optional; null means no filter.
- **Never filtered:** occupation, marital status, children. They cut real buyers (expecting parents,
  hobbyists, gift buyers) instead of explaining them; that is the job of the planned reason for buying
  (see AGENTS.md, Personas).
- **The model suggests, never picks:** the Audience agent writes a scan-level fact, like `market.country`.
  Code draws every shopper.
- **All three filters are hard:** every shopper is inside the confirmed audience, so the report never
  shows a shopper the merchant ruled out. The guard against a model's stereotypes is in the suggestion
  (wide by default, a reason from the store, a minimum age span) and in the merchant's review, not in
  the draw.
- **Income keeps budgets spread:** each category's price range is split into one band per allowed income
  level, not always five.

## Decisions (settle before Phase 1)

| Question                           | Proposal                                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Where the suggestion lives         | `scans.profile.audience` (profile `version: 2`; version 1 reads as `audience: null`)                            |
| Where the confirmed audience lives | New nullable `scans.shopper_audience` jsonb column, written once when shoppers are created; the report shows it |
| Age span                           | 18 to 80, at least 20 years wide; every shopper inside it                                                       |
| Gender                             | `'female'`, `'male'` or null; one gender only when the store says so itself                                     |
| Income levels                      | At least 2, adjacent (no gaps), or null                                                                         |
| Agent fails                        | Scan still succeeds, with `audience: null` (no filter)                                                          |
| Merchant changes it                | Only before shoppers exist; after that it is fixed, like the shoppers themselves                                |

## Phase 1: shared schemas (`packages/shared`)

1. `schemas/audience.ts`: `audienceSchema` with `age` (`{ min, max }` or null), `gender` (null or one
   gender), `incomeLevels` (null or an adjacent run of at least 2), `reason` (one sentence), `pages` (URLs
   it was based on). Refinements for every rule in the decisions table.
2. `storeProfileSchema` to `version: 2` with `audience: audienceSchema.nullable()`, plus `readProfile` that
   turns a version 1 profile into version 2 with `audience: null` (same pattern as `readPersona`).
3. `createPersonasRequestSchema` gets an optional `audience` override. Omitted means use the scan's
   suggestion; explicit nulls inside it mean no filter for that field.
4. Tests in `tests/schemas/audience.test.ts` and the profile tests.

Done when: schemas and their tests pass, and old scans still read.

Notes from building it:

- `audienceFiltersSchema` holds the three filters (`age`, `gender`, `incomeLevels`, each required and
  nullable); `audienceSchema` adds `reason` and `pages`. The request override takes only the filters.
- `gender` is one value or null, not an array, since only one gender or everyone is allowed.
- The 20-year minimum age span applies only to the agent's suggestion. A merchant may set any range from
  18 to 80.
- Profiles are camelCase like the rest of the profile (`incomeLevels`), unlike persona documents.
- `scans.profile` is typed `SavedStoreProfile` (any version). The scans and personas services read it
  with `readProfile`, so the API always returns version 2. New scans save `audience: null` until Phase 5.

## Phase 2: budgets over the allowed income levels (`apps/api/src/lib/budget.ts`)

1. `budgetFor` takes the allowed income levels (default: all five) and splits the range into that many
   log-scale bands, the shopper's band being its position among the allowed levels.
2. With no filter the result is exactly what it is today (existing tests unchanged).
3. Tests: middle to high gives three bands covering the whole range; a shopper's level outside the
   allowed set throws.

Done when: budgets cover the full price range for any allowed set.

Notes from building it: `budgetFor` takes the allowed levels as an optional fourth argument (default all
five), and throws for a level outside them. For ₹1,000 to ₹1,00,000 with middle to high allowed, the bands
are ₹1,000–4,600, ₹4,600–22,000 and ₹22,000–1,00,000. `drawFacts` does not pass it yet; that is Phase 4.
`IncomeLevel` is now exported from `@nullcommerce/shared`.

## Phase 3: drawing templates (`apps/api/src/services/templates.ts`)

1. `pick({ count, seed, audience })`: age, gender and income as one `WHERE`, still ordered by the
   scan-seeded hash, so the same scan always gets the same templates.
2. Pool check: count matching templates first. Too few means widen age first, then income, and report
   what was widened. Never fail for this.
3. Tests against the test database: every filter holds, the same seed gives the same draw, widening when
   the pool is small.

Done when: a filtered draw is correct and repeatable.

Notes from building it:

- `pick({ count, seed, audience })` now returns `{ templates, audience, widened }`: the templates, the
  audience the draw actually used, and which filters were dropped (`'age'`, then `'incomeLevels'`).
  Phase 4 saves that `audience` as `shopper_audience` and passes its income levels to `budgetFor`, so
  budgets always match the shoppers drawn.
- Widening drops a filter whole rather than stretching it, and is checked with a count before drawing.
  Gender is never widened; if too few match, the draw returns fewer and creating shoppers fails with
  `data_unavailable`, as it does today when the library is too small.
- The personas service still calls `pick` without an audience until Phase 4.

## Phase 4: creating shoppers with the audience (`apps/api/src/services/personas.ts`)

1. Migration: `scans.shopper_audience` (nullable jsonb).
2. `POST /scans/:id/personas`: audience = request override, else the scan's suggestion, else none. Saved
   to `shopper_audience` with the shoppers; passed to `templates.pick` and to `budgetFor`.
3. A repeat request (failed shoppers only) keeps using the saved `shopper_audience` and each shopper's
   saved template, so nothing changes for it.
4. `GET /scans/:id` returns `shopperAudience` (and the suggestion inside `profile`).
5. Tests: override wins, suggestion used by default, repeat keeps the saved audience, budgets use the
   allowed levels.

Done when: shoppers can be created with an audience through the API alone (the agent not built yet).

Notes from building it:

- `scans.shopper_audience` (migration `0010`) holds the filters the draw used plus `widened`
  (`shopperAudienceSchema` in `@nullcommerce/shared`). All filters null means no filter; the column itself
  is null only before shoppers exist, or for scans whose shoppers came before this column.
- The audience is the request's `audience`, else the scan's suggestion (its filters, without the reason
  and pages), else none. It is saved in the same transaction as the new shoppers.
- Budgets use the saved audience's income levels (`DrawFactsInput.incomeLevels`), so they always match the
  shoppers actually drawn, widened or not. With none saved, every level is used, as before.
- A repeat request ignores a new `audience`, like `count`: failed shoppers are rewritten from their own
  templates with the audience saved the first time.
- `GET /scans/:id` returns `shopperAudience` as it is saved; the API list in AGENTS.md is updated.

## Phase 5: the Audience agent (`packages/ai`)

1. `agents/audience.ts`: one model call, no pages opened. Input: homepage title and text, the Identity
   description, category names with price ranges, market country and currency. Output: `audienceSchema`.
2. Prompt rules:
   - Default to no filter; narrow only for a clear reason, and cite it in `reason`.
   - Income from prices against the market, never from the brand or look of the site.
   - Gender only from the store's own words ("for men", "women's wear"), never from what a product
     implies.
   - Age only from clear signals (adult products, products for seniors or students); keep it wide.
   - `pages` must be pages the scan read.
3. `apps/api/src/lib/run.ts` runs it after Identity; `build-profile.ts` adds it to the profile. A failed
   or invalid answer saves `audience: null` and does not fail the scan.
4. Tests with a stubbed model: valid answers saved, invalid ones become null, pages not read are dropped.

Done when: a new scan carries a suggested audience.

Notes from building it:

- `packages/ai/src/agents/audience.ts`: one call, no tools. It runs alongside Identity, after Market and
  Categoriser, from the homepage, the market and each category's price range in amounts with the pages
  it was seen on. Pages the scan never read are dropped from its answer.
- Any error or invalid answer is logged and saved as `audience: null`; the scan never fails for it.
- Tried with the real model on three scanned stores (homepage fetched again, categories from the saved
  scan):
  - in.imbesharam.com: age 21–80 (from its 21+ age check), no gender or income filter. This keeps
    older shoppers, by design: nothing on the store says its buyers are young. Narrowing further is the
    merchant's call in Phase 6.
  - jaipur.watch: middle income and above, from watches at ₹27,000–₹1,75,000; no age or gender filter.
  - houseoftbh.com: no filters (fragrances for men and women at ₹499–₹1,499).

## Phase 6: the Overview (`apps/web`)

1. The "Create shoppers" dialog shows "Who shops here" prefilled from the suggestion, with its reason:
   age range (two numbers), gender (Everyone, Women, Men), income levels (a range of the five).
2. The merchant can change or clear each; the dialog sends the `audience` override.
3. Once shoppers exist, the Overview shows the audience they were drawn from, read-only.
4. Shaping logic in `src/lib/` with tests, as for the rest of the Overview.

Done when: a merchant can review and change the audience before creating shoppers.

Notes from building it:

- There is no dialog: the fields sit in the Overview's "Choose who shops" step, under the number of
  shoppers ("Who shops here": ages from and to, gender, household income from and to), prefilled from
  `profile.audience` with its reason. Empty fields mean no filter.
- The form always sends `audience`, so what the merchant saw is what is used; clearing every field sends
  no filters. Its rules are checked on the page (`src/lib/audience.ts`, tested) and again by the API.
- Once shoppers exist, every later step says "Drawn from ages 21–45, everyone, middle to high income.",
  with a note when the draw had to leave a filter out. Scans from before audiences show nothing.
- Checked in the browser on a scan with no suggestion: errors for one age and for income levels out of
  order, the button enabled once fixed, no sideways scroll at phone width. Not checked: the prefilled
  suggestion and the "Drawn from" line with real data, since no scan in the development database has
  them yet (both covered by the helper tests).

## Phase 7: honest reporting

1. Wherever shopper counts appear (Overview, Shoppers page, later the report), say who they were drawn
   from: "10 simulated shoppers, ages 21–50, middle income and above, suggested from the store's prices
   and confirmed by you".
2. Never present the audience as real customer data.

Notes from building it:

- `drawnFromText` (`apps/web/src/lib/audience.ts`, tested) writes one sentence, used on the Overview after
  shoppers exist and on the Shoppers page under the count: "Drawn from ages 25–55, everyone, middle to
  high income, as you set it. This describes the simulated shoppers, not your real customers."
- Who chose it comes from comparing the saved audience with the suggestion: "as we suggested from your
  store's pages and you kept it", "as you changed it from our suggestion", or "as you set it" when there
  was no suggestion. With no filters it says nothing about who chose, and when the draw was widened it
  explains that instead, since what the merchant asked for is not kept.
- The report does not exist yet; it should use the same sentence.
- Checked in the browser by setting `shopper_audience` on one scan in the development database for a
  moment, then setting it back to null.

## Phase 8: rules and checks

1. AGENTS.md, Personas: the rules from "What we are building", and update the Project status API list
   (`audience` on `POST /scans/:id/personas`, `shopperAudience` on scans).
2. Run new scans against three stores and read the result:
   - in.imbesharam.com: younger-leaning ages, everyone, no income filter expected
   - jaipur.watch: middle income and above expected
   - bambulab.com/en-in: little or no filter expected
3. Check each scan's shoppers match the audience and budgets still span each category's range.

Results (new scans through the API, 5 shoppers each from the suggestion, no merchant changes):

| Store             | Suggested audience                                          | Shoppers                                                                                                                  |
| ----------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| in.imbesharam.com | ages 18–80 (from its age check), no gender or income filter | 73, 73, 37, 27, 43; mixed incomes                                                                                         |
| jaipur.watch      | middle income and above, from watches at ₹27,000–₹75,000    | all middle to high; Watches budgets ₹27,000–38,000 (middle) and ₹38,000–53,000 (upper middle), straps up to ₹7,000 (high) |
| bambulab.com      | no filters                                                  | none: the scan found no prices, so creating shoppers is refused (`no_priced_categories`)                                  |

- Every shopper was inside its audience, nothing was widened, and budgets started at each category's
  lowest price and reached its highest across the allowed levels.
- The adult store still got older shoppers, because the agent kept the age range wide as the prompt
  asked. The prompt was then changed (see below).
- `https://bambulab.com/en-in` was scanned as `https://bambulab.com` (scans work on a store's origin),
  and the Categoriser found no prices there. That is a scan problem, not an audience one.
- In the browser, jaipur.watch's Overview said who the shoppers were drawn from and that the merchant kept
  the suggestion, and Bambu Lab's form showed the suggestion's reason.

## Order and size

Phases 1 to 4 need no model and can be built and tested first; the API works with a manual `audience`.
Phase 5 adds the suggestion, Phase 6 the merchant's review, Phase 7 the wording. Each phase can be its
own commit.

## Open questions

1. Should a merchant be able to set an audience on a scan whose agent suggested none? (Proposed: yes, the
   dialog always shows the fields.)
2. When the pool is widened in Phase 3, where is that shown to the merchant?

## After Phase 8: age suggested from the store, not kept wide

Keeping age wide by default left stores with shoppers who looked wrong (73-year-olds on an adult store),
which is the problem this plan set out to fix. The Audience agent now suggests the age range most of a
store's buyers fall in, judged from what it sells and who its pages speak to, starting at an age check's
age, and null only for stores bought from across all adult ages. Gender and income stay strict. The
merchant can still widen or clear it. The prompt also states the 300-character limit on `reason`, which
the model broke once (and the whole suggestion was then lost).

Re-run on stores already scanned (the agent alone):

| Store                            | Age                      | Gender | Income               |
| -------------------------------- | ------------------------ | ------ | -------------------- |
| in.imbesharam.com                | 21–45 (three runs alike) | none   | lower middle to high |
| jaipur.watch                     | 25–60                    | none   | upper middle to high |
| houseoftbh.com                   | 18–45                    | none   | none                 |
| jhajistore.com (pickles, sweets) | none                     | none   | none                 |

This trades some honesty about the edges for shoppers that look like the store's buyers: an older buyer
of an adult store is no longer drawn unless the merchant widens the range.
