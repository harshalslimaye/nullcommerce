import {
  type EqualityOperator,
  equalityOperators,
  isOneOf,
  odataQuerySchema,
  parseFilter,
  parseOdataQuery,
  type Token,
} from './odata';
import { countryIsoPattern } from './payment';

// One comparison of a location property with a value. `country` is the ISO code. A null region means
// a location in a country without regions, written `region eq null`.
export type LocationFilter =
  | { field: 'country'; operator: EqualityOperator; value: string }
  | { field: 'city'; operator: EqualityOperator; value: string }
  | { field: 'region'; operator: EqualityOperator; value: string | null }
  | { field: 'postalCode'; operator: EqualityOperator; value: string }
  | { field: 'source'; operator: EqualityOperator; value: string };

const properties = ['country', 'city', 'region', 'postalCode', 'source'] as const;

// Reads one `property operator value` comparison from the tokens, or says what is wrong with it.
function parseComparison(property?: Token, operator?: Token, value?: Token) {
  if (property?.kind !== 'word') return 'Expected a property name';
  if (!isOneOf(properties, property.text)) return `Unknown property '${property.text}'`;
  if (operator?.kind !== 'word' || !isOneOf(equalityOperators, operator.text)) {
    return `Expected one of ${equalityOperators.join(', ')} after '${property.text}'`;
  }
  if (!value) return `Expected a value after '${property.text} ${operator.text}'`;

  switch (property.text) {
    case 'country': {
      if (value.kind !== 'string' || !countryIsoPattern.test(value.text)) {
        return "'country' must be a two-letter ISO code such as 'IN'";
      }
      return { field: 'country', operator: operator.text, value: value.text } as const;
    }
    case 'region': {
      if (value.kind === 'word' && value.text === 'null') {
        return { field: 'region', operator: operator.text, value: null } as const;
      }
      if (value.kind !== 'string' || value.text.trim() === '') {
        return "'region' must be null or a quoted, non-empty name";
      }
      return { field: 'region', operator: operator.text, value: value.text } as const;
    }
    case 'city':
    case 'postalCode':
    case 'source': {
      if (value.kind !== 'string' || value.text.trim() === '') {
        return `'${property.text}' must be compared with a quoted, non-empty value`;
      }
      return { field: property.text, operator: operator.text, value: value.text } as const;
    }
    default:
      return `Unknown property '${property.text}'`;
  }
}

// Parses a $filter expression on locations. An empty one matches everything.
export const parseLocationFilter = (input: string) =>
  parseFilter<LocationFilter>(input, parseComparison);

// The query parameters of listing locations: $filter, $top and $skip, nothing else.
export const listLocationsQuerySchema = odataQuerySchema.transform(
  parseOdataQuery(parseLocationFilter),
);

// What the service receives: the comparisons from $filter, all of which must hold, and the page to
// return: at most `top` rows after skipping the first `skip`.
export type ListLocationsQuery = { filters: LocationFilter[]; top: number; skip: number };
