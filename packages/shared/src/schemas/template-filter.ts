import { z } from 'zod';
import { genders, incomeLevels, maritalStatuses } from './template';

// A small subset of OData's $filter: comparisons joined by `and`, such as
// `age ge 25 and age le 40 and gender eq 'female'`. No `or`, `not`, parentheses or functions.

export const comparisonOperators = ['eq', 'ne', 'gt', 'ge', 'lt', 'le'] as const;
export const equalityOperators = ['eq', 'ne'] as const;

export type ComparisonOperator = (typeof comparisonOperators)[number];
export type EqualityOperator = (typeof equalityOperators)[number];

// One comparison of a template property with a value.
export type TemplateFilter =
  | { field: 'age' | 'children'; operator: ComparisonOperator; value: number }
  | { field: 'gender'; operator: EqualityOperator; value: (typeof genders)[number] }
  | { field: 'maritalStatus'; operator: EqualityOperator; value: (typeof maritalStatuses)[number] }
  | { field: 'incomeLevel'; operator: EqualityOperator; value: (typeof incomeLevels)[number] };

export type ParsedFilter = { ok: true; filters: TemplateFilter[] } | { ok: false; message: string };

type Token = { kind: 'string' | 'number' | 'word' | 'other'; text: string };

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

const properties = ['age', 'children', 'gender', 'maritalStatus', 'incomeLevel'] as const;

const fail = (message: string): ParsedFilter => ({ ok: false, message });

const isOneOf = <T extends string>(list: readonly T[], value: string): value is T =>
  (list as readonly string[]).includes(value);

// Reads one `property operator value` comparison from the tokens, or says what is wrong with it.
function parseComparison(property?: Token, operator?: Token, value?: Token) {
  if (property?.kind !== 'word') return 'Expected a property name';
  if (!isOneOf(properties, property.text)) return `Unknown property '${property.text}'`;
  if (operator?.kind !== 'word' || !isOneOf(comparisonOperators, operator.text)) {
    return `Expected one of ${comparisonOperators.join(', ')} after '${property.text}'`;
  }
  if (!value) return `Expected a value after '${property.text} ${operator.text}'`;

  switch (property.text) {
    case 'age':
    case 'children': {
      const number = Number(value.text);
      if (value.kind !== 'number' || !Number.isInteger(number)) {
        return `'${property.text}' must be compared with a whole number`;
      }
      return { field: property.text, operator: operator.text, value: number } as const;
    }
    case 'gender':
    case 'maritalStatus':
    case 'incomeLevel': {
      const values = {
        gender: genders,
        maritalStatus: maritalStatuses,
        incomeLevel: incomeLevels,
      }[property.text] as readonly string[];

      if (!isOneOf(equalityOperators, operator.text)) {
        return `'${property.text}' only supports ${equalityOperators.join(' and ')}`;
      }
      if (value.kind !== 'string' || !values.includes(value.text)) {
        return `'${property.text}' must be one of ${values.map((item) => `'${item}'`).join(', ')}`;
      }
      return { field: property.text, operator: operator.text, value: value.text } as TemplateFilter;
    }
    default:
      return `Unknown property '${property.text}'`;
  }
}

// Parses a $filter expression. An empty one matches everything.
export function parseTemplateFilter(input: string): ParsedFilter {
  const tokens = tokenize(input);
  const filters: TemplateFilter[] = [];

  for (let i = 0; i < tokens.length; i += 4) {
    if (i > 0 && !(tokens[i - 1]?.kind === 'word' && tokens[i - 1]?.text === 'and')) {
      return fail(`Expected 'and' but found '${tokens[i - 1]?.text}'`);
    }

    const comparison = parseComparison(tokens[i], tokens[i + 1], tokens[i + 2]);
    if (typeof comparison === 'string') return fail(comparison);
    filters.push(comparison);
  }

  // A full set of comparisons plus separators ends on an `and` with nothing after it.
  if (tokens.length > 0 && tokens.length % 4 === 0)
    return fail("Expected a comparison after 'and'");

  return { ok: true, filters };
}

// A page is at most this many templates, so no request can ask for the whole library at once.
export const defaultTop = 100;
export const maxTop = 1000;

const wholeNumber = /^\d+$/;

// The query parameters of listing templates. Only OData's $filter, $top and $skip are supported; any
// other parameter is rejected rather than silently ignored.
export const listTemplatesQuerySchema = z
  .strictObject({
    // biome-ignore lint/style/useNamingConvention: OData names its query options with a leading $
    $filter: z.string().max(1000).optional(),
    // biome-ignore lint/style/useNamingConvention: OData names its query options with a leading $
    $top: z.string().optional(),
    // biome-ignore lint/style/useNamingConvention: OData names its query options with a leading $
    $skip: z.string().optional(),
  })
  .transform((query, ctx) => {
    const parsed = parseTemplateFilter(query.$filter ?? '');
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
  });

// What the service receives: the comparisons from $filter, all of which must hold, and the page to
// return: at most `top` templates after skipping the first `skip`.
export type ListTemplatesQuery = { filters: TemplateFilter[]; top: number; skip: number };
