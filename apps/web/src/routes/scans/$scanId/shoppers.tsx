import { occupationPhrase } from '@nullcommerce/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { PageHeader, PageMain } from '../../../components/app-shell';
import {
  CalendarIcon,
  ComputerIcon,
  DevicesIcon,
  PhoneIcon,
  TimerIcon,
} from '../../../components/icons';
import { Markdown } from '../../../components/markdown';
import { StatusDot } from '../../../components/status-badge';
import { CreateShoppersError, createShoppers, type Scan, type Shopper } from '../../../lib/api';
import { drawnFromText } from '../../../lib/audience';
import { firstName, visitLine } from '../../../lib/messages';
import { createErrorReason } from '../../../lib/overview';
import { paymentMethodsQuery, scanQuery, shoppersQuery } from '../../../lib/queries';
import { formatScanned, storeHost } from '../../../lib/scans';
import {
  budgetLabel,
  budgetMap,
  deadlineDots,
  descriptionSections,
  deviceCounts,
  type Filters,
  initials,
  isReady,
  lineUp,
  mustConfirmLabel,
  placeOf,
  type ReadyShopper,
  type Tint,
  timeCounts,
  timeLabel,
  tintOf,
  wantsLine,
} from '../../../lib/shoppers';

export const Route = createFileRoute('/scans/$scanId/shoppers')({
  loader: ({ context, params }) =>
    Promise.all([
      context.queryClient.ensureQueryData(scanQuery(params.scanId)),
      context.queryClient.ensureQueryData(shoppersQuery(params.scanId)),
    ]),
  component: ShoppersPage,
  pendingComponent: () => (
    <>
      <PageHeader crumbs={[{ label: 'Scans', to: '/scans' }, { label: 'Shoppers' }]} />
      <PageMain>
        <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-8">
          <Bar width="35%" height={28} />
          <Bar width="60%" height={14} />
          <Bar width="100%" height={160} />
        </section>
      </PageMain>
    </>
  ),
});

const serifTitle = 'm-0 font-serif font-semibold';
const tintClass: Record<Tint, string> = {
  olive: 'bg-olive-bg text-olive',
  terra: 'bg-terra-bg text-terra',
  ochre: 'bg-ochre-bg text-ochre',
  stone: 'bg-stone-bg text-stone',
};

const Bar = ({ width, height }: { width: string | number; height: number }) => (
  <span className="block shrink-0 animate-shimmer rounded-md bg-skel" style={{ width, height }} />
);

function ShoppersPage() {
  const { scanId } = Route.useParams();
  const { data: scan } = useQuery(scanQuery(scanId));
  const { data: shoppers } = useQuery(shoppersQuery(scanId));
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const [filters, setFilters] = useState<Filters>({ category: 'all', device: 'all' });

  if (!scan || !shoppers) {
    return (
      <>
        <PageHeader crumbs={[{ label: 'Scans', to: '/scans' }, { label: 'Not found' }]} />
        <PageMain>
          <p className="m-0 text-stone">
            We couldn't find this scan. <Link to="/scans">Back to scans</Link>
          </p>
        </PageMain>
      </>
    );
  }

  const name = scan.name ?? storeHost(scan.canonicalUrl);
  const crumbs = [
    { label: 'Scans', to: '/scans' as const },
    {
      label: `${name} · ${formatScanned(new Date(scan.createdAt), new Date())}`,
      to: '/scans/$scanId' as const,
      scanId,
    },
    { label: 'Shoppers' },
  ];

  const ready = shoppers.filter(isReady);
  const loading = shoppers.filter((shopper) => shopper.status === 'loading');
  const failed = shoppers.filter((shopper) => shopper.status === 'failed');

  if (shoppers.length === 0) {
    return (
      <>
        <PageHeader crumbs={crumbs} />
        <PageMain>
          <section className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-6 py-12 text-center">
            <h1 className={`${serifTitle} text-xl`}>No shoppers yet</h1>
            <p className="m-0 max-w-[48ch] text-stone">
              Create simulated shoppers from the store's overview. Each one looks for something we
              saw your store sell.
            </p>
            <Link to="/scans/$scanId" params={{ scanId }}>
              Go to the overview
            </Link>
          </section>
        </PageMain>
      </>
    );
  }

  // The first ready shopper is open until the merchant opens or closes one.
  const openId = open === undefined ? (ready[0]?.id ?? null) : open;
  const show = (id: string) => {
    setFilters({ category: 'all', device: 'all' });
    setOpen(id);
    requestAnimationFrame(() =>
      document
        .getElementById(`shopper-${id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };

  return (
    <>
      <PageHeader crumbs={crumbs} />
      <PageMain>
        <div className="flex flex-col gap-6 sm:gap-8">
          <Summary
            scan={scan}
            ready={ready}
            total={shoppers.length}
            loading={loading.length}
            onPick={show}
          />
          {failed.length > 0 && loading.length === 0 && (
            <FailedNotice scanId={scanId} failed={failed.length} total={shoppers.length} />
          )}
          <LineUp
            scan={scan}
            ready={ready}
            loading={loading}
            filters={filters}
            onFilters={setFilters}
            openId={openId}
            onToggle={(id) => setOpen(openId === id ? null : id)}
          />
        </div>
      </PageMain>
    </>
  );
}

function Summary({
  scan,
  ready,
  total,
  loading,
  onPick,
}: {
  scan: Scan;
  ready: ReadyShopper[];
  total: number;
  loading: number;
  onPick: (id: string) => void;
}) {
  const currency =
    scan.profile?.market.currency ?? ready[0]?.persona.mission.budget.currency ?? 'INR';
  const { ticks, rows } = budgetMap(ready, scan.profile?.categories ?? [], currency);
  const { phones, computers } = deviceCounts(ready);
  const dots = deadlineDots(ready);
  const times = timeCounts(ready);

  return (
    <section className="flex flex-col gap-7 rounded-xl border border-border bg-card p-5 sm:p-8">
      <div className="flex flex-col gap-1.5">
        <h1
          className={`${serifTitle} flex items-center gap-2.5 text-[28px] leading-tight tracking-[-0.015em]`}
        >
          {loading > 0 && <StatusDot tone="progress" size={10} />}
          {loading > 0
            ? `${ready.length} of ${total} simulated shoppers`
            : `${ready.length} simulated shoppers`}
        </h1>
        <p className="m-0 text-pretty text-stone">
          {loading > 0
            ? 'The rest are being created. This page updates as each one is ready.'
            : 'Each one looks for something we saw your store sell, with a budget based on its prices.'}
        </p>
        {scan.shopperAudience && (
          <p className="m-0 text-pretty text-sm text-stone">
            {drawnFromText(scan.shopperAudience, scan.profile?.audience ?? null)}
          </p>
        )}
      </div>

      {ready.length > 0 && (
        <>
          <div className="flex flex-col gap-2.5">
            <h2 className="m-0 text-[13px] font-semibold text-stone">
              Budgets, on your store's prices
            </h2>
            <div className="-mx-2 overflow-x-auto px-2 pb-1">
              <div className="flex min-w-[720px] flex-col">
                {rows.map((row) => (
                  <div
                    key={row.name}
                    className="grid h-[72px] grid-cols-[110px_minmax(0,1fr)] items-center border-b border-border"
                  >
                    <span className="flex flex-col gap-0.5 pr-2">
                      <span className="truncate text-sm font-semibold">{row.name}</span>
                      {row.range && <span className="text-xs text-stone">{row.range}</span>}
                    </span>
                    <div className="relative h-[72px]">
                      {row.range && (
                        <span
                          className="absolute top-[26px] h-5 rounded-[10px] bg-sand"
                          style={{ left: `${row.left}%`, width: `${row.width}%` }}
                        />
                      )}
                      {row.tokens.map(({ shopper, left, offset }) => (
                        <BudgetToken
                          key={shopper.id}
                          shopper={shopper}
                          left={left}
                          offset={offset}
                          onPick={onPick}
                        />
                      ))}
                    </div>
                  </div>
                ))}
                <div className="grid grid-cols-[110px_minmax(0,1fr)]">
                  <span />
                  <div className="relative h-6 text-xs text-stone">
                    {ticks.map((tick) => (
                      <span
                        key={tick.label}
                        className="absolute top-2 whitespace-nowrap"
                        style={{
                          left: `${tick.left}%`,
                          transform:
                            tick.left === 0
                              ? 'none'
                              : `translateX(${tick.left === 100 ? -100 : -50}%)`,
                        }}
                      >
                        {tick.label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-6 border-t border-border pt-6">
            <MiniChart icon={<DevicesIcon size={16} />} title="On what">
              <div aria-hidden="true" className="flex flex-wrap gap-1.5 text-ink">
                {[
                  ...Array<'phone'>(phones).fill('phone'),
                  ...Array<'computer'>(computers).fill('computer'),
                ].map((device, index) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: identical glyphs in a fixed order
                    key={index}
                    className="flex size-6 items-center justify-center rounded-md bg-stone-bg"
                  >
                    {device === 'phone' ? <PhoneIcon size={13} /> : <ComputerIcon size={14} />}
                  </span>
                ))}
              </div>
              <span className="text-sm">
                {phones} on a phone · {computers} on a computer
              </span>
            </MiniChart>

            <MiniChart icon={<CalendarIcon size={16} />} title="How soon they need it">
              <div
                className="relative mx-1.5"
                // Tall enough for the highest stack of shoppers who share a deadline.
                style={{ height: 36 + Math.max(0, ...dots.map((dot) => dot.level)) * 8 }}
              >
                <span className="absolute inset-x-0 bottom-2 h-0.5 bg-border" />
                {dots.map((dot) => (
                  <span
                    key={dot.id}
                    title={dot.title}
                    className="absolute -ml-1 size-2 rounded-full bg-ink"
                    style={{ left: `${dot.left}%`, bottom: 5 + dot.level * 8 }}
                  />
                ))}
              </div>
              <div className="-mt-1.5 flex justify-between text-[13px] text-stone">
                <span>2 days</span>
                <span>30 days</span>
              </div>
            </MiniChart>

            <MiniChart icon={<TimerIcon size={16} />} title="How much time they have">
              <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1.5 text-sm">
                {times.map(({ tier, label, count }) => (
                  <TimeRow key={tier} label={label} count={count} />
                ))}
              </div>
            </MiniChart>
          </div>
        </>
      )}
    </section>
  );
}

const TimeRow = ({ label, count }: { label: string; count: number }) => (
  <>
    <span>{label}</span>
    <span aria-hidden="true" className="flex gap-[3px]">
      {Array.from({ length: count }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical dots
        <span key={index} className="size-2 rounded-full bg-stone" />
      ))}
    </span>
    <span className="min-w-3 text-right font-semibold">{count}</span>
  </>
);

function MiniChart({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <span className="flex items-center gap-2 text-[13px] font-semibold text-stone">
        {icon}
        {title}
      </span>
      {children}
    </div>
  );
}

function BudgetToken({
  shopper,
  left,
  offset,
  onPick,
}: {
  shopper: ReadyShopper;
  left: number;
  offset: number;
  onPick: (id: string) => void;
}) {
  const { identity, mission, digital_behavior } = shopper.persona;
  const phone = digital_behavior.device_type === 'mobile';
  return (
    <button
      type="button"
      title={`${identity.name} · ${budgetLabel(mission.budget)}`}
      aria-label={`Show ${identity.name}`}
      onClick={() => onPick(shopper.id)}
      className="group absolute top-9 z-[1] -translate-x-1/2 -translate-y-1/2 cursor-pointer border-0 bg-transparent p-0 hover:z-[5]"
      style={{ left: `calc(${left}% + ${offset}px)` }}
    >
      <span
        className={`relative flex size-8 items-center justify-center rounded-full border-2 border-card text-[11px] font-semibold tracking-[0.02em] group-hover:border-primary ${tintClass[tintOf(shopper.id)]}`}
      >
        {initials(identity.name)}
        <span className="absolute -right-[5px] -bottom-1 flex size-[15px] items-center justify-center rounded-full border border-border bg-card text-stone">
          {phone ? <PhoneIcon size={9} /> : <ComputerIcon size={10} />}
        </span>
      </span>
    </button>
  );
}

function FailedNotice({
  scanId,
  failed,
  total,
}: {
  scanId: string;
  failed: number;
  total: number;
}) {
  const queryClient = useQueryClient();
  const retry = useMutation({
    mutationFn: () => createShoppers(scanId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['scans'] }),
  });
  const error =
    retry.error instanceof CreateShoppersError
      ? createErrorReason(retry.error.code)
      : retry.error?.message;

  return (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-brick-bg px-6 py-5">
      <div className="flex flex-col gap-1">
        <h2 className={`${serifTitle} text-lg text-brick`}>
          {failed} of {total} shoppers couldn't be created
        </h2>
        <p className="m-0 text-sm">
          The others are ready. Trying again writes only the ones that failed.
        </p>
        {error && (
          <p className="m-0 text-sm text-brick" role="alert">
            {error}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => retry.mutate()}
        disabled={retry.isPending}
        className="h-9 cursor-pointer rounded-lg border-0 bg-primary px-3.5 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
      >
        {retry.isPending ? 'Starting…' : 'Try again'}
      </button>
    </section>
  );
}

const chip = (on: boolean) =>
  `h-8 cursor-pointer rounded-lg border px-3 text-sm font-medium ${
    on
      ? 'border-primary bg-active text-primary'
      : 'border-border bg-card text-ink hover:border-primary'
  }`;

function LineUp({
  scan,
  ready,
  loading,
  filters,
  onFilters,
  openId,
  onToggle,
}: {
  scan: Scan;
  ready: ReadyShopper[];
  loading: Shopper[];
  filters: Filters;
  onFilters: (filters: Filters) => void;
  openId: string | null;
  onToggle: (id: string) => void;
}) {
  const country = ready[0]?.persona.identity.country ?? scan.profile?.market.country ?? null;
  const { data: methods = [] } = useQuery({
    ...paymentMethodsQuery(country ?? ''),
    enabled: country !== null,
  });
  // "Prefers UPI", but "Prefers credit card": only brand names keep their capitals.
  const payment = (code: string) => {
    const method = methods.find((candidate) => candidate.code === code);
    if (!method) return code.replaceAll('_', ' ');
    return method.branded ? method.label : method.label.toLowerCase();
  };

  const groups = lineUp(ready, filters);
  const categories = [...new Set(ready.map((shopper) => shopper.persona.mission.product_interest))];
  const devices = [
    { value: 'mobile' as const, label: 'Phone' },
    { value: 'desktop' as const, label: 'Computer' },
  ];

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className={`${serifTitle} text-xl tracking-[-0.01em]`}>The line-up</h2>
        {ready.length > 0 && (
          <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0">
            <legend className="sr-only">Filter shoppers</legend>
            {['all', ...categories].map((category) => (
              <button
                key={category}
                type="button"
                aria-pressed={filters.category === category}
                onClick={() => onFilters({ ...filters, category })}
                className={chip(filters.category === category)}
              >
                {category === 'all' ? 'All' : category}
              </button>
            ))}
            <span className="mx-1 h-5 w-px bg-border" />
            {devices.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={filters.device === value}
                onClick={() =>
                  onFilters({ ...filters, device: filters.device === value ? 'all' : value })
                }
                className={chip(filters.device === value)}
              >
                {label}
              </button>
            ))}
          </fieldset>
        )}
      </div>

      {groups.map((group) => (
        <div key={group.name} className="flex flex-col gap-3">
          <h3 className={`${serifTitle} mt-2 text-[17px]`}>
            Looking for {group.name} · {group.items.length}
          </h3>
          {group.items.map((shopper) => (
            <Ticket
              key={shopper.id}
              shopper={shopper}
              paymentLabel={payment(shopper.persona.digital_behavior.payment_preference)}
              expanded={openId === shopper.id}
              onToggle={() => onToggle(shopper.id)}
            />
          ))}
        </div>
      ))}

      {ready.length > 0 && groups.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-6 py-10 text-center">
          <p className="m-0 text-stone">No shoppers match these filters.</p>
          <button
            type="button"
            onClick={() => onFilters({ category: 'all', device: 'all' })}
            className={chip(false)}
          >
            Clear filters
          </button>
        </div>
      )}

      {loading.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className={`${serifTitle} mt-2 text-[17px]`}>Being created · {loading.length}</h3>
          {loading.map((shopper) => (
            <div
              key={shopper.id}
              aria-hidden="true"
              className="grid min-h-[88px] grid-cols-1 items-center gap-4 rounded-xl border border-border bg-card px-6 py-4 md:grid-cols-[280px_minmax(0,1fr)_248px]"
            >
              <span className="flex items-center gap-3.5">
                <span className="block size-12 shrink-0 animate-shimmer rounded-full bg-skel" />
                <span className="flex flex-1 flex-col gap-2">
                  <Bar width="70%" height={14} />
                  <Bar width="90%" height={10} />
                </span>
              </span>
              <span className="flex flex-col gap-2">
                <Bar width="80%" height={12} />
                <Bar width="60%" height={12} />
              </span>
              <Bar width="80%" height={10} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Ticket({
  shopper,
  paymentLabel,
  expanded,
  onToggle,
}: {
  shopper: ReadyShopper;
  paymentLabel: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { identity, mission, digital_behavior, past_experiences } = shopper.persona;
  const phone = digital_behavior.device_type === 'mobile';
  const meta = [
    identity.age,
    identity.occupation === null ? null : occupationPhrase(identity.occupation),
    placeOf(identity),
  ]
    .filter((part) => part !== null)
    .join(' · ');
  const { about, howTheyShop } = descriptionSections(shopper.description);
  const visit = visitLine(shopper);

  return (
    <article
      id={`shopper-${shopper.id}`}
      className={`relative scroll-mt-4 overflow-hidden rounded-xl border bg-card transition-colors duration-100 ${
        expanded ? 'border-primary' : 'border-border hover:border-primary'
      }`}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="grid w-full cursor-pointer grid-cols-1 border-0 bg-transparent p-0 text-left font-[inherit] text-ink md:min-h-[88px] md:grid-cols-[280px_minmax(0,1fr)_248px]"
      >
        <span className="flex min-w-0 items-center gap-3.5 px-5 py-4 md:px-6 md:py-[18px]">
          <span
            className={`flex size-12 shrink-0 items-center justify-center rounded-full font-serif text-lg font-semibold ${tintClass[tintOf(shopper.id)]}`}
          >
            {initials(identity.name)}
          </span>
          <span className="flex min-w-0 flex-col gap-[3px]">
            <span className="text-base font-semibold">{identity.name}</span>
            <span className="text-[13px] leading-[1.35] text-stone">{meta}</span>
          </span>
        </span>
        <span className="flex min-w-0 flex-col justify-center gap-2.5 border-y-2 border-dashed border-border px-5 py-4 md:border-x-2 md:border-y-0 md:px-6">
          <span className="leading-[1.45] text-pretty">{wantsLine(shopper.persona)}</span>
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-stone">Checks</span>
            {mission.must_confirm.map((item) => (
              <span
                key={item}
                className="flex h-[22px] items-center rounded-lg border border-border px-2 text-xs text-stone"
              >
                {mustConfirmLabel(item)}
              </span>
            ))}
          </span>
        </span>
        <span className="flex flex-col justify-center gap-[5px] px-5 py-4 text-[13px] text-stone md:px-6">
          <span className="flex items-center gap-1.5 text-sm font-medium text-ink">
            {phone ? <PhoneIcon size={14} /> : <ComputerIcon size={14} />}
            {phone ? 'Phone' : 'Computer'}
          </span>
          <span>{timeLabel(digital_behavior.browsing.max_pages)}</span>
          <span>Prefers {paymentLabel}</span>
          {visit && (
            <span className="mt-1 flex items-center gap-1.5 font-medium text-ink">
              <StatusDot tone={visit.tone} size={6} />
              {visit.label}
            </span>
          )}
        </span>
      </button>

      {/* The ticket's punched notches, where its dashed lines meet the top edge. */}
      <span className="absolute -top-[9px] left-[271px] hidden size-4 rounded-full border border-border bg-bg md:block" />
      <span className="absolute -top-[9px] right-[239px] hidden size-4 rounded-full border border-border bg-bg md:block" />

      {expanded && (
        <div className="grid grid-cols-1 gap-6 border-t-2 border-dashed border-border bg-bg p-5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:gap-10 md:px-8 md:pt-7 md:pb-8">
          <div className="flex flex-col gap-3">
            <h4 className="m-0 text-[13px] font-semibold text-stone">About them</h4>
            <Markdown text={about} className="font-serif text-[17px] leading-[1.6]" />
            {howTheyShop && (
              <>
                <h4 className="m-0 mt-2 text-[13px] font-semibold text-stone">How they shop</h4>
                <Markdown text={howTheyShop} className="leading-[1.6]" />
              </>
            )}
          </div>
          <div className="flex flex-col gap-5">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-5">
              <div className="flex flex-col gap-2">
                <h4 className="m-0 text-[13px] font-semibold text-stone">What they'd like</h4>
                {mission.product_preferences.map((item) => (
                  <span key={item} className="text-sm leading-[1.45]">
                    {item}
                  </span>
                ))}
              </div>
              <div className="flex flex-col gap-2">
                <h4 className="m-0 text-[13px] font-semibold text-stone">Must have</h4>
                {mission.constraints.map((item) => (
                  <span
                    key={item}
                    className="flex items-baseline gap-2 text-sm font-medium leading-[1.45]"
                  >
                    <span className="size-1.5 shrink-0 -translate-y-0.5 rounded-[1px] bg-ink" />
                    {item}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <h4 className="m-0 text-[13px] font-semibold text-stone">
                Past shopping experiences
              </h4>
              <ul className="m-0 flex list-disc flex-col gap-2 pl-5 text-sm leading-[1.45]">
                {past_experiences.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <Link
              to="/scans/$scanId/shoppers/$shopperId"
              params={{ scanId: shopper.scanId, shopperId: shopper.id }}
              className="self-start text-sm font-semibold text-primary no-underline hover:text-primary-hover hover:underline"
            >
              See {firstName(identity.name)}'s visit →
            </Link>
          </div>
        </div>
      )}

      {/* DEBUG: raw persona prompt and data, for verification. Remove before shipping. */}
      {expanded && (
        <div className="flex flex-col gap-4 border-t-2 border-dashed border-border bg-bg p-5 md:px-8 md:pb-8">
          <details open>
            <summary className="cursor-pointer text-[13px] font-semibold text-stone">
              Persona prompt (description; the visit rules from SHOPPER_RULES follow it)
            </summary>
            <pre className="mt-2 max-h-[480px] overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-card p-4 text-xs leading-[1.5]">
              {shopper.description}
            </pre>
          </details>
          <details open>
            <summary className="cursor-pointer text-[13px] font-semibold text-stone">
              Persona data (full API record)
            </summary>
            <pre className="mt-2 max-h-[480px] overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-card p-4 text-xs leading-[1.5]">
              {JSON.stringify(shopper, null, 2)}
            </pre>
          </details>
        </div>
      )}
    </article>
  );
}
