// How much time a simulated shopper has to browse, as one of four tiers. Each tier is a budget the
// runner enforces: at most `max_pages` page loads, of which at most `max_products_opened` are
// different product pages.
export const browsingTiers = ['quick', 'normal', 'thorough', 'casual'] as const;

export const browsingBudgets = {
  quick: { max_pages: 10, max_products_opened: 5 },
  normal: { max_pages: 20, max_products_opened: 10 },
  thorough: { max_pages: 30, max_products_opened: 15 },
  casual: { max_pages: 50, max_products_opened: 25 },
} as const satisfies Record<BrowsingTier, { max_pages: number; max_products_opened: number }>;

export type BrowsingTier = (typeof browsingTiers)[number];
export type BrowsingBudget = {
  tier: BrowsingTier;
  max_pages: number;
  max_products_opened: number;
};
