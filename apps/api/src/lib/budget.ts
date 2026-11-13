// Works out a simulated shopper's budget from a category's price range and the shopper's income
// level, in code rather than by a model, so the same inputs always give the same budget.
import { type IncomeLevel, incomeLevels } from '@nullcommerce/shared';

const significantFigures = 2;

const round = (amount: number) => Number(amount.toPrecision(significantFigures));

// Splits the range into one band per allowed income level on a log scale, from the lowest allowed
// level (cheapest) to the highest. By default every level is allowed, so there are five bands. When a
// scan's audience allows fewer (say middle to high), the same range is split into fewer, wider bands,
// so every price in it still has a shopper. There is no random shift. Rounding can move an end past
// the range, so each end is kept inside it.
export function budgetFor(
  priceRange: { min: number; max: number },
  incomeLevel: IncomeLevel,
  currency: string,
  allowedLevels: readonly IncomeLevel[] = incomeLevels,
) {
  const { min, max } = priceRange;
  if (min <= 0 || min > max) {
    throw new RangeError(`Expected a range with 0 < min <= max, but got ${min} to ${max}`);
  }

  const level = allowedLevels.indexOf(incomeLevel);
  if (level === -1) {
    throw new RangeError(`Income level ${incomeLevel} is not one of ${allowedLevels.join(', ')}`);
  }

  const bandWidth = (Math.log(max) - Math.log(min)) / allowedLevels.length;
  const end = (band: number) => {
    const amount = round(Math.exp(Math.log(min) + band * bandWidth));
    return Math.min(Math.max(amount, min), max);
  };

  return { min: end(level), max: end(level + 1), currency };
}
