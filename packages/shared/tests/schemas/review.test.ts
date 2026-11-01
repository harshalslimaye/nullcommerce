import { describe, expect, test } from 'bun:test';
import { type Review, reviewSchema } from '../../src/schemas/review';

const validReview: Review = {
  text: 'Product arrived labeled as Jumbo Salted Peanuts. The peanuts were small and unsalted.',
  category: 'food',
  sentiment: 'negative',
  source: 'amazon-fine-food-reviews',
};

describe('reviewSchema', () => {
  test('accepts a complete review', () => {
    expect(reviewSchema.parse(validReview)).toEqual(validReview);
  });

  test('accepts a null category', () => {
    expect(reviewSchema.safeParse({ ...validReview, category: null }).success).toBe(true);
  });

  test('accepts every sentiment', () => {
    for (const sentiment of ['negative', 'neutral', 'positive']) {
      expect(reviewSchema.safeParse({ ...validReview, sentiment }).success).toBe(true);
    }
  });

  test('trims the text and the source', () => {
    const review = reviewSchema.parse({ ...validReview, text: '  Fine.  ', source: ' set ' });

    expect(review).toMatchObject({ text: 'Fine.', source: 'set' });
  });

  test('rejects empty or whitespace text', () => {
    expect(reviewSchema.safeParse({ ...validReview, text: '' }).success).toBe(false);
    expect(reviewSchema.safeParse({ ...validReview, text: '   ' }).success).toBe(false);
  });

  test('accepts text of 2000 characters and rejects 2001', () => {
    expect(reviewSchema.safeParse({ ...validReview, text: 'a'.repeat(2000) }).success).toBe(true);
    expect(reviewSchema.safeParse({ ...validReview, text: 'a'.repeat(2001) }).success).toBe(false);
  });

  test('rejects an unknown sentiment', () => {
    expect(reviewSchema.safeParse({ ...validReview, sentiment: 'angry' }).success).toBe(false);
  });

  test('rejects a malformed category', () => {
    for (const category of ['Apparel', 'home goods', 'home-goods', '_home', 'home_', '']) {
      expect(reviewSchema.safeParse({ ...validReview, category }).success).toBe(false);
    }
  });

  test('accepts a category made of several words', () => {
    expect(reviewSchema.safeParse({ ...validReview, category: 'home_goods' }).success).toBe(true);
  });

  test('rejects a blank source', () => {
    expect(reviewSchema.safeParse({ ...validReview, source: '   ' }).success).toBe(false);
  });

  test('rejects an unknown key', () => {
    expect(reviewSchema.safeParse({ ...validReview, rating: 5 }).success).toBe(false);
  });
});
