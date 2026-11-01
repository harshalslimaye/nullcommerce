import { z } from 'zod';

export const sentiments = ['negative', 'neutral', 'positive'] as const;

// A coarse product area such as `apparel` or `food`: a lowercase slug.
export const reviewCategoryPattern = /^[a-z]+(_[a-z]+)*$/;

// One real shopper's review from a public dataset. It is raw material: a later step rewrites a few
// of them into a simulated shopper's past experiences.
export const reviewSchema = z.strictObject({
  text: z.string().trim().min(1).max(2000),
  // Null means the review fits any purchase.
  category: z.string().regex(reviewCategoryPattern).nullable(),
  sentiment: z.enum(sentiments),
  // The dataset the review came from, so all rows of one dataset can be removed together.
  source: z.string().trim().min(1),
});

export type Sentiment = (typeof sentiments)[number];
export type Review = z.infer<typeof reviewSchema>;
