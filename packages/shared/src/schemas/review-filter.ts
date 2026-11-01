import {
  type EqualityOperator,
  equalityOperators,
  isOneOf,
  odataQuerySchema,
  parseFilter,
  parseOdataQuery,
  type Token,
} from './odata';
import { reviewCategoryPattern, type Sentiment, sentiments } from './review';

// One comparison of a review property with a value. A null category means a review that fits any
// purchase, written `category eq null`.
export type ReviewFilter =
  | { field: 'sentiment'; operator: EqualityOperator; value: Sentiment }
  | { field: 'category'; operator: EqualityOperator; value: string | null }
  | { field: 'source'; operator: EqualityOperator; value: string };

const properties = ['sentiment', 'category', 'source'] as const;

// Reads one `property operator value` comparison from the tokens, or says what is wrong with it.
function parseComparison(property?: Token, operator?: Token, value?: Token) {
  if (property?.kind !== 'word') return 'Expected a property name';
  if (!isOneOf(properties, property.text)) return `Unknown property '${property.text}'`;
  if (operator?.kind !== 'word' || !isOneOf(equalityOperators, operator.text)) {
    return `Expected one of ${equalityOperators.join(', ')} after '${property.text}'`;
  }
  if (!value) return `Expected a value after '${property.text} ${operator.text}'`;

  switch (property.text) {
    case 'sentiment': {
      if (value.kind !== 'string' || !isOneOf(sentiments, value.text)) {
        return `'sentiment' must be one of ${sentiments.map((item) => `'${item}'`).join(', ')}`;
      }
      return { field: 'sentiment', operator: operator.text, value: value.text } as const;
    }
    case 'category': {
      if (value.kind === 'word' && value.text === 'null') {
        return { field: 'category', operator: operator.text, value: null } as const;
      }
      if (value.kind !== 'string' || !reviewCategoryPattern.test(value.text)) {
        return "'category' must be null or a lowercase name such as 'apparel'";
      }
      return { field: 'category', operator: operator.text, value: value.text } as const;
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

// Parses a $filter expression on reviews. An empty one matches everything.
export const parseReviewFilter = (input: string) =>
  parseFilter<ReviewFilter>(input, parseComparison);

// The query parameters of listing reviews: $filter, $top and $skip, nothing else.
export const listReviewsQuerySchema = odataQuerySchema.transform(
  parseOdataQuery(parseReviewFilter),
);

// What the service receives: the comparisons from $filter, all of which must hold, and the page to
// return: at most `top` reviews after skipping the first `skip`.
export type ListReviewsQuery = { filters: ReviewFilter[]; top: number; skip: number };
