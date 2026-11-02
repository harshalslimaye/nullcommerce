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

// What a shopper checks before deciding to buy, grouped for reports. Only checks that apply to any
// product: anything about the product itself belongs in the mission's constraints, and payment is
// covered by the payment preference.
export const mustConfirmGroups = {
  pricing_and_availability: ['shipping_cost', 'discount_validity', 'stock_availability'],
  delivery_and_fulfillment: ['delivery_date', 'shipping_method', 'tracking'],
  returns_and_after_sales: ['returns_policy', 'exchange_policy', 'cancellation_policy'],
  trust_and_credibility: ['reviews', 'customer_photos', 'seller_reputation'],
  customer_service: ['customer_support'],
} as const;

export const mustConfirmItems: MustConfirm[] = Object.values(mustConfirmGroups).flat();

export type BrowsingTier = (typeof browsingTiers)[number];
export type MustConfirmGroup = keyof typeof mustConfirmGroups;
export type MustConfirm = (typeof mustConfirmGroups)[MustConfirmGroup][number];
export type BrowsingBudget = {
  tier: BrowsingTier;
  max_pages: number;
  max_products_opened: number;
};
