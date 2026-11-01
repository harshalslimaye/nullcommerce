import { type Db, schema } from '@nullcommerce/db';
import {
  type ListReviewsQuery,
  maxTop,
  type ReviewFilter,
  type Sentiment,
  sentiments,
} from '@nullcommerce/shared';
import { and, asc, eq, isNotNull, isNull, ne, type SQL, sql } from 'drizzle-orm';

const { reviews } = schema;

export const maxPick = 10;

export type PickReviewsQuery = {
  sentiment: Sentiment;
  // The category asked for, or null for no preference.
  category: string | null;
  count: number;
  // Same seed, same reviews. For example the scan id plus the persona's index.
  seed: string;
};

const isWholeNumber = (value: number, min: number, max = Number.POSITIVE_INFINITY) =>
  Number.isInteger(value) && value >= min && value <= max;

// One parsed comparison as a condition. `category ne 'x'` includes the reviews that fit any purchase
// (a null category is not 'x'), which SQL's plain `<>` would leave out.
function condition(filter: ReviewFilter): SQL {
  const { operator } = filter;

  switch (filter.field) {
    case 'sentiment':
      return operator === 'eq'
        ? eq(reviews.sentiment, filter.value)
        : ne(reviews.sentiment, filter.value);
    case 'source':
      return operator === 'eq'
        ? eq(reviews.source, filter.value)
        : ne(reviews.source, filter.value);
    default: {
      const { value } = filter;
      if (value === null) {
        return operator === 'eq' ? isNull(reviews.category) : isNotNull(reviews.category);
      }
      return operator === 'eq'
        ? eq(reviews.category, value)
        : sql`${reviews.category} is distinct from ${value}`;
    }
  }
}

// The library of real shoppers' reviews. Read-only, and called in-process by the persona builder; it
// is not an HTTP route. Invalid arguments are programmer errors, so they throw.
export function createReviews(db: Db) {
  return {
    // One page of the reviews matching all the comparisons given, ordered by id so that pages
    // neither overlap nor skip a review. With no comparisons, every review.
    async list({ filters, top, skip }: ListReviewsQuery) {
      if (!isWholeNumber(top, 0, maxTop)) throw new RangeError(`top must be 0 to ${maxTop}`);
      if (!isWholeNumber(skip, 0)) throw new RangeError('skip must be 0 or more');

      return db
        .select()
        .from(reviews)
        .where(and(...filters.map(condition)))
        .orderBy(asc(reviews.id))
        .limit(top)
        .offset(skip);
    },

    // Chooses `count` reviews of one sentiment for a persona, the same ones for the same arguments.
    // Reviews of the category asked for come first, then reviews that fit any purchase, then the
    // rest; within each group the order depends on the seed. Never repeats a review, and returns
    // fewer than `count` if the table has fewer.
    async pick({ sentiment, category, count, seed }: PickReviewsQuery) {
      if (!sentiments.includes(sentiment)) throw new RangeError(`Unknown sentiment: ${sentiment}`);
      if (!isWholeNumber(count, 0, maxPick)) throw new RangeError(`count must be 0 to ${maxPick}`);
      if (seed.trim() === '') throw new RangeError('seed must not be empty');

      const rank =
        category === null
          ? sql`case when ${reviews.category} is null then 0 else 1 end`
          : sql`case when ${reviews.category} = ${category} then 0 when ${reviews.category} is null then 1 else 2 end`;

      return db
        .select()
        .from(reviews)
        .where(eq(reviews.sentiment, sentiment))
        .orderBy(rank, sql`md5(${reviews.id}::text || ${seed})`, asc(reviews.id))
        .limit(count);
    },
  };
}

export type ReviewService = ReturnType<typeof createReviews>;
