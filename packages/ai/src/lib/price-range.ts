// Turns price text copied from store pages into a price range, in code rather than by a model, so
// the arithmetic is exact and the same on every run.

export type PriceRange = { min: number; max: number };

// Digits with optional thousands separators (Indian 1,29,999 or Western 129,999) and decimals.
const AMOUNT = String.raw`\d[\d,]*(?:\.\d+)?`;
const CURRENCY_MARK = String.raw`(?:[₹$€£¥]|Rs\.?|[A-Z]{3})`;

const NUMBER = new RegExp(AMOUNT, 'g');
// An amount right after a currency mark (₹, Rs., $, a code like INR), which makes it a price
// rather than a percentage or a stock count.
const MARKED_NUMBER = new RegExp(`${CURRENCY_MARK}\\s*(${AMOUNT})`, 'g');
// A product priced across its variants, such as "Rs. 249 - 399" or "₹249 to ₹399".
const VARIANT_RANGE = new RegExp(
  `(${AMOUNT})\\s*(?:-|–|—|to)\\s*${CURRENCY_MARK}?\\s*(${AMOUNT})`,
  'i',
);

// An amount in whole units of the currency (rupees for INR), rounded: "1,299.50" is 1300.
const toAmount = (text: string) => {
  const value = Math.round(Number(text.replaceAll(',', '')));
  return Number.isFinite(value) && value > 0 ? value : null;
};

// The prices one piece of page text stands for, in whole units of the currency, or null when none
// can be read.
// - "Rs. 249 - 399" is a product priced across its variants: 249 to 399.
// - "MRP ₹50,000MRP ₹45,000" is an old price run into a sale price: only the lower one, which
//   is what the shopper pays today.
// - Numbers after a currency mark win over bare ones, so "₹45,000 Save 10%" is ₹45,000, not 10.
export function parsePrice(text: string): PriceRange | null {
  const variants = text.match(VARIANT_RANGE);
  if (variants) {
    const low = toAmount(variants[1] ?? '');
    const high = toAmount(variants[2] ?? '');
    if (low !== null && high !== null) {
      return { min: Math.min(low, high), max: Math.max(low, high) };
    }
  }

  const marked = [...text.matchAll(MARKED_NUMBER)].map((match) => match[1] ?? '');
  const amounts = (marked.length > 0 ? marked : (text.match(NUMBER) ?? []))
    .map(toAmount)
    .filter((amount) => amount !== null);
  if (amounts.length === 0) return null;

  const price = Math.min(...amounts);
  return { min: price, max: price };
}

// The range a category's lowest and highest price text stands for. Null when neither end can be
// read, or when the store's currency is unknown, since an amount means nothing without it. When
// only one end can be read, the range is that one price.
export function priceRange(
  text: { min: string; max: string } | null,
  currency: string | null,
): PriceRange | null {
  if (!text || !currency) return null;

  const low = parsePrice(text.min);
  const high = parsePrice(text.max);
  const ends = [low?.min, high?.max].filter((amount) => amount !== undefined);
  if (ends.length === 0) return null;

  return { min: Math.min(...ends), max: Math.max(...ends) };
}
