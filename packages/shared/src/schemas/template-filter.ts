import {
  type ComparisonOperator,
  comparisonOperators,
  type EqualityOperator,
  equalityOperators,
  isOneOf,
  odataQuerySchema,
  parseFilter,
  parseOdataQuery,
  type Token,
} from './odata';
import { genders, incomeLevels, maritalStatuses } from './template';

// One comparison of a template property with a value.
export type TemplateFilter =
  | { field: 'age' | 'children'; operator: ComparisonOperator; value: number }
  | { field: 'gender'; operator: EqualityOperator; value: (typeof genders)[number] }
  | { field: 'maritalStatus'; operator: EqualityOperator; value: (typeof maritalStatuses)[number] }
  | { field: 'incomeLevel'; operator: EqualityOperator; value: (typeof incomeLevels)[number] };

const properties = ['age', 'children', 'gender', 'maritalStatus', 'incomeLevel'] as const;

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

// Parses a $filter expression on templates. An empty one matches everything.
export const parseTemplateFilter = (input: string) =>
  parseFilter<TemplateFilter>(input, parseComparison);

// The query parameters of listing templates: $filter, $top and $skip, nothing else.
export const listTemplatesQuerySchema = odataQuerySchema.transform(
  parseOdataQuery(parseTemplateFilter),
);

// What the service receives: the comparisons from $filter, all of which must hold, and the page to
// return: at most `top` templates after skipping the first `skip`.
export type ListTemplatesQuery = { filters: TemplateFilter[]; top: number; skip: number };
