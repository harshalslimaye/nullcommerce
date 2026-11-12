import { type BrowsingTier, browsingBudgets, type MustConfirm } from '@nullcommerce/shared';
import type { Shopper } from './api';
import { formatMoney } from './overview';

export type ReadyShopper = Shopper & { persona: NonNullable<Shopper['persona']> };

export const isReady = (shopper: Shopper): shopper is ReadyShopper =>
  shopper.status === 'ready' && shopper.persona !== null;

const mustConfirmLabels: Record<MustConfirm, string> = {
  shipping_cost: 'Shipping cost',
  discount_validity: 'Discount validity',
  stock_availability: 'Stock availability',
  delivery_date: 'Delivery date',
  shipping_method: 'Shipping method',
  tracking: 'Tracking',
  returns_policy: 'Returns policy',
  exchange_policy: 'Exchange policy',
  cancellation_policy: 'Cancellation policy',
  reviews: 'Reviews',
  customer_photos: 'Customer photos',
  seller_reputation: 'Seller reputation',
  customer_support: 'Customer support',
};

export const mustConfirmLabel = (item: MustConfirm) => mustConfirmLabels[item];

export const tierNames: Record<BrowsingTier, string> = {
  quick: 'Quick look',
  normal: 'Some time',
  thorough: 'Takes their time',
  casual: 'Browsing at leisure',
};

const tiers = Object.keys(browsingBudgets) as BrowsingTier[];

// The tier is not saved, only its limits, so it is found again from the page limit. Null for limits
// that match no tier.
export const tierOf = (maxPages: number): BrowsingTier | null =>
  tiers.find((tier) => browsingBudgets[tier].max_pages === maxPages) ?? null;

// "Quick look · up to 10 pages"
export function timeLabel(maxPages: number): string {
  const tier = tierOf(maxPages);
  return `${tier ? `${tierNames[tier]} · ` : ''}up to ${maxPages} pages`;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase())
    .slice(0, 2)
    .join('');

export type Tint = 'olive' | 'terra' | 'ochre' | 'stone';
const tints: Tint[] = ['terra', 'olive', 'ochre', 'stone'];

// A colour for a shopper's avatar that stays the same between visits, from their id.
export function tintOf(id: string): Tint {
  let sum = 0;
  for (const char of id) sum += char.charCodeAt(0);
  return tints[sum % tints.length] ?? 'stone';
}

// "Kochi, Kerala", or the city alone when there is no region.
export const placeOf = ({ city, region }: ReadyShopper['persona']['identity']) =>
  region ? `${city}, ${region}` : city;

export const budgetLabel = ({ min, max, currency }: ReadyShopper['persona']['mission']['budget']) =>
  `${formatMoney(min, currency)} – ${formatMoney(max, currency)}`;

const dayWords = (days: number) => (days === 1 ? '1 day' : `${days} days`);

// "Looking for Attars at ₹1,100 – ₹1,600, needed within 7 days."
export function wantsLine({ mission }: ReadyShopper['persona']): string {
  return `Looking for ${mission.product_interest} at ${budgetLabel(mission.budget)}, needed within ${dayWords(mission.needed_within_days)}.`;
}

export type Filters = { category: string; device: 'all' | 'mobile' | 'desktop' };

// Shoppers that match the filters, grouped by what they look for in the order categories first
// appear. Shoppers still being written or that failed have no category, so they are kept apart.
export function lineUp(shoppers: ReadyShopper[], { category, device }: Filters) {
  const groups = new Map<string, ReadyShopper[]>();
  for (const shopper of shoppers) {
    const { product_interest } = shopper.persona.mission;
    if (category !== 'all' && product_interest !== category) continue;
    if (device !== 'all' && shopper.persona.digital_behavior.device_type !== device) continue;
    groups.set(product_interest, [...(groups.get(product_interest) ?? []), shopper]);
  }
  return [...groups].map(([name, items]) => ({ name, items }));
}

// The categories shoppers look for, in order of first appearance.
export const categoriesOf = (shoppers: ReadyShopper[]) => [
  ...new Set(shoppers.map((shopper) => shopper.persona.mission.product_interest)),
];

// A round step that gives about four ticks up to `max`: 1, 2 or 5 times a power of ten.
const niceStep = (max: number) => {
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? 10 * power;
};

type Category = { name: string; priceRange: { min: number; max: number } | null };

export type BudgetToken = {
  shopper: ReadyShopper;
  // Percent along the axis, and a pixel nudge so shoppers with close budgets sit side by side.
  left: number;
  offset: number;
};

export type BudgetRow = {
  name: string;
  range: string | null;
  // The category's own price range on the axis, in percent.
  left: number;
  width: number;
  tokens: BudgetToken[];
};

// Each shopper sits at the middle of their budget, on their category's row. Tokens closer than
// `minGap` percent are spread `spacing` pixels apart around their average, so none hide another.
export function budgetMap(
  shoppers: ReadyShopper[],
  categories: Category[],
  currency: string,
  { minGap = 6, spacing = 36 } = {},
) {
  const names = categoriesOf(shoppers);
  const priced = names.map(
    (name) => categories.find((category) => category.name === name)?.priceRange ?? null,
  );
  const top = Math.max(
    0,
    ...priced.map((range) => range?.max ?? 0),
    ...shoppers.map((shopper) => shopper.persona.mission.budget.max),
  );
  const step = top > 0 ? niceStep(top) : 1;
  const scale = top > 0 ? Math.ceil(top / step) * step : 1;
  const percent = (amount: number) => (amount / scale) * 100;

  const ticks: { label: string; left: number }[] = [];
  for (let value = 0; top > 0 && value <= scale; value += step) {
    ticks.push({ label: formatMoney(value, currency), left: percent(value) });
  }

  const rows = names.map((name, index): BudgetRow => {
    const range = priced[index] ?? null;
    const mine = shoppers
      .filter((shopper) => shopper.persona.mission.product_interest === name)
      .map((shopper) => {
        const { min, max } = shopper.persona.mission.budget;
        return { shopper, mid: percent((min + max) / 2) };
      })
      .sort((a, b) => a.mid - b.mid);

    const clusters: (typeof mine)[] = [];
    for (const item of mine) {
      const last = clusters.at(-1);
      const previous = last?.at(-1);
      if (last && previous && item.mid - previous.mid < minGap) last.push(item);
      else clusters.push([item]);
    }

    const tokens = clusters.flatMap((cluster) => {
      const average = cluster.reduce((sum, item) => sum + item.mid, 0) / cluster.length;
      return cluster.map(({ shopper }, i) => ({
        shopper,
        left: average,
        offset: (i - (cluster.length - 1) / 2) * spacing,
      }));
    });

    return {
      name,
      range: range
        ? `${formatMoney(range.min, currency)} – ${formatMoney(range.max, currency)}`
        : null,
      left: range ? percent(range.min) : 0,
      width: range ? percent(range.max - range.min) : 0,
      tokens,
    };
  });

  return { ticks, rows };
}

const soonest = 2;
const latest = 30;

// Each shopper as a dot along 2 to 30 days. Shoppers with the same deadline stack upwards.
export function deadlineDots(shoppers: ReadyShopper[]) {
  const stacked = new Map<number, number>();
  return shoppers.map((shopper) => {
    const days = shopper.persona.mission.needed_within_days;
    const level = stacked.get(days) ?? 0;
    stacked.set(days, level + 1);
    const clamped = Math.min(Math.max(days, soonest), latest);
    return {
      id: shopper.id,
      left: ((clamped - soonest) / (latest - soonest)) * 100,
      level,
      title: `${shopper.persona.identity.name.split(' ')[0]} · within ${dayWords(days)}`,
    };
  });
}

// How many shoppers have each amount of time, quickest first.
export const timeCounts = (shoppers: ReadyShopper[]) =>
  tiers.map((tier) => ({
    tier,
    label: tierNames[tier],
    count: shoppers.filter(
      (shopper) => tierOf(shopper.persona.digital_behavior.browsing.max_pages) === tier,
    ).length,
  }));

export const deviceCounts = (shoppers: ReadyShopper[]) => {
  const phones = shoppers.filter(
    (shopper) => shopper.persona.digital_behavior.device_type === 'mobile',
  ).length;
  return { phones, computers: shoppers.length - phones };
};

// The "About you" and "How you shop" sections of a description. Code writes the headings, so they
// are always these; anything else is ignored.
export function descriptionSections(description: string | null) {
  const sections: Record<string, string> = {};
  for (const part of (description ?? '').split(/^## /m).slice(1)) {
    const [heading = '', ...body] = part.split('\n');
    sections[heading.trim()] = body.join('\n').trim();
  }
  return { about: sections['About you'] ?? '', howTheyShop: sections['How you shop'] ?? '' };
}
