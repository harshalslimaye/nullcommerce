import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { PageHeader, PageMain } from '../../components/app-shell';
import { SearchIcon } from '../../components/icons';
import { NewScanButton } from '../../components/new-scan-dialog';
import { StatusBadge } from '../../components/status-badge';
import { scansQuery } from '../../lib/queries';
import {
  type AttentionItem,
  attentionItems,
  filterRows,
  type ScanFilters,
  type ScanRow,
  type ScanState,
  scanStates,
  storeOptions,
  toRows,
} from '../../lib/scans';

const isState = (value: unknown): value is ScanState =>
  typeof value === 'string' && value in scanStates;

// Filters live in the URL, so a filtered list can be bookmarked or shared.
export const Route = createFileRoute('/scans/')({
  validateSearch: (search: Record<string, unknown>): Partial<ScanFilters> => ({
    store: typeof search.store === 'string' && search.store ? search.store : undefined,
    state: isState(search.state) ? search.state : undefined,
    q: typeof search.q === 'string' && search.q ? search.q : undefined,
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(scansQuery),
  component: ScansPage,
  pendingComponent: () => <ScansLayout>{<ListSkeleton />}</ScansLayout>,
  errorComponent: ({ error }) => (
    <ScansLayout>
      <EmptyState
        title="We couldn't load your scans"
        text={error instanceof Error ? error.message : 'Try again in a moment.'}
      />
    </ScansLayout>
  ),
});

const sectionTitle = 'm-0 font-serif text-xl font-semibold tracking-[-0.01em]';
const control =
  'h-10 w-full rounded-lg border border-border bg-card text-sm text-ink outline-none focus:border-primary focus:ring-3 focus:ring-focus';
// Store, Scanned, Status, Shoppers, and Found from 1280px up, where there is room for it.
const gridCols =
  'grid grid-cols-[minmax(0,2fr)_minmax(0,0.8fr)_minmax(0,2fr)_minmax(0,0.7fr)] gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,0.8fr)_minmax(0,1.9fr)_minmax(0,0.7fr)_minmax(0,2fr)]';
const foundCol = 'hidden xl:block';

function ScansLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader title="Scans" actions={<NewScanButton />} />
      <PageMain>{children}</PageMain>
    </>
  );
}

function ScansPage() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: scans = [] } = useQuery(scansQuery);

  const filters: ScanFilters = {
    store: search.store ?? '',
    state: search.state ?? '',
    q: search.q ?? '',
  };
  const setFilter = (patch: Partial<ScanFilters>) =>
    navigate({
      search: (prev) => {
        const next = { ...prev, ...patch };
        return {
          store: next.store || undefined,
          state: next.state || undefined,
          q: next.q || undefined,
        };
      },
      replace: true,
    });

  if (scans.length === 0) {
    return (
      <ScansLayout>
        <EmptyState
          title="No scans yet"
          text="Scan your store to see it the way your shoppers do. We read its public pages to learn what it sells and at what prices."
          action={<NewScanButton />}
        />
      </ScansLayout>
    );
  }

  const rows = toRows(scans, new Date());
  const attention = attentionItems(rows, scans);
  const visible = filterRows(rows, filters);
  const filtered = Boolean(filters.store || filters.state || filters.q);

  return (
    <ScansLayout>
      {attention.length > 0 && (
        <section className="flex flex-col gap-4">
          <h2 className={sectionTitle}>Needs your attention</h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-6">
            {attention.map((item) => (
              <AttentionCard key={item.scanId} item={item} />
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className={sectionTitle}>All scans</h2>
          <span className="text-[13px] text-stone">
            {visible.length} of {rows.length} scans
          </span>
        </div>

        <div className="flex flex-wrap gap-3">
          <Select
            label="Store"
            className="min-w-[150px] flex-[0_1_200px]"
            value={filters.store}
            onChange={(store) => setFilter({ store })}
            options={[{ value: '', label: 'All stores' }, ...storeOptions(rows)]}
          />
          <Select
            label="Status"
            className="min-w-[150px] flex-[0_1_220px]"
            value={filters.state}
            onChange={(state) => setFilter({ state: isState(state) ? state : '' })}
            options={[
              { value: '', label: 'All statuses' },
              ...Object.entries(scanStates).map(([value, { label }]) => ({ value, label })),
            ]}
          />
          <div className="relative flex-[1_1_260px]">
            <SearchIcon
              size={16}
              className="pointer-events-none absolute top-3 left-3 text-stone"
            />
            <input
              type="search"
              aria-label="Search scans"
              placeholder="Search by store name or address"
              value={filters.q}
              onChange={(event) => setFilter({ q: event.target.value })}
              className={`${control} pr-3 pl-9`}
            />
          </div>
        </div>

        {visible.length === 0 ? (
          <EmptyState
            title="No scans match"
            text="Try another store, status or search."
            action={
              filtered && (
                <button
                  type="button"
                  onClick={() => setFilter({ store: '', state: '', q: '' })}
                  className="h-8 cursor-pointer rounded-lg border border-border bg-card px-3 text-sm font-medium text-ink hover:border-primary hover:text-primary"
                >
                  Clear filters
                </button>
              )
            }
          />
        ) : (
          <ScanList rows={visible} />
        )}
      </section>
    </ScansLayout>
  );
}

function AttentionCard({ item }: { item: AttentionItem }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-semibold">{item.store}</span>
        <StatusBadge tone={item.tone} label={item.tag} dotSize={6} />
      </div>
      <p className="m-0 flex-1 leading-normal text-pretty text-stone">{item.text}</p>
      <div>
        <Link
          to="/scans/$scanId"
          params={{ scanId: item.scanId }}
          className="inline-flex h-8 items-center rounded-lg border border-border bg-card px-3 text-sm font-medium text-ink no-underline hover:border-primary hover:text-primary"
        >
          {item.action} →
        </Link>
      </div>
    </div>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  className: string;
}) {
  return (
    <div className={`relative ${className}`}>
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`${control} cursor-pointer appearance-none pr-8 pl-3`}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span className="pointer-events-none absolute top-[11px] right-3 text-xs text-stone">▾</span>
    </div>
  );
}

const Found = ({ row }: { row: ScanRow }) => (
  <span className={`${foundCol} ${row.found ? '' : 'text-stone'}`}>{row.found ?? '—'}</span>
);

const Status = ({ row }: { row: ScanRow }) => (
  <span className="flex flex-col items-start gap-1">
    <StatusBadge tone={scanStates[row.state].tone} label={scanStates[row.state].label} />
    {row.detail && <span className="text-[13px] text-stone">{row.detail}</span>}
  </span>
);

function ScanList({ rows }: { rows: ScanRow[] }) {
  return (
    <>
      {/* Table from 640px up. */}
      <div className="hidden overflow-hidden rounded-xl border border-border bg-card sm:block">
        <div
          className={`${gridCols} h-11 items-center border-b border-border px-5 text-[13px] font-medium text-stone`}
        >
          <span>Store</span>
          <span>Scanned</span>
          <span>Status</span>
          <span>Shoppers</span>
          <span className={foundCol}>Found</span>
        </div>
        {rows.map((row) => (
          <Link
            key={row.id}
            to="/scans/$scanId"
            params={{ scanId: row.id }}
            className={`${gridCols} min-h-[72px] items-center border-b border-border px-5 text-ink no-underline transition-colors duration-100 last:border-b-0 hover:bg-hover hover:text-ink focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus`}
          >
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate font-medium">{row.name}</span>
              {row.name !== row.host && (
                <span className="truncate text-[13px] text-stone">{row.host}</span>
              )}
            </span>
            <span>{row.scanned}</span>
            <Status row={row} />
            <span className={row.shoppers ? '' : 'text-stone'}>{row.shoppers ?? '—'}</span>
            <Found row={row} />
          </Link>
        ))}
      </div>

      {/* Cards on phones. */}
      <div className="flex flex-col gap-3 sm:hidden">
        {rows.map((row) => (
          <Link
            key={row.id}
            to="/scans/$scanId"
            params={{ scanId: row.id }}
            className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 text-ink no-underline hover:bg-hover hover:text-ink"
          >
            <span className="flex items-start justify-between gap-3">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate font-medium">{row.name}</span>
                {row.name !== row.host && (
                  <span className="truncate text-[13px] text-stone">{row.host}</span>
                )}
              </span>
              <span className="shrink-0 text-[13px] text-stone">{row.scanned}</span>
            </span>
            <span className="flex flex-wrap items-end justify-between gap-2 text-[13px]">
              <Status row={row} />
              <span className="text-stone">
                {row.shoppers ? `${row.shoppers} shoppers · ` : ''}
                {row.found ?? ''}
              </span>
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}

function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-6 py-12 text-center">
      <h3 className="m-0 font-serif text-lg font-semibold">{title}</h3>
      <p className="m-0 max-w-[48ch] leading-normal text-pretty text-stone">{text}</p>
      {action}
    </div>
  );
}

const skeletonWidths = ['60%', '48%', '70%', '55%', '64%', '50%'];
const Bar = ({ width, height }: { width: string | number; height: number }) => (
  <span className="block animate-shimmer rounded-md bg-skel" style={{ width, height }} />
);

function ListSkeleton() {
  return (
    <section className="flex flex-col gap-4" aria-busy="true" aria-label="Loading scans">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className={sectionTitle}>All scans</h2>
        <span className="text-[13px] text-stone">Loading…</span>
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {skeletonWidths.map((width) => (
          <div
            key={width}
            className={`${gridCols} min-h-[72px] items-center border-b border-border px-5 last:border-b-0`}
          >
            <span className="flex flex-col gap-2">
              <Bar width={width} height={12} />
              <Bar width="38%" height={10} />
            </span>
            <Bar width={56} height={12} />
            <Bar width={120} height={22} />
            <Bar width={24} height={12} />
            <span className={foundCol}>
              <Bar width="70%" height={10} />
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
