// Works out a simulated shopper's budget from a category's price range and the shopper's income
// level, in code rather than by a model, so the same inputs always give the same budget.
import { incomeLevels, type Template } from '@nullcommerce/shared';

const significantFigures = 2;

const round = (amount: number) => Number(amount.toPrecision(significantFigures));

// Splits the range into one band per income level on a log scale, from `low` (cheapest) to `high`.
// There is no random shift. Rounding can move an end past the range, so each end is kept inside it.
export function budgetFor(
  priceRange: { min: number; max: number },
  incomeLevel: Template['income_level'],
  currency: string,
) {
  const { min, max } = priceRange;
  if (min <= 0 || min > max) {
    throw new RangeError(`Expected a range with 0 < min <= max, but got ${min} to ${max}`);
  }

  const level = incomeLevels.indexOf(incomeLevel);
  const bandWidth = (Math.log(max) - Math.log(min)) / incomeLevels.length;
  const end = (band: number) => {
    const amount = round(Math.exp(Math.log(min) + band * bandWidth));
    return Math.min(Math.max(amount, min), max);
  };

  return { min: end(level), max: end(level + 1), currency };
}
