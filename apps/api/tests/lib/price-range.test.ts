import { describe, expect, test } from 'bun:test';
import { parsePrice, priceRange } from '../../src/lib/price-range';

const single = (amount: number) => ({ min: amount, max: amount });

describe('parsePrice', () => {
  test.each([
    ['MRP ₹45,000', 45_000],
    ['₹1,299', 1299],
    ['INR 499', 499],
    ['₹1,29,999', 129_999],
    ['₹ 2,400.00', 2400],
  ])('reads %s as %d rupees', (text, amount) => {
    expect(parsePrice(text)).toEqual(single(amount));
  });

  test('rounds to whole units of the currency', () => {
    expect(parsePrice('Rs. 1,299.50')).toEqual(single(1300));
    expect(parsePrice('$19.49')).toEqual(single(19));
  });

  test('takes the sale price when an old price runs into it', () => {
    expect(parsePrice('MRP ₹50,000MRP ₹45,000')).toEqual(single(45_000));
  });

  test.each([['Rs. 249 - 399'], ['₹249 – ₹399'], ['Rs. 249 to Rs. 399']])(
    'reads %s as a range across variants',
    (text) => {
      expect(parsePrice(text)).toEqual({ min: 249, max: 399 });
    },
  );

  test('ignores numbers that are not prices', () => {
    expect(parsePrice('MRP ₹45,000 Save 10%')).toEqual(single(45_000));
    expect(parsePrice('₹2,400 (only 3 left)')).toEqual(single(2400));
  });

  test('reads a bare amount when there is no currency mark', () => {
    expect(parsePrice('45,000')).toEqual(single(45_000));
  });

  test('returns null when there is no amount', () => {
    expect(parsePrice('Sold out')).toBeNull();
    expect(parsePrice('₹0')).toBeNull();
  });
});

describe('priceRange', () => {
  test('turns the lowest and highest price text into amounts', () => {
    expect(priceRange({ min: 'MRP ₹27,000', max: 'MRP ₹1,75,000' }, 'INR')).toEqual({
      min: 27_000,
      max: 175_000,
    });
  });

  test('uses the low end of the min and the high end of the max when they are variant ranges', () => {
    expect(priceRange({ min: 'Rs. 249 - 399', max: 'Rs. 999 - 1,499' }, 'INR')).toEqual({
      min: 249,
      max: 1499,
    });
  });

  test('puts the ends in order if they come swapped', () => {
    expect(priceRange({ min: '₹7,000', max: '₹2,400' }, 'INR')).toEqual({ min: 2400, max: 7000 });
  });

  test('uses the one end it can read when the other cannot be read', () => {
    expect(priceRange({ min: 'Price on request', max: '₹2,400' }, 'INR')).toEqual(single(2400));
  });

  test('returns null when no price can be read', () => {
    expect(priceRange({ min: 'Sold out', max: 'Sold out' }, 'INR')).toBeNull();
    expect(priceRange(null, 'INR')).toBeNull();
  });

  test('returns null when the currency is unknown', () => {
    expect(priceRange({ min: '₹2,400', max: '₹7,000' }, null)).toBeNull();
  });
});
