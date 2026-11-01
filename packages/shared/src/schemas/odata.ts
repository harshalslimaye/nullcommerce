import { z } from 'zod';

// The parts of a small subset of OData that every list endpoint shares: a `$filter` of comparisons
// joined by `and` (such as `age ge 25 and gender eq 'female'`), and `$top` and `$skip` for paging.
// No `or`, `not`, parentheses or functions. Each endpoint supplies its own properties.

export const comparisonOperators = ['eq', 'ne', 'gt', 'ge', 'lt', 'le'] as const;
export const equalityOperators = ['eq', 'ne'] as const;

export type ComparisonOperator = (typeof comparisonOperators)[number];
export type EqualityOperator = (typeof equalityOperators)[number];

export type Token = { kind: 'string' | 'number' | 'word' | 'other'; text: string };

export type ParsedFilter<T> = { ok: true; filters: T[] } | { ok: false; message: string };

// Strings are single-quoted, with a quote inside written twice ('O''Brien'), as in OData.
const tokenPattern = /\s*(?:('(?:[^']|'')*')|(-?\d+(?:\.\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\S))/y;

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  tokenPattern.lastIndex = 0;

  while (tokenPattern.lastIndex < input.length) {
    const match = tokenPattern.exec(input);
    if (!match) break; // only trailing whitespace is left

    const [, string, number, word, other] = match;
    if (string !== undefined)
      tokens.push({ kind: 'string', text: string.slice(1, -1).replaceAll("''", "'") });
    else if (number !== undefined) tokens.push({ kind: 'number', text: number });
    else if (word !== undefined) tokens.push({ kind: 'word', text: word });
    else tokens.push({ kind: 'other', text: other ?? '' });
  }

  return tokens;
}

export const isOneOf = <T extends string>(list: readonly T[], value: string): value is T =>
  (list as readonly string[]).includes(value);

// Parses a $filter expression into comparisons, all of which must hold. `parseComparison` reads one
// `property operator value` from three tokens and returns the comparison, or a message saying what
// is wrong with it. An empty expression matches everything.
export function parseFilter<T extends object>(
  input: string,
  parseComparison: (property?: Token, operator?: Token, value?: Token) => T | string,
): ParsedFilter<T> {
  const tokens = tokenize(input);
  const filters: T[] = [];

  for (let i = 0; i < tokens.length; i += 4) {
    if (i > 0 && !(tokens[i - 1]?.kind === 'word' && tokens[i - 1]?.text === 'and')) {
      return { ok: false, message: `Expected 'and' but found '${tokens[i - 1]?.text}'` };
    }

    const comparison = parseComparison(tokens[i], tokens[i + 1], tokens[i + 2]);
    if (typeof comparison === 'string') return { ok: false, message: comparison };
    filters.push(comparison);
  }

  // A full set of comparisons plus separators ends on an `and` with nothing after it.
  if (tokens.length > 0 && tokens.length % 4 === 0) {
    return { ok: false, message: "Expected a comparison after 'and'" };
  }

  return { ok: true, filters };
}

// A page is at most this many rows, so no request can ask for a whole table at once.
export const defaultTop = 100;
export const maxTop = 1000;

const wholeNumber = /^\d+$/;

// The query parameters of a list endpoint. Anything else is rejected rather than silently ignored.
export const odataQuerySchema = z.strictObject({
  // biome-ignore lint/style/useNamingConvention: OData names its query options with a leading $
  $filter: z.string().max(1000).optional(),
  // biome-ignore lint/style/useNamingConvention: OData names its query options with a leading $
  $top: z.string().optional(),
  // biome-ignore lint/style/useNamingConvention: OData names its query options with a leading $
  $skip: z.string().optional(),
});

// Turns the query into `{ filters, top, skip }` with the endpoint's own filter parser, or reports
// what is wrong against the parameter it is in.
export const parseOdataQuery =
  <T extends object>(parse: (input: string) => ParsedFilter<T>) =>
  (query: z.infer<typeof odataQuerySchema>, ctx: z.RefinementCtx) => {
    const parsed = parse(query.$filter ?? '');
    if (!parsed.ok) {
      ctx.addIssue({ code: 'custom', message: parsed.message, path: ['$filter'] });
      return z.NEVER;
    }

    let top = defaultTop;
    if (query.$top !== undefined) {
      top = wholeNumber.test(query.$top) ? Number(query.$top) : -1;
      if (top < 0 || top > maxTop) {
        ctx.addIssue({
          code: 'custom',
          message: `$top must be a whole number from 0 to ${maxTop}`,
          path: ['$top'],
        });
        return z.NEVER;
      }
    }

    let skip = 0;
    if (query.$skip !== undefined) {
      skip = wholeNumber.test(query.$skip) ? Number(query.$skip) : -1;
      if (!Number.isSafeInteger(skip) || skip < 0) {
        ctx.addIssue({
          code: 'custom',
          message: '$skip must be a whole number, 0 or more',
          path: ['$skip'],
        });
        return z.NEVER;
      }
    }

    return { filters: parsed.filters, top, skip };
  };
