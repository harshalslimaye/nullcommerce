import {
  defaultPersonaCount,
  type IncomeLevel,
  incomeLevels,
  maxAudienceAge,
  maxPersonaCount,
  minAudienceAge,
} from '@nullcommerce/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { type ReactNode, useId, useState } from 'react';
import { PageHeader, PageMain } from '../../../components/app-shell';
import { ExternalIcon } from '../../../components/icons';
import { StatusBadge, StatusDot } from '../../../components/status-badge';
import {
  CreateShoppersError,
  createShoppers,
  type Scan,
  StartVisitsError,
  startScan,
  startVisits,
} from '../../../lib/api';
import {
  type AudienceErrors,
  type AudienceForm,
  audienceForm,
  drawnFromText,
  type Gender,
  genderLabels,
  incomeLabels,
  parseAudience,
} from '../../../lib/audience';
import {
  type CategoryBar,
  countryName,
  createErrorReason,
  currencyLabel,
  failureReason,
  formatReadAt,
  isSupported,
  languageName,
  type OverviewState,
  overviewState,
  parseShopperCount,
  priceAxis,
  startErrorReason,
  supportedCountries,
} from '../../../lib/overview';
import { scanQuery } from '../../../lib/queries';
import { formatScanned, storeHost, type Tone } from '../../../lib/scans';

export const Route = createFileRoute('/scans/$scanId/')({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(scanQuery(params.scanId)),
  component: OverviewPage,
  pendingComponent: () => (
    <>
      <PageHeader crumbs={[{ label: 'Scans', to: '/scans' }, { label: 'Loading…' }]} />
      <PageMain>
        <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6 sm:p-10">
          <Bar width="40%" height={32} />
          <Bar width={140} height={14} />
          <Bar width="70%" height={16} />
        </div>
      </PageMain>
    </>
  ),
  errorComponent: ({ error }) => (
    <>
      <PageHeader crumbs={[{ label: 'Scans', to: '/scans' }, { label: 'Scan' }]} />
      <PageMain>
        <Card className="p-6">
          <p className="m-0 text-stone">
            {error instanceof Error ? error.message : "We couldn't load this scan."}
          </p>
        </Card>
      </PageMain>
    </>
  ),
});

const chips: Record<OverviewState, { label: string; tone: Tone }> = {
  reading: { label: 'Reading store', tone: 'progress' },
  failed: { label: "Couldn't read store", tone: 'brick' },
  noCountry: { label: 'Check what we found', tone: 'terra' },
  unsupported: { label: 'Not available yet', tone: 'stone' },
  read: { label: 'Store read', tone: 'olive' },
  creating: { label: 'Creating shoppers', tone: 'progress' },
  created: { label: 'Shoppers ready', tone: 'stone' },
  visiting: { label: 'Shoppers visiting', tone: 'progress' },
  visited: { label: 'Visits finished', tone: 'olive' },
};

const serifTitle = 'm-0 font-serif font-semibold';
const sectionTitle = `${serifTitle} text-xl tracking-[-0.01em]`;
const primaryButton =
  'h-10 cursor-pointer whitespace-nowrap rounded-lg border-0 bg-primary px-[18px] text-[15px] font-semibold text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-stone-bg disabled:text-stone';
const secondaryButton =
  'h-9 cursor-pointer whitespace-nowrap rounded-lg border border-border bg-card px-3.5 text-sm font-medium text-ink hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-60';

const Card = ({ className = '', children }: { className?: string; children: ReactNode }) => (
  <section className={`rounded-xl border border-border bg-card ${className}`}>{children}</section>
);

const Bar = ({ width, height }: { width: string | number; height: number }) => (
  <span className="block animate-shimmer rounded-md bg-skel" style={{ width, height }} />
);

function OverviewPage() {
  const { scanId } = Route.useParams();
  const { data: scan } = useQuery(scanQuery(scanId));
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const scanAgain = useMutation({
    mutationFn: (url: string) => startScan(url),
    onSuccess: async (next) => {
      await queryClient.invalidateQueries({ queryKey: ['scans'] });
      await navigate({ to: '/scans/$scanId', params: { scanId: next.id } });
    },
  });

  if (!scan) {
    return (
      <>
        <PageHeader crumbs={[{ label: 'Scans', to: '/scans' }, { label: 'Not found' }]} />
        <PageMain>
          <Card className="p-6">
            <p className="m-0 text-stone">
              We couldn't find this scan. <Link to="/scans">Back to scans</Link>
            </p>
          </Card>
        </PageMain>
      </>
    );
  }

  const state = overviewState(scan);
  const host = storeHost(scan.canonicalUrl);
  const name = scan.name ?? host;
  const rescan = () => scanAgain.mutate(scan.canonicalUrl);

  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Scans', to: '/scans' },
          { label: `${name} · ${formatScanned(new Date(scan.createdAt), new Date())}` },
        ]}
        actions={
          state !== 'reading' && (
            <button
              type="button"
              onClick={rescan}
              disabled={scanAgain.isPending}
              className={`${secondaryButton} hidden sm:block`}
            >
              {scanAgain.isPending ? 'Starting…' : 'Scan again'}
            </button>
          )
        }
      />
      <PageMain>
        <div className="flex flex-col gap-6 sm:gap-8">
          <Hero scan={scan} state={state} name={name} host={host} />

          {state === 'reading' && <Reading />}
          {state === 'failed' && (
            <Failed
              reason={failureReason(scan.errorKind)}
              onRescan={rescan}
              pending={scanAgain.isPending}
            />
          )}
          {scan.profile && (
            <>
              <Market profile={scan.profile} />
              <Categories profile={scan.profile} />
              <div className="flex flex-wrap items-stretch gap-6">
                <SomethingWrong onRescan={rescan} pending={scanAgain.isPending} />
                <NextStep scan={scan} state={state} />
              </div>
            </>
          )}
          {scanAgain.isError && (
            <p className="m-0 text-sm text-brick" role="alert">
              {scanAgain.error.message}
            </p>
          )}
        </div>
      </PageMain>
    </>
  );
}

function Hero({
  scan,
  state,
  name,
  host,
}: {
  scan: Scan;
  state: OverviewState;
  name: string;
  host: string;
}) {
  const chip = chips[state];
  return (
    <Card className="flex flex-col gap-4 p-6 sm:p-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <h1
            className={`${serifTitle} text-[32px] leading-[1.1] tracking-[-0.02em] sm:text-[40px]`}
          >
            {name}
          </h1>
          <a
            href={scan.canonicalUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 self-start font-medium no-underline"
          >
            {host}
            <ExternalIcon size={14} />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
        <StatusBadge tone={chip.tone} label={chip.label} dotSize={6} />
      </div>
      {scan.description && (
        <p className="m-0 mt-2 max-w-[640px] text-lg leading-[1.55] text-pretty">
          {scan.description}
        </p>
      )}
      {scan.profiledAt && (
        <span className="text-[13px] text-stone">
          Read from public pages on {formatReadAt(new Date(scan.profiledAt))}
        </span>
      )}
    </Card>
  );
}

function Reading() {
  return (
    <Card className="flex items-start gap-3 p-6">
      <span className="pt-1.5">
        <StatusDot tone="progress" size={10} />
      </span>
      <div className="flex flex-col gap-1">
        <h2 className={`${serifTitle} text-lg`}>Reading your store</h2>
        <p className="m-0 leading-normal text-pretty text-stone">
          We're reading its public pages to learn where it sells, what it sells and at what prices.
          This usually takes a minute or two, and this page updates when it's done.
        </p>
      </div>
    </Card>
  );
}

function Failed({
  reason,
  onRescan,
  pending,
}: {
  reason: string;
  onRescan: () => void;
  pending: boolean;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-xl bg-brick-bg p-6 sm:p-7">
      <h2 className={`${serifTitle} text-[22px] text-brick`}>We couldn't read this store</h2>
      <p className="m-0 max-w-[640px] leading-[1.55] text-pretty">{reason}</p>
      <div>
        <button type="button" onClick={onRescan} disabled={pending} className={primaryButton}>
          {pending ? 'Starting…' : 'Scan again'}
        </button>
      </div>
    </section>
  );
}

type Profile = NonNullable<Scan['profile']>;

function Tile({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-5">
      <span className="text-[13px] font-medium text-stone">{label}</span>
      <span
        className={`font-serif text-[22px] font-semibold leading-tight ${muted ? 'text-stone' : 'text-ink'}`}
      >
        {value}
      </span>
    </div>
  );
}

function Market({ profile }: { profile: Profile }) {
  const { country, language, currency } = profile.market;
  const unclear = "We couldn't tell";
  return (
    <section className="flex flex-col gap-4">
      <h2 className={sectionTitle}>Where it sells</h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-6">
        {country ? (
          <Tile label="Country" value={countryName(country)} />
        ) : (
          <div className="flex flex-col gap-2 rounded-xl border border-terra bg-card p-5">
            <span className="text-[13px] font-medium text-stone">Country</span>
            <span className="font-serif text-[22px] font-semibold leading-tight text-terra">
              {unclear}
            </span>
            <span className="text-[13px] text-stone">Pick one below, under Next step.</span>
          </div>
        )}
        <Tile
          label="Language"
          value={language ? languageName(language) : unclear}
          muted={!language}
        />
        <Tile
          label="Currency"
          value={currency ? currencyLabel(currency) : unclear}
          muted={!currency}
        />
      </div>
    </section>
  );
}

// Name and role | range | bar, on one row from 640px up; stacked on phones.
const catCols = 'grid grid-cols-1 sm:grid-cols-[minmax(0,1.1fr)_170px_minmax(0,2fr)]';

function CategoryRow({ row }: { row: CategoryBar }) {
  return (
    <div className={`${catCols} items-center gap-2 border-t border-border py-4 sm:gap-6`}>
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <span className="text-base font-semibold">{row.name}</span>
        <span
          className={`flex h-[22px] items-center rounded-lg px-2 text-xs font-medium ${
            row.main ? 'bg-olive-bg text-olive' : 'bg-stone-bg text-stone'
          }`}
        >
          {row.main ? 'Main' : 'Also sells'}
        </span>
      </div>
      <span className={`whitespace-nowrap ${row.range ? 'text-ink' : 'text-stone'}`}>
        {row.range ?? 'No prices seen'}
      </span>
      <div
        aria-hidden="true"
        className={`relative h-2.5 rounded-[5px] ${row.range ? 'bg-stone-bg' : ''}`}
      >
        {row.range && (
          <span
            className={`absolute inset-y-0 rounded-[5px] ${row.main ? 'bg-olive-bar' : 'bg-stone-bar'}`}
            style={{ left: `${row.left}%`, width: `${row.width}%` }}
          />
        )}
      </div>
    </div>
  );
}

function Categories({ profile }: { profile: Profile }) {
  const { ticks, rows } = priceAxis(profile.categories, profile.market.currency);
  const groups = [
    { label: 'Main', items: rows.filter((row) => row.main), axis: true },
    { label: 'Also sells', items: rows.filter((row) => !row.main), axis: false },
  ].filter((group) => group.items.length > 0);
  const count = profile.categories.length;

  return (
    <Card className="flex flex-col gap-6 p-5 sm:p-8">
      <div className="flex flex-col gap-1.5">
        <h2 className={sectionTitle}>
          {count} {count === 1 ? 'category' : 'categories'}
        </h2>
        <p className="m-0 text-stone">
          Simulated shoppers only look for things we saw your store sell.
        </p>
      </div>
      {groups.map((group, index) => (
        <div key={group.label} className="flex flex-col">
          <div className={`${catCols} items-end gap-1 sm:gap-6`}>
            <span className="pb-2.5 text-[13px] font-semibold text-stone">{group.label}</span>
            {(group.axis || index === 0) && ticks.length > 0 && (
              <>
                <span className="hidden sm:block" />
                <div className="relative hidden h-5 text-xs text-stone sm:block">
                  {ticks.map((tick) => (
                    <span
                      key={tick.label}
                      className="absolute whitespace-nowrap"
                      style={{
                        left: `${tick.left}%`,
                        // The end labels stay inside the axis.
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
              </>
            )}
          </div>
          {group.items.map((row) => (
            <CategoryRow key={row.name} row={row} />
          ))}
        </div>
      ))}
      <p className="m-0 border-t border-border pt-4 text-[13px] leading-[1.55] text-pretty text-stone">
        Prices are what a shopper pays today for a single item, rounded. Sale prices count; bundles
        and gift cards don't.
      </p>
    </Card>
  );
}

function SomethingWrong({ onRescan, pending }: { onRescan: () => void; pending: boolean }) {
  return (
    <section className="flex min-w-0 flex-[1_1_320px] flex-col gap-3 rounded-xl border border-border p-6">
      <h2 className={`${serifTitle} text-lg`}>Something wrong?</h2>
      <p className="m-0 leading-[1.55] text-pretty text-stone">
        If we misread your store, scan again. We only read public pages and follow your store's
        rules for automated visitors.
      </p>
      <button
        type="button"
        onClick={onRescan}
        disabled={pending}
        className={`${secondaryButton} mt-1 self-start`}
      >
        {pending ? 'Starting…' : 'Scan again'}
      </button>
    </section>
  );
}

const SeeShoppers = ({ scanId, primary = false }: { scanId: string; primary?: boolean }) => (
  <Link
    to="/scans/$scanId/shoppers"
    params={{ scanId }}
    className={
      primary
        ? `${primaryButton} inline-flex items-center self-start no-underline hover:text-on-primary`
        : 'self-start font-semibold no-underline'
    }
  >
    See shoppers{primary ? '' : ' →'}
  </Link>
);

const createLabel = (count: number | null) => {
  if (count === null) return 'Create shoppers';
  return `Create ${count} shopper${count === 1 ? '' : 's'}`;
};

function NextStep({ scan, state }: { scan: Scan; state: OverviewState }) {
  const queryClient = useQueryClient();
  const [country, setCountry] = useState('');
  const [countInput, setCountInput] = useState(String(defaultPersonaCount));
  const countId = useId();
  const count = parseShopperCount(countInput);
  const [audienceInput, setAudienceInput] = useState(() =>
    audienceForm(scan.profile?.audience ?? null),
  );
  const audience = parseAudience(audienceInput);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['scans'] });
  const create = useMutation({
    mutationFn: (options?: Parameters<typeof createShoppers>[1]) =>
      createShoppers(scan.id, options),
    onSettled: refresh,
  });
  const send = useMutation({ mutationFn: () => startVisits(scan.id), onSettled: refresh });
  const createError =
    create.error instanceof CreateShoppersError
      ? createErrorReason(create.error.code)
      : create.error?.message;
  const sendError =
    send.error instanceof StartVisitsError
      ? startErrorReason(send.error.code)
      : send.error?.message;

  const { total, ready, failed } = scan.shoppers;
  const visits = scan.visits;
  const visitsDone = visits.finished + visits.failed;
  const visitsTotal = visitsDone + visits.queued + visits.running;
  const scanCountry = scan.profile?.market.country;

  let body: ReactNode;
  if (state === 'creating') {
    body = (
      <>
        <h2 className={`${serifTitle} flex items-center gap-2.5 text-[22px]`}>
          <StatusDot tone="progress" size={10} />
          Creating shoppers
        </h2>
        <p className="m-0 leading-[1.55] text-pretty">
          {ready} of {total} simulated shoppers ready. Each one gets a background, a budget, a
          device and something to shop for.
        </p>
        <DrawnFrom scan={scan} />
        <SeeShoppers scanId={scan.id} />
      </>
    );
  } else if (state === 'created') {
    body = (
      <>
        <h2 className={`${serifTitle} text-[22px]`}>Send shoppers through your store</h2>
        <p className="m-0 leading-[1.55] text-pretty">
          {ready} of {total} simulated shoppers are ready.
          {failed > 0 && ` ${failed} couldn't be created.`} Each one browses your store on their own
          device, the way a person would, and stops at the point of deciding. They never add to
          cart, check out or sign in.
        </p>
        <DrawnFrom scan={scan} />
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => send.mutate()}
            disabled={ready === 0 || send.isPending}
            className={primaryButton}
          >
            {send.isPending ? 'Starting…' : `Send ${ready} shopper${ready === 1 ? '' : 's'}`}
          </button>
          <SeeShoppers scanId={scan.id} />
          {failed > 0 && (
            <button
              type="button"
              onClick={() => create.mutate(undefined)}
              disabled={create.isPending}
              className={secondaryButton}
            >
              {create.isPending ? 'Starting…' : `Try the ${failed} again`}
            </button>
          )}
        </div>
      </>
    );
  } else if (state === 'visiting') {
    body = (
      <>
        <h2 className={`${serifTitle} flex items-center gap-2.5 text-[22px]`}>
          <StatusDot tone="progress" size={10} />
          Shoppers visiting
        </h2>
        <p className="m-0 leading-[1.55] text-pretty">
          {visitsDone} of {visitsTotal} simulated shoppers have finished their visit. Each visit
          takes a few minutes; you can watch one as it happens.
        </p>
        <DrawnFrom scan={scan} />
        <SeeShoppers scanId={scan.id} />
      </>
    );
  } else if (state === 'visited') {
    body = (
      <>
        <h2 className={`${serifTitle} text-[22px]`}>Visits finished</h2>
        <p className="m-0 leading-[1.55] text-pretty">
          {visits.finished} of {visitsTotal} simulated shoppers finished their visit.
          {visits.failed > 0 && ` ${visits.failed} couldn't finish.`} See what each one thought, and
          where they stopped.
        </p>
        <DrawnFrom scan={scan} />
        <div className="flex flex-wrap items-center gap-4">
          <SeeShoppers scanId={scan.id} primary />
          {visits.failed > 0 && (
            <button
              type="button"
              onClick={() => send.mutate()}
              disabled={send.isPending}
              className={secondaryButton}
            >
              {send.isPending ? 'Starting…' : `Send the ${visits.failed} again`}
            </button>
          )}
        </div>
      </>
    );
  } else {
    const needsCountry = state === 'noCountry';
    const blocked =
      state === 'unsupported' || (needsCountry && !country) || count === null || !audience.ok;
    body = (
      <>
        <h2 className={`${serifTitle} text-[22px]`}>Choose who shops</h2>
        <p className="m-0 leading-[1.55] text-pretty">
          We'll create {count ?? 'the'} simulated shopper{count === 1 ? '' : 's'}, each looking for
          one of these categories, with budgets based on the prices above. More shoppers take longer
          to create and to send through your store.
        </p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={countId} className="text-sm font-medium">
            Number of shoppers
          </label>
          <input
            id={countId}
            type="number"
            inputMode="numeric"
            min={1}
            max={maxPersonaCount}
            step={1}
            value={countInput}
            onChange={(event) => setCountInput(event.target.value)}
            disabled={create.isPending}
            aria-invalid={count === null ? true : undefined}
            aria-describedby={`${countId}-help`}
            className={`h-10 w-[120px] rounded-lg border bg-card px-3 text-sm text-ink outline-none focus:ring-3 focus:ring-focus ${
              count === null
                ? 'border-brick focus:border-brick'
                : 'border-border focus:border-primary'
            }`}
          />
          <span
            id={`${countId}-help`}
            className={`text-[13px] ${count === null ? 'text-brick' : 'text-stone'}`}
          >
            {count === null
              ? `Enter a whole number from 1 to ${maxPersonaCount}.`
              : `From 1 to ${maxPersonaCount}.`}
          </span>
        </div>
        <WhoShops
          form={audienceInput}
          onChange={setAudienceInput}
          errors={audience.ok ? {} : audience.errors}
          reason={scan.profile?.audience?.reason ?? null}
          disabled={create.isPending}
        />
        {needsCountry && (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Country
            <select
              value={country}
              onChange={(event) => setCountry(event.target.value)}
              className="h-10 max-w-[260px] cursor-pointer rounded-lg border border-border bg-card px-3 text-sm text-ink outline-none focus:border-primary focus:ring-3 focus:ring-focus"
            >
              <option value="">Pick a country</option>
              {supportedCountries.map((code) => (
                <option key={code} value={code}>
                  {countryName(code)}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() =>
              count !== null &&
              audience.ok &&
              create.mutate({
                country: needsCountry ? country : undefined,
                count,
                audience: audience.audience,
              })
            }
            disabled={blocked || create.isPending}
            className={primaryButton}
          >
            {create.isPending ? 'Starting…' : createLabel(count)}
          </button>
          {needsCountry && (
            <span className="text-sm text-stone">
              Pick a country before we create shoppers.{' '}
              {supportedCountries.map(countryName).join(', ')} is the only country available for
              now.
            </span>
          )}
          {state === 'unsupported' && scanCountry && !isSupported(scanCountry) && (
            <span className="text-sm text-stone">
              Creating shoppers isn't available for stores in {countryName(scanCountry)} yet.
            </span>
          )}
        </div>
      </>
    );
  }

  return (
    <section className="flex min-w-0 flex-[1.5_1_400px] flex-col gap-3 rounded-xl bg-olive-bg p-6 sm:p-7">
      <span className="text-[13px] font-semibold text-olive">Next step</span>
      {body}
      {(createError || sendError) && (
        <p className="m-0 text-sm text-brick" role="alert">
          {createError ?? sendError}
        </p>
      )}
    </section>
  );
}

const fieldControl =
  'h-10 rounded-lg border bg-card px-3 text-sm text-ink outline-none focus:ring-3 focus:ring-focus disabled:opacity-60';
const fieldBorder = (invalid: boolean) =>
  invalid ? 'border-brick focus:border-brick' : 'border-border focus:border-primary';

// Who the shoppers are drawn from, prefilled from what the scan suggested. Empty means no filter.
function WhoShops({
  form,
  onChange,
  errors,
  reason,
  disabled,
}: {
  form: AudienceForm;
  onChange: (form: AudienceForm) => void;
  errors: AudienceErrors;
  reason: string | null;
  disabled: boolean;
}) {
  const id = useId();
  const set = (changes: Partial<AudienceForm>) => onChange({ ...form, ...changes });
  const ageInput = (field: 'ageMin' | 'ageMax', label: string) => (
    <input
      type="number"
      inputMode="numeric"
      min={minAudienceAge}
      max={maxAudienceAge}
      step={1}
      placeholder={field === 'ageMin' ? String(minAudienceAge) : String(maxAudienceAge)}
      aria-label={label}
      value={form[field]}
      onChange={(event) => set({ [field]: event.target.value })}
      disabled={disabled}
      aria-invalid={errors.age ? true : undefined}
      aria-describedby={errors.age ? `${id}-age` : undefined}
      className={`${fieldControl} ${fieldBorder(Boolean(errors.age))} w-[84px]`}
    />
  );
  const incomeSelect = (field: 'incomeFrom' | 'incomeTo', label: string) => (
    <select
      aria-label={label}
      value={form[field]}
      onChange={(event) => set({ [field]: event.target.value as '' | IncomeLevel })}
      disabled={disabled}
      aria-invalid={errors.income ? true : undefined}
      aria-describedby={errors.income ? `${id}-income` : undefined}
      className={`${fieldControl} ${fieldBorder(Boolean(errors.income))} cursor-pointer`}
    >
      <option value="">Any</option>
      {incomeLevels.map((level) => (
        <option key={level} value={level}>
          {incomeLabels[level]}
        </option>
      ))}
    </select>
  );

  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
      <legend className="mb-1 p-0 text-sm font-medium">Who shops here</legend>
      <p className="m-0 text-[13px] leading-normal text-stone text-pretty">
        {reason
          ? `Suggested from your store: ${reason} Change anything that doesn't match your customers.`
          : 'Leave these empty to draw shoppers from all adults, or narrow them to match your customers.'}
      </p>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] text-stone">Ages</span>
          <div className="flex items-center gap-2 text-sm">
            {ageInput('ageMin', 'Youngest age')}
            <span className="text-stone">to</span>
            {ageInput('ageMax', 'Oldest age')}
          </div>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] text-stone">Gender</span>
          <select
            value={form.gender}
            onChange={(event) => set({ gender: event.target.value as '' | Gender })}
            disabled={disabled}
            className={`${fieldControl} ${fieldBorder(false)} cursor-pointer`}
          >
            {(['', 'female', 'male'] as const).map((value) => (
              <option key={value} value={value}>
                {genderLabels[value]}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] text-stone">Household income</span>
          <div className="flex items-center gap-2 text-sm">
            {incomeSelect('incomeFrom', 'Lowest income')}
            <span className="text-stone">to</span>
            {incomeSelect('incomeTo', 'Highest income')}
          </div>
        </div>
      </div>
      {errors.age && (
        <span id={`${id}-age`} className="text-[13px] text-brick">
          {errors.age}
        </span>
      )}
      {errors.income && (
        <span id={`${id}-income`} className="text-[13px] text-brick">
          {errors.income}
        </span>
      )}
    </fieldset>
  );
}

// Who the scan's shoppers were drawn from, once they exist. Nothing for scans from before audiences.
function DrawnFrom({ scan }: { scan: Scan }) {
  if (!scan.shopperAudience) return null;
  return (
    <p className="m-0 text-sm text-stone text-pretty">
      {drawnFromText(scan.shopperAudience, scan.profile?.audience ?? null)}
    </p>
  );
}
