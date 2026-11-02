# Plan: `countries` and `payment_methods` tables

Status: built. The seed file is `packages/db/data/payment-methods.json`, made from the v2 candidate
file (`schema_version: 2`) plus the debit and credit card entries from the original v1 file
(section 4). All existing routes stay, including `GET /templates` and `GET /reviews`.

Follows the `reviews` work. This plan adds two tables that hold, for each country, the payment methods
a simulated shopper there might prefer. The persona builder picks one as the shopper's
`payment_preference`, and the shopper then checks whether the store shows it before checkout.

## What a payment method row is

One candidate way to pay online in one country, e.g. UPI in India or Swish in Sweden.

Example rows:

```json
[
  {
    "country": "IN",
    "code": "upi",
    "type": "realtime_bank",
    "label": "UPI",
    "branded": true,
    "position": 1,
    "source": "heuristic, unverified"
  },
  {
    "country": "IN",
    "code": "debit_card",
    "type": "card",
    "label": "Debit card",
    "branded": false,
    "position": 2,
    "source": "heuristic, unverified"
  }
]
```

- `code` is the same in every country (`credit_card` is `credit_card` everywhere), so reports can
  group shoppers by method across countries. It is the brand's slug (`upi`, `apple_pay`) or, for a
  generic method, a fixed generic code (`bank_transfer`, `wallet`, `debit_card`).
- `type` groups methods more coarsely: `debit_card`, `credit_card` and `mada` are all `card`.
- `label` is what the shopper looks for on a page, and what reports show.
- `branded` says whether `label` is a specific logo or name a shopper can confirm. A generic method
  (`wallet`, `bank_transfer`) can rarely be confirmed, so findings about it say "couldn't confirm".

## Hard rules for this feature

These come from `AGENTS.md` and apply to code, tests and docs alike.

- **Not market data.** The lists are heuristic candidates, roughly ordered by plausibility. Never
  present them, in UI copy, reports or model output, as market shares, rankings or proof that a
  country or store supports a method. Every row carries its `source`, and every country its
  `payment_methods_basis`, so this stays visible.
- **`position` is not a weight.** It orders the list for display only. How often a method is drawn
  for shoppers is a per-scan shopper-mix setting: equal by default, adjustable by the merchant.
- **Never transact.** A payment preference is only ever checked against what a store shows outside
  checkout (product page, footer, FAQ, payments page). It is never used to pay, and checkout stays
  blocked at the browser layer.

## 1. Shared values and Zod schema

New file: `packages/shared/src/schemas/payment.ts`, re-exported from `schemas/index.ts`.

| Constant                   | Values                                                                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `paymentMethodTypes`       | `card`, `realtime_bank`, `wallet`, `bank_transfer`, `net_banking`, `cash_on_delivery`, `bnpl`, `cash_voucher`, `invoice`, `bank_debit` |
| `paymentMethodsBases`      | `specific`, `generic_fallback`, `none`                                                                                                 |
| `paymentMethodCodePattern` | `^[a-z0-9]+(_[a-z0-9]+)*$`                                                                                                             |
| `countryIsoPattern`        | `^[A-Z]{2}$` (ISO 3166-1 alpha-2)                                                                                                      |

### `paymentMethodSchema`

One row as the API returns it. A strict object:

- `id`: a uuid.
- `country`: an ISO code matching `countryIsoPattern`.
- `code`: a slug matching `paymentMethodCodePattern`.
- `type`: one of `paymentMethodTypes`.
- `label`: a trimmed, non-empty string.
- `branded`: a boolean.
- `position`: a whole number, 1 or more.
- `source`: a trimmed, non-empty string.

### `paymentMethodsFileSchema`

The seed file (section 4). A strict object:

- `source` and `note`: trimmed, non-empty strings.
- `methods`: a record from `code` to `{ type, label, branded }`. This is the one place a method's
  type and label are written down, so `apple_pay` cannot be a wallet in one country and a card in
  another.
- `countries`: a record from ISO code to `{ basis, methods }`, where `basis` is one of
  `paymentMethodsBases` and `methods` is a list of `code`s.

Refinements, each with its own message:

- every code in a country's list is in `methods`;
- no code appears twice in one country's list;
- `basis: none` has an empty list, and any other basis has a non-empty one;
- an unbranded method of type `card` must be `debit_card` or `credit_card`, so the debit and credit
  split cannot be merged back into a plain `card`.

`PaymentMethodType`, `PaymentMethodsBasis`, `PaymentMethod` and `PaymentMethodsFile` (`z.infer`) go
at the bottom of the file, with the other inferred types.

## 2. Database tables

### `countries`

New file: `packages/db/src/schema/countries.ts`, re-exported from `schema/index.ts`.

| Column                  | Type        | Notes                                         |
| ----------------------- | ----------- | --------------------------------------------- |
| `id`                    | `uuid`      | primary key; the loader derives it from `iso` |
| `name`                  | `text`      | not null, e.g. `India`                        |
| `iso`                   | `text`      | not null, unique, e.g. `IN`                   |
| `payment_methods_basis` | `text` enum | not null, how the country's list was made     |

| Constraint                              | Rule                                                                |
| --------------------------------------- | ------------------------------------------------------------------- |
| `countries_iso_key`                     | `unique (iso)`                                                      |
| `countries_iso_check`                   | `iso ~ '^[A-Z]{2}$'`                                                |
| `countries_name_check`                  | `length(trim(name)) > 0`                                            |
| `countries_payment_methods_basis_check` | `payment_methods_basis in ('specific', 'generic_fallback', 'none')` |

`payment_methods_basis` says whether a country's list was made for that country (`specific`), is a
copied generic default (`generic_fallback`, e.g. Kiribati, Tuvalu), or is missing because there is no
reliable data (`none`, e.g. Antarctica). Reports use it to say when a shopper's payment preference
comes from a generic default.

A global table, like `templates`: not tied to a scan or a user. It is the natural home for other
per-country values later (faker locale, mobile/desktop split, currency), added as columns.

### `payment_methods`

New file: `packages/db/src/schema/payment-methods.ts`, re-exported from `schema/index.ts`. The
`paymentMethodTypes` list is imported from `@nullcommerce/shared`.

| Column       | Type        | Notes                                               |
| ------------ | ----------- | --------------------------------------------------- |
| `id`         | `uuid`      | primary key; the loader derives it from ISO + code  |
| `country_id` | `uuid`      | not null, FK to `countries.id`, `on delete cascade` |
| `code`       | `text`      | not null, e.g. `upi`, `debit_card`                  |
| `type`       | `text` enum | not null                                            |
| `label`      | `text`      | not null, e.g. `UPI`, `Debit card`                  |
| `branded`    | `boolean`   | not null                                            |
| `position`   | `integer`   | not null, 1 = most plausible in that country        |
| `source`     | `text`      | not null, where the list came from                  |

| Constraint                             | Rule                                                  |
| -------------------------------------- | ----------------------------------------------------- |
| `payment_methods_country_code_key`     | `unique (country_id, code)`                           |
| `payment_methods_country_position_key` | `unique (country_id, position)`                       |
| `payment_methods_code_check`           | `code ~ '^[a-z0-9]+(_[a-z0-9]+)*$'`                   |
| `payment_methods_type_check`           | `type in ('card', 'realtime_bank', ...)`, written out |
| `payment_methods_label_check`          | `length(trim(label)) > 0`                             |
| `payment_methods_position_check`       | `position >= 1`                                       |
| `payment_methods_source_check`         | `length(trim(source)) > 0`                            |

The `(country_id, position)` unique constraint doubles as the index for "this country's methods in
order", which is the persona builder's only query. There is no `created_at`, matching the other tables.

Type, label and `branded` repeat in every country that lists a method. That is deliberate (one table
instead of two, about 1,000 rows). The loader writes every row from the file's single `methods`
record, and a test asserts that each `code` has one `type`, `label` and `branded` across the table.

`resetTestDb` finds both tables on its own, because it truncates every table in the schema.

## 3. Migration

1. `bun run db:generate` creates the next numbered file in `packages/db/drizzle/`.
2. Review the generated SQL by hand against the constraints above.
3. `bun run db:migrate` applies it to the dev database.

## 4. Seed file

### The file

`packages/db/data/payment-methods.json`, checked into git. It is the copy people edit; the tables are
the runtime copy. Changes show up as reviewable diffs, and there are no write routes.

```json
{
  "source": "heuristic, unverified",
  "note": "Candidate payment methods per country, roughly ordered by plausibility. Not market data ...",
  "methods": {
    "upi": { "type": "realtime_bank", "label": "UPI", "branded": true },
    "apple_pay": { "type": "wallet", "label": "Apple Pay", "branded": true },
    "debit_card": { "type": "card", "label": "Debit card", "branded": false },
    "credit_card": { "type": "card", "label": "Credit card", "branded": false },
    "bank_transfer": { "type": "bank_transfer", "label": "Bank transfer", "branded": false },
    "wallet": { "type": "wallet", "label": "Mobile wallet", "branded": false }
  },
  "countries": {
    "IN": {
      "basis": "specific",
      "methods": ["upi", "debit_card", "credit_card", "cash_on_delivery", "net_banking", "wallet"]
    },
    "KI": {
      "basis": "generic_fallback",
      "methods": ["bank_transfer", "debit_card", "credit_card", "wallet", "cash_on_delivery"]
    },
    "AQ": { "basis": "none", "methods": [] }
  }
}
```

Generic methods use fixed codes:

| Code               | Type               | Label              |
| ------------------ | ------------------ | ------------------ |
| `debit_card`       | `card`             | Debit card         |
| `credit_card`      | `card`             | Credit card        |
| `bank_transfer`    | `bank_transfer`    | Bank transfer      |
| `net_banking`      | `net_banking`      | Net banking        |
| `realtime_bank`    | `realtime_bank`    | Bank QR payment    |
| `wallet`           | `wallet`           | Mobile wallet      |
| `cash_on_delivery` | `cash_on_delivery` | Cash on delivery   |
| `bnpl`             | `bnpl`             | Buy now, pay later |
| `cash_voucher`     | `cash_voucher`     | Cash voucher       |
| `invoice`          | `invoice`          | Invoice            |
| `bank_debit`       | `bank_debit`       | Bank debit         |

### Building it from v2 (one-off)

A one-off script, not checked in, turns the v2 file into the seed file. You review its output once as
a diff; after that the seed file is edited by hand. The script:

1. **Methods.** Each `{ type, brand }` entry becomes the code `brand`, or the generic code for its
   type when it has no brand. Every brand gets a `methods` entry with `branded: true`:
   - its **type comes from v2**, which retyped several brands (`interac`, `vipps`, `mb_way` and `yappy`
     as `realtime_bank`, `multicaixa` as `card`, `multibanco` and `erip` as `net_banking`). A brand that
     v2 types differently in two countries stops the script.
   - its **label comes from the earlier method list** (`apple_pay` to "Apple Pay"), currently in
     `packages/shared/src/schemas/payment.ts` in `stash@{0}`. A brand with no known label stops the
     script, rather than inventing one, and is filled in by hand.
2. **Debit and credit cards.** Each unbranded `{ "type": "card" }` is replaced by the card entries
   that country had in the v1 file:
   - `debit_card` and `credit_card` stay as they are; v1's `local_card` (Cuba, Algeria, Iran, all
     domestic debit networks) becomes `debit_card`.
   - Each card goes back to its own v1 place: the first takes the v2 card's position, and the second
     returns to where v1 had it among the other methods. In seven countries the two were not next to
     each other in v1 (BD, IL, JP, KR, NG, NL, TW); for example Japan lists `credit_card` first and
     `debit_card` fourth, and keeps that order.
   - Countries that listed only one keep only that one.
   - A v2 country with an unbranded `card` but no card entry in v1 stops the script.
   - Branded cards (`mada`, `knet`, `unionpay`, `mir`, `multicaixa`, `bancontact`) are unchanged.
3. **Restored brands.** `ussd` (Nigeria, `bank_transfer`, "USSD") and `instant_eft` (South Africa,
   `net_banking`, "Instant EFT") replace the generic `net_banking` entries v2 has in their place, at
   the same position, so shoppers there have something specific to look for.
4. **Basis.** Countries in v2's `generic_fallback_country_codes` get `generic_fallback`; countries in
   `no_reliable_data_country_codes`, or with a `null` list, get `none` and an empty list; every other
   country gets `specific`.
5. **Checks.** The output must pass `paymentMethodsFileSchema`, cover the same 249 ISO codes as v2,
   and have no country whose list differs from v2 except by steps 2 and 3. Collapsing the output's
   `debit_card` and `credit_card` back into one `card` (at the first one's position) must give v2's
   list exactly.

v2's other `meta` fields (`selection`, `ordering`, `country_code_standard`, `schema_version`)
describe the data rather than being data. `note` carries their meaning, and the hard rules above
enforce it.

### Country names

The file holds ISO codes only. The loader names each country with
`new Intl.DisplayNames(['en'], { type: 'region' })` (built into Bun, no dependency), e.g. `IN` to
`India`. If a code has no name, the load fails rather than storing the code as the name.

## 5. Loader

`bun run db:load-payment-methods <file> [--dry-run]`, with the code in
`packages/db/src/load-payment-methods.ts` and the entry point in
`packages/db/scripts/load-payment-methods.ts`, like `db:load-templates`. The `source` comes from the
file.

Steps:

1. Read and validate the whole file with `paymentMethodsFileSchema`. Any error stops the load before
   the database is touched.
2. In one transaction:
   - upsert every country by `iso`, updating `name` and `payment_methods_basis`;
   - delete every `payment_methods` row with the file's `source`;
   - insert one row per listed code, with `position` = its index + 1 and `type`, `label` and
     `branded` from `methods`.
3. Print counts only: countries upserted (by basis), methods deleted, methods inserted.

Ids are derived from what a row is, like `templateId` in the templates loader: a country's from its
ISO code, a method's from ISO code plus `code` (uuid v5 with a fixed namespace). So deleting and
re-inserting a source's rows gives them back the same ids.

`--dry-run` validates and prints the counts without writing. Re-running with the same file leaves the
tables as they were. Countries are never deleted by the
loader; a country dropped from the file keeps its row and loses its methods from that source.

## 6. Service

New file: `apps/api/src/services/payment-methods.ts`: `createPaymentMethods(db)` returns
`{ list, forCountry }`. Read-only; invalid arguments are programmer errors, so they throw.

### `list({ filters, top, skip })`

One page of the rows matching all the comparisons, joined with `countries` so each row carries its
`country` ISO code instead of `country_id`. Ordered by `(iso, position)`, so pages neither overlap nor
skip a row.

### `forCountry(iso)`

`{ basis, methods }` for one country: its `payment_methods_basis` and its methods in `position` order.
An unknown ISO code returns `{ basis: 'none', methods: [] }`. An empty list means the shopper has no
payment preference. This is what the persona builder calls; it keeps `basis` so reports can flag
preferences that came from a generic default.

## 7. Route: `GET /rest/v01/payment-methods`

Read-only, in the style of `GET /templates` and `GET /reviews`, and built on the shared OData code in
`packages/shared/src/schemas/odata.ts`. There is no route to create, change or delete a row.

### Request

One optional `$filter`, plus `$top` (default 100, at most 1000) and `$skip`, with the same rules and
`400` responses as the other list routes.

| Property  | Type    | Operators | Example                             |
| --------- | ------- | --------- | ----------------------------------- |
| `country` | text    | `eq` `ne` | `country eq 'IN'`                   |
| `code`    | text    | `eq` `ne` | `code eq 'credit_card'`             |
| `type`    | enum    | `eq` `ne` | `type eq 'wallet'`                  |
| `branded` | boolean | `eq` `ne` | `branded eq true`                   |
| `source`  | text    | `eq` `ne` | `source eq 'heuristic, unverified'` |

Example: `GET /rest/v01/payment-methods?$filter=country eq 'IN'`

### Responses

- `200`: an array of `paymentMethodSchema` rows, ordered by country and position. An empty array when
  nothing matches.
- `400`: `{ "error": "invalid_request", "issues": [...] }`, for any parameter other than `$filter`,
  `$top` and `$skip`, a bad `$top` or `$skip`, or a `$filter` that does not parse (unknown property or
  operator, an unknown type, a malformed ISO code or method code, a `branded` value other than
  `true` or `false`).

### Code

- **Filter** (`packages/shared/src/schemas/payment-filter.ts`): `parsePaymentMethodFilter`,
  `listPaymentMethodsQuerySchema`, and the `PaymentMethodFilter` and `ListPaymentMethodsQuery` types.
  The OData tokenizer may need a boolean token for `true` / `false`.
- **Route** (`apps/api/src/routes/payment-methods.ts`): `createPaymentMethodsRoute(service)`, mounted at
  `${prefix}/payment-methods`. `createApp` now takes `{ paymentMethods, reviews, scans, templates }`.
- **Bruno** (`.bruno/payment-methods/`): list, filter and page requests.

## 8. Tests

Tests live beside `src/`, mirroring it. All rows are made up or taken from the seed file.

- `packages/shared/tests/schemas/payment.test.ts`: the row schema and the file schema accept valid
  input, and reject: an unknown type or basis; a malformed code or ISO code; a code missing from
  `methods`; a code listed twice; `basis: none` with methods, or another basis with none; an
  unbranded `card` method other than `debit_card` or `credit_card`; an empty `source` or `label`.
- `packages/shared/tests/schemas/payment-filter.test.ts`: every property and operator, and each `400`
  case above.
- `packages/db/tests/schema/countries.test.ts` and `payment-methods.test.ts` (against the test
  database): each check and unique constraint rejects a bad row by name; deleting a country deletes
  its methods.
- `packages/db/tests/load-payment-methods.test.ts`: a small file loads; re-running it changes no
  counts; a second load with fewer methods replaces that source's rows; a changed basis is updated;
  an invalid file writes nothing; `--dry-run` writes nothing; an unnamed ISO code fails.
- `packages/db/tests/data/payment-methods.test.ts`: the real seed file passes the file schema, covers
  249 ISO codes, lists India as `upi, debit_card, credit_card, cash_on_delivery, net_banking, wallet`,
  keeps Japan's `credit_card` first and `debit_card` fourth, gives Cuba, Algeria and Iran
  `debit_card`,
  marks the 15 fallback countries `generic_fallback` and the 8 empty ones `none`, lists `ussd` for NG
  and `instant_eft` for ZA, and uses every method in `methods`.
- `apps/api/tests/services/payment-methods.test.ts` (against the test database): `list` filters,
  orders and pages; `forCountry` returns the basis and position order, and `{ basis: 'none', methods:
  [] }` for an unknown country; every `code` has one `type`, `label` and `branded` across the table.
- `apps/api/tests/routes/payment-methods.test.ts` (with a stub service, no database): `200` and each
  `400` case.

## 9. Running it

1. Run the one-off script and review the seed file's diff.
2. `bun run db:generate`, then review the SQL and `bun run db:migrate`.
3. `bun run db:load-payment-methods packages/db/data/payment-methods.json --dry-run`, then without
   `--dry-run`.
4. `bun run test`, `bun run typecheck`, `bun run lint`.

## Out of scope

- A `GET /countries` route.
- Other per-country columns (faker locale, device split, currency, city and zip pairs).
- Drawing a shopper's preference: the per-scan mix weights and the seeded draw belong to the persona
  builder.
- The `personas.payment_preference` foreign key to `payment_methods.id`; it comes with the personas
  table.
- Detecting which methods a store shows; that belongs to the store scan or the shopper run.
- Any route that writes countries or payment methods.

## Decisions

- **Two tables:** `countries (id, name, iso, payment_methods_basis)` and `payment_methods (id,
  country_id, code, type, label, branded, position, source)`. One method row per country, with type,
  label and `branded` repeated.
- **`code` is the brand slug or a fixed generic code.** v2's `brand` slug becomes `code`, so there is
  no separate `brand` column; `branded` says which kind it is.
- **One `methods` record in the seed file** holds every method's type, label and `branded`, so they
  cannot differ between countries.
- **Debit and credit cards are separate codes** with the same `type`: stores show EMI, bank offers
  and card restrictions for one and not the other. The file schema rejects a plain unbranded `card`.
- **`ussd` and `instant_eft` are restored** for Nigeria and South Africa instead of generic
  `net_banking`.
- **v2's fallback and no-data lists become `payment_methods_basis`** on each country.
- **The JSON file in git is the copy people edit**, loaded with a command. No write routes.
- **Country names come from `Intl.DisplayNames`**, not from the file.
- **All existing routes stay**, and payment methods get a read-only route in the same style.

## Open questions

- Should country names be checked into the file instead, so they are reviewable and do not depend on
  the runtime's locale data?
- Who may call `GET /payment-methods`? The API has no authentication today; the data is not
  sensitive, but the same question is open for `/reviews`.
- Once `personas.payment_preference` references `payment_methods.id`, the loader's delete would
  break those references (or be blocked by them), even though the re-inserted rows get the same ids.
  Switch then to upserting by id and deleting only the codes no longer listed.
- Are the generic labels right ("Bank QR payment" for an unbranded `realtime_bank`, "Mobile wallet"
  for `wallet`)? They are what reports show for those methods.
