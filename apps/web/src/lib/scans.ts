import type { Scan } from './api';

// Where a scan is, from the store being read to its shoppers' visits. The design's "Report ready"
// comes later, with the report; until then a scan whose visits are done is "Visits finished".
export type ScanState =
  | 'reading'
  | 'failed'
  | 'check'
  | 'creating'
  | 'ready'
  | 'visiting'
  | 'visited';

export type Tone = 'progress' | 'olive' | 'terra' | 'stone' | 'brick';

export const scanStates: Record<ScanState, { label: string; tone: Tone }> = {
  reading: { label: 'Reading store', tone: 'progress' },
  check: { label: 'Check what we found', tone: 'terra' },
  creating: { label: 'Creating shoppers', tone: 'progress' },
  ready: { label: 'Shoppers ready', tone: 'stone' },
  visiting: { label: 'Shoppers visiting', tone: 'progress' },
  visited: { label: 'Visits finished', tone: 'olive' },
  failed: { label: "Couldn't read store", tone: 'brick' },
};

// States with work still running, shown under "Running now" and polled for.
export const isRunning = (state: ScanState) =>
  state === 'reading' || state === 'creating' || state === 'visiting';

// Visits waiting for a browser or under way.
export const liveVisits = ({ visits }: Scan) => visits.queued + visits.running;
// Visits that ended, finished or failed.
const doneVisits = ({ visits }: Scan) => visits.finished + visits.failed;

export type ScanRow = {
  id: string;
  name: string;
  host: string;
  state: ScanState;
  // A line under the status, e.g. "3 of 10 ready". Empty when there is nothing to add.
  detail: string;
  scanned: string;
  // How many shoppers the scan has, or null before any are created.
  shoppers: number | null;
  // What the scan found, e.g. "4 categories · India". Null until the store is read.
  found: string | null;
};

export type ScanFilters = { store: string; state: ScanState | ''; q: string };

export type AttentionItem = {
  scanId: string;
  store: string;
  tag: string;
  tone: Tone;
  text: string;
  action: string;
};

const stateOf = (scan: Scan): ScanState => {
  const { status, shoppers } = scan;
  if (status === 'loading') return 'reading';
  if (status === 'failed') return 'failed';
  if (shoppers.total === 0) return 'check';
  if (shoppers.loading > 0) return 'creating';
  if (liveVisits(scan) > 0) return 'visiting';
  return doneVisits(scan) > 0 ? 'visited' : 'ready';
};

const detailOf = (state: ScanState, scan: Scan) => {
  const { total, ready, failed } = scan.shoppers;
  const visits = liveVisits(scan) + doneVisits(scan);
  if (state === 'creating') return `${ready} of ${total} ready`;
  if (state === 'ready' && failed > 0) return `${failed} of ${total} couldn't be created`;
  if (state === 'visiting') return `${doneVisits(scan)} of ${visits} visited`;
  if (state === 'visited' && scan.visits.failed > 0) {
    return `${scan.visits.failed} of ${visits} couldn't finish`;
  }
  return '';
};

// The store's address as a merchant would type it: no scheme and no "www.".
export const storeHost = (url: string) => new URL(url).hostname.replace(/^www\./, '');

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

// "Today", "Yesterday", "12 Nov", or "12 Nov 2025" for another year.
export function formatScanned(date: Date, now: Date): string {
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

const regionNames = new Intl.DisplayNames(['en-IN'], { type: 'region' });

const summarise = (profile: NonNullable<Scan['profile']>) => {
  const count = profile.categories.length;
  const { country } = profile.market;
  const where = country ? (regionNames.of(country) ?? country) : 'Country unclear';
  return `${count} ${count === 1 ? 'category' : 'categories'} · ${where}`;
};

// Keeps the API's order: newest first.
export function toRows(scans: Scan[], now: Date): ScanRow[] {
  return scans.map((scan): ScanRow => {
    const host = storeHost(scan.canonicalUrl);
    const state = stateOf(scan);
    return {
      id: scan.id,
      name: scan.name ?? host,
      host,
      state,
      detail: detailOf(state, scan),
      scanned: formatScanned(new Date(scan.createdAt), now),
      shoppers: scan.shoppers.total || null,
      found: scan.profile ? summarise(scan.profile) : null,
    };
  });
}

export function filterRows(rows: ScanRow[], { store, state, q }: ScanFilters): ScanRow[] {
  const query = q.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (!store || row.host === store) &&
      (!state || row.state === state) &&
      (!query || row.name.toLowerCase().includes(query) || row.host.includes(query)),
  );
}

// One option per store, named after its latest scan that found a name.
export function storeOptions(rows: ScanRow[]): { value: string; label: string }[] {
  const names = new Map<string, string>();
  for (const row of rows) {
    if (!names.has(row.host) || names.get(row.host) === row.host) names.set(row.host, row.name);
  }
  return [...names]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

const failureText: Record<string, string> = {
  robots_disallowed: "We couldn't read this store. Its rules don't allow automated visitors.",
  redirected_elsewhere: 'This address sends visitors to a different website, so we stopped.',
  unreachable: "We couldn't reach this store. Check the address and try again.",
  interrupted: 'We were interrupted while reading this store. Scan it again.',
  model_unavailable: "Reading stores isn't set up on this server yet, so this scan couldn't run.",
};
const defaultFailureText = 'Something went wrong while reading this store. Try scanning it again.';

// What the merchant needs to act on, from each store's latest scan only, so older scans of the
// same store never raise the same problem twice. `rows` must be newest first, as toRows returns.
export function attentionItems(rows: ScanRow[], scans: Scan[]): AttentionItem[] {
  const byId = new Map(scans.map((scan) => [scan.id, scan]));
  const seen = new Set<string>();
  const items: AttentionItem[] = [];

  for (const row of rows) {
    if (seen.has(row.host)) continue;
    seen.add(row.host);
    const scan = byId.get(row.id);
    if (!scan) continue;

    if (row.state === 'failed') {
      items.push({
        scanId: row.id,
        store: row.name,
        tag: "Couldn't read",
        tone: 'brick',
        text: failureText[scan.errorKind ?? ''] ?? defaultFailureText,
        action: 'See why',
      });
    } else if (row.state === 'check') {
      // Shoppers need a country, which is never guessed (see AGENTS.md, Personas).
      items.push({
        scanId: row.id,
        store: row.name,
        tag: 'Needs a check',
        tone: 'terra',
        text: scan.profile?.market.country
          ? 'Confirm the country we found before creating shoppers.'
          : "We couldn't tell which country this store sells to. Pick one before creating shoppers.",
        action: 'Review',
      });
    } else if (row.state === 'ready' && scan.shoppers.failed > 0) {
      const { failed, total } = scan.shoppers;
      items.push({
        scanId: row.id,
        store: row.name,
        tag: 'Some shoppers failed',
        tone: 'brick',
        text: `${failed} of ${total} simulated shoppers couldn't be created. Try creating them again.`,
        action: 'Review',
      });
    } else if (row.state === 'visited' && scan.visits.failed > 0) {
      const { failed, finished } = scan.visits;
      items.push({
        scanId: row.id,
        store: row.name,
        tag: 'Some visits failed',
        tone: 'brick',
        text: `${failed} of ${failed + finished} simulated shoppers couldn't finish their visit. Send them again.`,
        action: 'Review',
      });
    }
  }
  return items;
}
