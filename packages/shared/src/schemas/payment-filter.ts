import {
  type EqualityOperator,
  equalityOperators,
  isOneOf,
  odataQuerySchema,
  parseFilter,
  parseOdataQuery,
  type Token,
} from './odata';
import {
  countryIsoPattern,
  type PaymentMethodType,
  paymentMethodCodePattern,
  paymentMethodTypes,
} from './payment';

// One comparison of a payment method property with a value. `country` is the ISO code.
export type PaymentMethodFilter =
  | { field: 'country'; operator: EqualityOperator; value: string }
  | { field: 'code'; operator: EqualityOperator; value: string }
  | { field: 'type'; operator: EqualityOperator; value: PaymentMethodType }
  | { field: 'branded'; operator: EqualityOperator; value: boolean }
  | { field: 'source'; operator: EqualityOperator; value: string };

const properties = ['country', 'code', 'type', 'branded', 'source'] as const;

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
    case 'code': {
      if (value.kind !== 'string' || !paymentMethodCodePattern.test(value.text)) {
        return "'code' must be a lowercase code such as 'credit_card'";
      }
      return { field: 'code', operator: operator.text, value: value.text } as const;
    }
    case 'type': {
      if (value.kind !== 'string' || !isOneOf(paymentMethodTypes, value.text)) {
        return `'type' must be one of ${paymentMethodTypes.map((item) => `'${item}'`).join(', ')}`;
      }
      return { field: 'type', operator: operator.text, value: value.text } as const;
    }
    case 'branded': {
      if (value.kind !== 'word' || (value.text !== 'true' && value.text !== 'false')) {
        return "'branded' must be true or false";
      }
      return { field: 'branded', operator: operator.text, value: value.text === 'true' } as const;
    }
    case 'source': {
      if (value.kind !== 'string' || value.text.trim() === '') {
        return "'source' must be compared with a quoted, non-empty name";
      }
      return { field: 'source', operator: operator.text, value: value.text } as const;
    }
    default:
      return `Unknown property '${property.text}'`;
  }
}

// Parses a $filter expression on payment methods. An empty one matches everything.
export const parsePaymentMethodFilter = (input: string) =>
  parseFilter<PaymentMethodFilter>(input, parseComparison);

// The query parameters of listing payment methods: $filter, $top and $skip, nothing else.
export const listPaymentMethodsQuerySchema = odataQuerySchema.transform(
  parseOdataQuery(parsePaymentMethodFilter),
);

// What the service receives: the comparisons from $filter, all of which must hold, and the page to
// return: at most `top` rows after skipping the first `skip`.
export type ListPaymentMethodsQuery = { filters: PaymentMethodFilter[]; top: number; skip: number };
