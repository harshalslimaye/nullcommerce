import { maxPersonaCount } from '@nullcommerce/shared';
import type { Scan } from './api';

// Countries shoppers can be created for. v1 is India only (AGENTS.md, Personas); the API refuses
// others with `unsupported_country`, so this only decides what the page offers.
export const supportedCountries = ['IN'] as const;

// Where a scan's Overview is. The shopper states follow the scan's shopper counts.
export type OverviewState =
  | 'reading'
  | 'failed'
  // Read, but no country was found, so the merchant picks one before shoppers are created.
  | 'noCountry'
  // Read, in a country shoppers can't be created for yet.
  | 'unsupported'
  // Read, with no shoppers yet.
  | 'read'
  | 'creating'
  | 'created'
  // Shoppers sent through the store, some still waiting or browsing.
  | 'visiting'
  // Every visit has ended, finished or failed.
  | 'visited';

export function overviewState(scan: Scan): OverviewState {
  if (scan.status === 'loading') return 'reading';
  if (scan.status === 'failed') return 'failed';
  const { shoppers } = scan;
  if (shoppers.total > 0) {
    if (shoppers.loading > 0) return 'creating';
    const { queued, running, finished, failed } = scan.visits;
    if (queued + running > 0) return 'visiting';
    return finished + failed > 0 ? 'visited' : 'created';
  }
  const country = scan.profile?.market.country;
  if (!country) return 'noCountry';
  return isSupported(country) ? 'read' : 'unsupported';
}

export const isSupported = (country: string) =>
  (supportedCountries as readonly string[]).includes(country);

// How many shoppers the merchant typed, when it's a whole number the API takes; null otherwise.
export function parseShopperCount(input: string): number | null {
  const typed = input.trim();
  if (!/^\d+$/.test(typed)) return null;
  const count = Number(typed);
  return count >= 1 && count <= maxPersonaCount ? count : null;
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });
const currencyNames = new Intl.DisplayNames(['en'], { type: 'currency' });

export const countryName = (code: string) => regionNames.of(code) ?? code;
export const languageName = (code: string) => languageNames.of(code) ?? code;

// "Indian rupee (₹)": the name in sentence case, with the symbol a shopper sees.
export function currencyLabel(code: string): string {
  const name = currencyNames.of(code) ?? code;
  const lower = name.charAt(0) + name.slice(1).toLowerCase();
  const symbol = new Intl.NumberFormat('en-IN', { style: 'currency', currency: code })
    .formatToParts(0)
    .find((part) => part.type === 'currency')?.value;
  return symbol && symbol !== code ? `${lower} (${symbol})` : lower;
}

// Whole units, grouped the local way for rupees: ₹1,75,000.
export const formatMoney = (amount: number, currency: string) =>
  new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(amount);

// "12 Nov, 10:42"
export const formatReadAt = (date: Date) =>
  `${date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, ${date.toLocaleTimeString(
    'en-IN',
    { hour: '2-digit', minute: '2-digit', hour12: false },
  )}`;

type Category = NonNullable<Scan['profile']>['categories'][number];

export type CategoryBar = {
  name: string;
  main: boolean;
  // "₹450 – ₹3,200", or null when no prices were seen.
  range: string | null;
  // Where the bar starts and how long it is, as percentages of the axis.
  left: number;
  width: number;
};

export type PriceAxis = { ticks: { label: string; left: number }[]; rows: CategoryBar[] };

// A round step that gives three to five ticks up to `max`: 1, 2 or 5 times a power of ten.
const niceStep = (max: number) => {
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough);
  return step ?? 10 * power;
};

// One shared price axis for every category, so their ranges can be compared at a glance.
export function priceAxis(categories: Category[], currency: string | null): PriceAxis {
  const top = Math.max(0, ...categories.map((category) => category.priceRange?.max ?? 0));
  const step = top > 0 ? niceStep(top) : 1;
  const scale = top > 0 ? Math.ceil(top / step) * step : 1;
  const money = (amount: number) => (currency ? formatMoney(amount, currency) : String(amount));

  const ticks: PriceAxis['ticks'] = [];
  if (top > 0) {
    for (let value = 0; value <= scale; value += step) {
      ticks.push({ label: money(value), left: (value / scale) * 100 });
    }
  }

  const rows = categories.map(({ name, role, priceRange }): CategoryBar => {
    if (!priceRange) return { name, main: role === 'core', range: null, left: 0, width: 0 };
    const { min, max } = priceRange;
    return {
      name,
      main: role === 'core',
      range: min === max ? money(min) : `${money(min)} – ${money(max)}`,
      left: (min / scale) * 100,
      // At least a sliver, so a single price still shows.
      width: Math.max(((max - min) / scale) * 100, 1),
    };
  });

  return { ticks, rows };
}

const failureText: Record<string, string> = {
  robots_disallowed:
    "Your store's rules for automated visitors don't allow us to read it. We only visit stores that allow it.",
  redirected_elsewhere:
    'This address sends visitors to a different website, so we stopped. Scan the address it goes to instead.',
  unreachable: "We couldn't reach this store. Check the address is right and the store is online.",
  interrupted: 'We were interrupted while reading this store. Scan it again.',
  model_unavailable: "Reading stores isn't set up on this server yet, so this scan couldn't run.",
};

export const failureReason = (errorKind: string | null) =>
  failureText[errorKind ?? ''] ??
  'Something went wrong while reading this store. Try scanning it again.';

// What the API says when shoppers can't be created, in the merchant's words.
const createErrorText: Record<string, string> = {
  scan_not_ready: "We haven't finished reading this store yet.",
  country_required: 'Pick a country before we create shoppers.',
  unsupported_country: "Shoppers can't be created for stores in this country yet.",
  no_priced_categories:
    "We didn't see any prices on your store, so we can't give shoppers a budget.",
  model_unavailable: "Creating shoppers isn't set up on this server yet.",
  data_unavailable: "We're missing the data needed for shoppers in this country.",
};

export const createErrorReason = (error: string) =>
  createErrorText[error] ?? "We couldn't create shoppers. Try again in a moment.";

// What the API says when visits can't start, in the merchant's words.
const startErrorText: Record<string, string> = {
  scan_not_ready: "We haven't finished reading this store yet.",
  no_shoppers: 'None of the shoppers are ready yet.',
  store_not_verified: "We can only send shoppers to a store once we've checked you own it.",
  model_unavailable: "Sending shoppers isn't set up on this server yet.",
  screenshots_unavailable: "Sending shoppers isn't set up on this server yet.",
};

export const startErrorReason = (error: string) =>
  startErrorText[error] ?? "We couldn't send the shoppers. Try again in a moment.";
