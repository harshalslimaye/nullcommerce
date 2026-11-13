import { occupationPhrase } from '@nullcommerce/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { PageHeader, PageMain } from '../../../components/app-shell';
import {
  BackIcon,
  CheckIcon,
  ClockIcon,
  CompassIcon,
  DocumentIcon,
  ExpandIcon,
  LockIcon,
  NoIcon,
  OpenIcon,
  ScrollIcon,
  SearchIcon,
  WarningIcon,
} from '../../../components/icons';
import { Markdown } from '../../../components/markdown';
import { StatusDot } from '../../../components/status-badge';
import { type Message, type Scan, screenshotUrl } from '../../../lib/api';
import {
  type ActionIcon,
  endCard,
  firstName,
  formatTime,
  type OutcomeBadge,
  outcomeBadge,
  type StreamItem,
  streamItems,
  usageLine,
  visitStatus,
} from '../../../lib/messages';
import { formatMoney } from '../../../lib/overview';
import { isVisitLive, messagesQuery, scanQuery, shopperQuery } from '../../../lib/queries';
import { formatScanned, storeHost } from '../../../lib/scans';
import {
  descriptionSections,
  initials,
  isReady,
  placeOf,
  type ReadyShopper,
} from '../../../lib/shoppers';

export const Route = createFileRoute('/scans/$scanId/shoppers_/$shopperId')({
  loader: ({ context, params }) =>
    Promise.all([
      context.queryClient.ensureQueryData(scanQuery(params.scanId)),
      context.queryClient.ensureQueryData(shopperQuery(params.shopperId)),
      context.queryClient.ensureQueryData(messagesQuery(params.shopperId)),
    ]),
  component: ShopperPage,
  pendingComponent: LoadingVisit,
});

const serif = 'font-serif';
const column = 'mx-auto flex w-full max-w-[720px] flex-col gap-4 sm:gap-5';

// The gutter that holds avatars and action icons, and the gap beside it.
const rowGrid =
  'grid grid-cols-[24px_minmax(0,1fr)] gap-x-2.5 sm:grid-cols-[28px_minmax(0,1fr)] sm:gap-x-3.5';

const Bar = ({
  width,
  height,
  round = 6,
}: {
  width: string | number;
  height: number;
  round?: number;
}) => (
  <span
    className="block shrink-0 animate-shimmer bg-skel"
    style={{ width, height, borderRadius: round }}
  />
);

function LoadingVisit() {
  return (
    <>
      <PageHeader crumbs={[{ label: 'Scans', to: '/scans' }, { label: 'Shopper' }]} />
      <PageMain>
        <div className={column}>
          <section
            aria-busy="true"
            aria-label="Loading visit"
            className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6"
          >
            <div className="flex items-center gap-4">
              <Bar width={52} height={52} round={26} />
              <div className="flex flex-1 flex-col gap-2">
                <Bar width="40%" height={18} />
                <Bar width="25%" height={12} />
              </div>
            </div>
            <Bar width="70%" height={12} />
            <Bar width="100%" height={40} round={8} />
          </section>
          <div className="flex flex-col gap-5 pt-2">
            <div className="flex gap-3.5">
              <Bar width={28} height={28} round={14} />
              <div className="flex flex-1 flex-col gap-2">
                <Bar width="92%" height={14} />
                <Bar width="64%" height={14} />
              </div>
            </div>
            <Bar width="100%" height={120} round={10} />
          </div>
        </div>
      </PageMain>
    </>
  );
}

function ShopperPage() {
  const { scanId, shopperId } = Route.useParams();
  const { data: scan } = useQuery(scanQuery(scanId));
  const { data: shopper } = useQuery(shopperQuery(shopperId));
  const live = isVisitLive(shopper);
  const { data: messages } = useQuery(messagesQuery(shopperId, live));

  if (!scan || !shopper || shopper.scanId !== scanId || !messages) {
    return (
      <>
        <PageHeader crumbs={[{ label: 'Scans', to: '/scans' }, { label: 'Not found' }]} />
        <PageMain>
          <p className="m-0 text-stone">
            We couldn't find this shopper. <Link to="/scans">Back to scans</Link>
          </p>
        </PageMain>
      </>
    );
  }

  const name = shopper.persona?.identity.name ?? 'Shopper';
  const crumbs = [
    { label: 'Scans', to: '/scans' as const },
    {
      label: `${scan.name ?? storeHost(scan.canonicalUrl)} · ${formatScanned(new Date(scan.createdAt), new Date())}`,
      to: '/scans/$scanId' as const,
      scanId,
    },
    { label: 'Shoppers', to: '/scans/$scanId/shoppers' as const, scanId },
    { label: name },
  ];

  if (!isReady(shopper)) {
    return (
      <>
        <PageHeader crumbs={crumbs} />
        <PageMain>
          <div className={column}>
            <EmptyState
              icon={<ClockIcon size={28} />}
              title={
                shopper.status === 'failed'
                  ? "This shopper couldn't be written"
                  : 'This shopper is still being written'
              }
              text="Their visit can start once they're ready. You can follow them on the Shoppers page."
            />
          </div>
        </PageMain>
      </>
    );
  }

  return (
    <>
      <PageHeader crumbs={crumbs} />
      <PageMain>
        <div className={column}>
          {shopper.visitStatus === 'failed' && <FailedBanner shopper={shopper} />}
          <ShopperHeader scan={scan} shopper={shopper} messages={messages} />
          <Visit shopper={shopper} messages={messages} />
        </div>
      </PageMain>
    </>
  );
}

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const badgeTone: Record<OutcomeBadge['tone'], string> = {
  olive: 'bg-olive-bg text-olive',
  terra: 'bg-terra-bg text-terra',
  stone: 'bg-stone-bg text-stone',
};

const badgeIcon: Record<OutcomeBadge['icon'], ReactNode> = {
  check: <CheckIcon size={13} />,
  no: <NoIcon size={13} />,
  clock: <ClockIcon size={13} />,
};

function ShopperHeader({
  scan,
  shopper,
  messages,
}: {
  scan: Scan;
  shopper: ReadyShopper;
  messages: Message[];
}) {
  const [more, setMore] = useState(false);
  const [about, setAbout] = useState(false);
  const { identity, mission, digital_behavior } = shopper.persona;
  const status = visitStatus(shopper);
  const badge = outcomeBadge(shopper.visitOutcome);
  const { about: aboutText, howTheyShop } = descriptionSections(shopper.description);
  const currency = mission.budget.currency || scan.profile?.market.currency || 'INR';
  const days = mission.needed_within_days;

  const facts = [
    identity.age,
    identity.occupation === null ? null : capitalise(occupationPhrase(identity.occupation)),
    placeOf(identity),
    digital_behavior.device_type === 'mobile' ? 'Mobile' : 'Desktop',
  ]
    .filter((part) => part !== null)
    .join(' · ');

  // On a phone, the details fold away behind "More details".
  const details = more ? 'flex' : 'hidden sm:flex';

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-[18px] sm:p-6">
      <div className="flex flex-wrap items-start gap-4">
        <span
          className={`${serif} flex size-11 shrink-0 items-center justify-center rounded-full bg-soft text-base font-semibold text-primary sm:size-[52px] sm:text-[19px]`}
        >
          {initials(identity.name)}
        </span>
        <div className="flex min-w-40 flex-1 flex-col gap-1">
          <h1
            className={`${serif} m-0 text-[26px] font-semibold leading-tight tracking-[-0.015em]`}
          >
            {identity.name}
          </h1>
          <span className="text-[13px] text-stone">Simulated shopper</span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <span role="status" className="inline-flex items-center gap-2 text-sm font-medium">
            <VisitDot tone={status.tone} />
            {status.label}
          </span>
          {badge && (
            <span
              className={`inline-flex h-[26px] items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold ${badgeTone[badge.tone]}`}
            >
              {badgeIcon[badge.icon]}
              {badge.label}
            </span>
          )}
        </div>
      </div>

      <span className={`${details} text-sm text-stone`}>{facts}</span>

      <div className="rounded-lg bg-bg px-3.5 py-3 text-[15px] leading-normal text-pretty">
        <span className="font-semibold">Looking for:</span> {mission.product_interest} · Budget{' '}
        {formatMoney(mission.budget.min, currency)}–{formatMoney(mission.budget.max, currency)} ·
        Needs it within {days === 1 ? '1 day' : `${days} days`}
      </div>

      <div
        className={`${details} flex-wrap items-center justify-between gap-3 border-t border-border pt-3.5`}
      >
        <span className="text-[13px] text-stone">{usageLine(shopper, messages)}</span>
        <button
          type="button"
          aria-expanded={about}
          onClick={() => setAbout(!about)}
          className="cursor-pointer border-0 bg-transparent p-0 font-[inherit] text-sm font-semibold text-primary hover:text-primary-hover hover:underline"
        >
          {about ? 'Hide background' : 'About this shopper'}
        </button>
      </div>

      {about && (
        <div className={`${details} flex-col gap-4 text-[15px] leading-relaxed`}>
          {aboutText && (
            <div className="flex flex-col gap-1.5">
              <h2 className="m-0 text-[13px] font-semibold text-stone">About them</h2>
              <Markdown text={aboutText} />
            </div>
          )}
          {howTheyShop && (
            <div className="flex flex-col gap-1.5">
              <h2 className="m-0 text-[13px] font-semibold text-stone">How they shop</h2>
              <Markdown text={howTheyShop} />
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        aria-expanded={more}
        onClick={() => setMore(!more)}
        className="flex h-8 cursor-pointer items-center self-start border-0 bg-transparent p-0 font-[inherit] text-sm font-medium text-stone sm:hidden"
      >
        {more ? 'Fewer details ↑' : 'More details ↓'}
      </button>
    </section>
  );
}

function VisitDot({ tone }: { tone: ReturnType<typeof visitStatus>['tone'] }) {
  if (tone === 'none') return null;
  if (tone === 'waiting') {
    return (
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full border-[1.5px] border-stone"
      />
    );
  }
  const color = {
    progress: '',
    olive: 'text-olive',
    terra: 'text-terra',
    stone: 'text-stone',
    brick: 'text-brick',
  }[tone];
  return (
    <span className={color}>
      <StatusDot tone={tone} />
    </span>
  );
}

function FailedBanner({ shopper }: { shopper: ReadyShopper }) {
  const name = firstName(shopper.persona.identity.name);
  return (
    <section
      role="alert"
      className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-brick-bg px-5 py-4"
    >
      <div className="flex min-w-60 flex-1 items-start gap-3">
        <WarningIcon size={18} strokeWidth={2} className="mt-0.5 shrink-0 text-brick" />
        <div className="flex flex-col gap-0.5">
          <span className="text-[15px] font-semibold">This visit stopped early</span>
          <span className="text-sm leading-normal text-pretty">
            {shopper.visitErrorMessage ?? `Something went wrong while ${name} was browsing.`} {name}
            's messages so far are below.
          </span>
        </div>
      </div>
    </section>
  );
}

function EmptyState({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2.5 rounded-xl border border-dashed border-border px-6 py-12 text-center">
      <span className="text-stone">{icon}</span>
      <h2 className={`${serif} m-0 text-xl font-semibold`}>{title}</h2>
      <p className="m-0 max-w-[400px] text-[15px] leading-relaxed text-pretty text-stone">{text}</p>
    </div>
  );
}

const nearBottom = () =>
  window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;

function Visit({ shopper, messages }: { shopper: ReadyShopper; messages: Message[] }) {
  const name = firstName(shopper.persona.identity.name);
  const items = streamItems(messages);
  const end = endCard(shopper);
  const running = shopper.visitStatus === 'running';
  const [enlarged, setEnlarged] = useState<StreamItem | null>(null);

  // While the visit runs, new messages scroll into view if the merchant is already at the bottom;
  // otherwise a pill says how many are waiting below.
  const seen = useRef(messages.length);
  const [unseen, setUnseen] = useState(0);
  useEffect(() => {
    const added = messages.length - seen.current;
    seen.current = messages.length;
    if (added <= 0 || !running) return;
    if (nearBottom()) {
      requestAnimationFrame(() =>
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }),
      );
    } else {
      setUnseen((count) => count + added);
    }
  }, [messages.length, running]);
  useEffect(() => {
    const onScroll = () => {
      if (nearBottom()) setUnseen(0);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Only messages that arrive while the merchant watches ease in; those already there when the page
  // opened are simply shown.
  const shownAtStart = useRef(new Set(messages.map((message) => message.id)));

  if (messages.length === 0) {
    if (shopper.visitStatus === 'queued') {
      return (
        <EmptyState
          icon={<ClockIcon size={28} strokeWidth={1.5} />}
          title={`${name} hasn't started yet`}
          text={`The visit will appear here as ${name} browses, one message at a time.`}
        />
      );
    }
    if (shopper.visitStatus === null) {
      return (
        <EmptyState
          icon={<ClockIcon size={28} strokeWidth={1.5} />}
          title={`${name} hasn't visited your store yet`}
          text={`Once ${name} visits, every step appears here: what ${name} looks at, thinks and runs into.`}
        />
      );
    }
  }

  return (
    <div role="log" aria-label="Visit" className="flex flex-col pb-6">
      {items.map((item) => (
        <div
          key={item.id}
          title={formatTime(item.time)}
          className={`${item.kind === 'issue' ? 'sm:ml-[42px]' : ''} ${
            shownAtStart.current.has(item.id) ? '' : 'animate-[nc-in_260ms_ease-out]'
          }`}
          style={{ paddingTop: item.spaceAbove }}
        >
          <Item
            item={item}
            name={shopper.persona.identity.name}
            onEnlarge={() => setEnlarged(item)}
          />
        </div>
      ))}

      {end && (
        <div style={{ paddingTop: items.length ? 36 : 0 }}>
          <article
            aria-label="Visit ended without a decision"
            className="flex items-start gap-3.5 rounded-xl border border-dashed border-stone p-6"
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-stone-bg text-stone">
              <ClockIcon size={18} strokeWidth={2} />
            </span>
            <div className="flex flex-col gap-1.5">
              <h2 className={`${serif} m-0 text-[22px] font-semibold leading-tight`}>
                {end.title}
              </h2>
              <p className="m-0 text-[15px] leading-relaxed text-pretty text-stone">{end.text}</p>
            </div>
          </article>
        </div>
      )}

      {running && (
        <div aria-live="polite" className="pt-5">
          <div className={rowGrid}>
            <span className="flex justify-center">
              <SmallAvatar name={shopper.persona.identity.name} />
            </span>
            <span className="flex items-center gap-2.5 text-sm leading-[22px] text-stone">
              <TypingDots />
              {name} is reading the page
            </span>
          </div>
        </div>
      )}

      {unseen > 0 && (
        <button
          type="button"
          onClick={() => {
            setUnseen(0);
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
          }}
          className="fixed bottom-6 left-1/2 z-30 h-9 -translate-x-1/2 cursor-pointer rounded-full border border-border bg-card px-4 font-[inherit] text-sm font-semibold text-ink shadow-[0_4px_14px_rgba(28,27,24,.12)]"
        >
          {unseen === 1 ? '1 new message' : `${unseen} new messages`} ↓
        </button>
      )}

      {enlarged && <Lightbox item={enlarged} onClose={() => setEnlarged(null)} />}
    </div>
  );
}

function SmallAvatar({ name }: { name: string }) {
  return (
    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-soft text-[10px] font-semibold text-primary sm:size-7 sm:text-[11px]">
      {initials(name)}
    </span>
  );
}

function TypingDots() {
  return (
    <span aria-hidden="true" className="inline-flex gap-[3px]">
      {[0, 1, 2].map((dot) => (
        <span
          key={dot}
          className="size-[5px] rounded-full bg-stone"
          style={{ animation: `nc-typing 1.2s ${dot * 0.15}s ease-in-out infinite` }}
        />
      ))}
    </span>
  );
}

const actionIcons: Record<ActionIcon, ReactNode> = {
  search: <SearchIcon size={11} strokeWidth={2.5} />,
  open: <OpenIcon size={11} />,
  scroll: <ScrollIcon size={11} />,
  back: <BackIcon size={11} />,
};

// A link to the store's own page, opened in a new tab.
function PageLink({
  url,
  path,
  className = '',
}: {
  url: string | null;
  path: string | null;
  className?: string;
}) {
  if (!path) return null;
  const style = `text-stone underline decoration-border underline-offset-[3px] [overflow-wrap:anywhere] hover:text-ink ${className}`;
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className={style}>
      {path}
    </a>
  ) : (
    <span className={style}>{path}</span>
  );
}

function Item({
  item,
  name,
  onEnlarge,
}: {
  item: StreamItem;
  name: string;
  onEnlarge: () => void;
}) {
  switch (item.kind) {
    case 'thought':
      return (
        <div className={rowGrid}>
          <span className="flex justify-center">
            {item.showName && <SmallAvatar name={name} />}
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            {item.showName && (
              <span className="text-[13px] font-semibold leading-[22px] text-stone">
                {firstName(name)}
              </span>
            )}
            <p className={`${serif} m-0 text-[17px] leading-relaxed text-pretty`}>{item.text}</p>
          </div>
        </div>
      );

    case 'action':
      return (
        <div className={rowGrid}>
          <span className="relative flex items-center justify-center self-stretch">
            {item.railUp && <span className="absolute top-0 left-1/2 h-1/2 w-px bg-border" />}
            {item.railDown && (
              <span className="absolute top-1/2 bottom-0 left-1/2 w-px bg-border" />
            )}
            <span className="relative flex size-5 items-center justify-center rounded-full border border-border bg-bg text-stone">
              {actionIcons[item.icon]}
            </span>
          </span>
          <span className="min-w-0 py-[5px] text-[13px] leading-snug text-stone [overflow-wrap:anywhere]">
            {item.text}
            {item.path && ' · '}
            <PageLink url={item.url} path={item.path} />
          </span>
        </div>
      );

    case 'issue': {
      const navigation = item.category === 'navigation';
      return (
        <article
          aria-label={navigation ? 'Navigation issue' : 'Content issue'}
          className={`rounded-[10px] border border-l-[3px] border-border bg-card p-4 sm:px-[18px] ${
            navigation ? 'border-l-ochre-dot' : 'border-l-terra-dot'
          }`}
        >
          <div
            className={`grid gap-3.5 sm:gap-[18px] ${item.screenshot ? 'sm:grid-cols-[minmax(0,1fr)_168px]' : ''}`}
          >
            <div className="flex min-w-0 flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`inline-flex items-center gap-1.5 font-semibold ${navigation ? 'text-ochre' : 'text-terra'}`}
                >
                  {navigation ? <CompassIcon size={13} /> : <DocumentIcon size={13} />}
                  {navigation ? 'Navigation' : 'Content'}
                </span>
                <span className="inline-flex h-5 items-center rounded-md border border-border px-[7px] font-medium text-stone">
                  {item.fixable ? 'Fixable' : 'Mismatch'}
                </span>
                {item.product && <span className="text-stone">{item.product}</span>}
              </div>
              <p className="m-0 text-[15px] leading-normal text-pretty">{item.text}</p>
              <PageLink url={item.url} path={item.path} className="self-start text-[13px]" />
              {item.mayBeOurs && (
                <span className="flex items-center gap-1.5 text-xs text-stone">
                  <LockIcon size={12} />
                  May be caused by our safety rules
                </span>
              )}
            </div>
            {item.screenshot && <Thumbnail shot={item.screenshot} onEnlarge={onEnlarge} />}
          </div>
        </article>
      );
    }

    case 'note':
      return (
        <div className="flex items-center gap-3">
          <span className="h-px flex-1 bg-border" />
          <span className="flex max-w-[80%] items-center gap-1.5 text-center text-[13px] leading-snug text-pretty text-stone">
            {item.icon === 'lock' && (
              <LockIcon
                size={13}
                className="shrink-0 text-brick"
                aria-label="Blocked by our safety rules"
              />
            )}
            {item.icon === 'warning' && (
              <WarningIcon size={13} className="shrink-0 text-brick" aria-label="Error" />
            )}
            {item.text}
          </span>
          <span className="h-px flex-1 bg-border" />
        </div>
      );

    case 'decision': {
      const buy = item.outcome === 'would_buy';
      return (
        <article
          aria-label="Decision"
          className={`rounded-xl border bg-card p-5 sm:p-7 ${
            buy
              ? 'border-olive shadow-[0_0_0_3px_var(--olive-bg)]'
              : 'border-terra shadow-[0_0_0_3px_var(--terra-bg)]'
          }`}
        >
          <div
            className={`grid gap-[18px] sm:gap-6 ${item.screenshot ? 'sm:grid-cols-[minmax(0,1fr)_220px]' : ''}`}
          >
            <div className="flex min-w-0 flex-col gap-3.5">
              <div className="flex items-center gap-3">
                <span
                  className={`flex size-9 shrink-0 items-center justify-center rounded-full ${
                    buy ? 'bg-olive-bg text-olive' : 'bg-terra-bg text-terra'
                  }`}
                >
                  {buy ? (
                    <CheckIcon size={18} strokeWidth={2.25} />
                  ) : (
                    <NoIcon size={18} strokeWidth={2} />
                  )}
                </span>
                <div className="flex flex-col">
                  <span className="text-xs font-semibold text-stone">Decision</span>
                  <h2
                    className={`${serif} m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.015em] ${
                      buy ? 'text-olive' : 'text-terra'
                    }`}
                  >
                    {buy ? 'Would buy' : 'Not buying'}
                  </h2>
                </div>
              </div>
              {item.product && (
                <span className="text-sm text-stone">
                  Considered <span className="font-semibold text-ink">{item.product}</span>
                </span>
              )}
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {item.reasons.map((reason) => (
                  <li
                    key={reason}
                    className={`${serif} flex items-baseline gap-2.5 text-[17px] leading-snug`}
                  >
                    <span className="size-1.5 shrink-0 -translate-y-[3px] rounded-[1px] bg-ink" />
                    {reason}
                  </li>
                ))}
              </ul>
            </div>
            {item.screenshot && <Thumbnail shot={item.screenshot} onEnlarge={onEnlarge} />}
          </div>
        </article>
      );
    }

    default:
      return null;
  }
}

type Shot = Message['screenshots'][number];

function Thumbnail({ shot, onEnlarge }: { shot: Shot; onEnlarge: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <button
      type="button"
      onClick={onEnlarge}
      aria-label="Enlarge screenshot"
      className="relative flex aspect-[16/10] w-full cursor-zoom-in items-center justify-center self-start overflow-hidden rounded-lg border border-border bg-sand p-0 hover:border-stone"
    >
      {broken ? (
        <span className="text-[11px] text-stone">Screenshot unavailable</span>
      ) : (
        <img
          src={screenshotUrl(shot.id)}
          alt={shot.caption ?? 'Screenshot of the page'}
          onError={() => setBroken(true)}
          className="size-full object-cover object-top"
        />
      )}
      <span className="absolute right-1.5 bottom-1.5 flex size-5 items-center justify-center rounded-[5px] bg-card text-stone">
        <ExpandIcon size={11} />
      </span>
    </button>
  );
}

function Lightbox({ item, onClose }: { item: StreamItem; onClose: () => void }) {
  const shot = 'screenshot' in item ? item.screenshot : null;
  const path = 'path' in item ? item.path : null;
  let text = 'text' in item ? item.text : '';
  if (item.kind === 'decision') {
    const outcome = item.outcome === 'would_buy' ? 'Would buy' : 'Not buying';
    text = item.product ? `${outcome} · ${item.product}` : outcome;
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!shot) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Screenshot"
      onClick={onClose}
      onKeyDown={(event) => event.key === 'Escape' && onClose()}
      className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(28,27,24,.6)] p-6"
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: stops a click inside from closing it */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes it, handled above */}
      <div
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-full w-full max-w-[900px] flex-col overflow-hidden rounded-xl border border-border bg-card"
      >
        <div className="min-h-0 flex-1 overflow-auto bg-sand">
          <img
            src={screenshotUrl(shot.id)}
            alt={shot.caption ?? 'Screenshot of the page'}
            className="block w-full"
          />
        </div>
        <div className="flex items-start justify-between gap-4 px-5 py-4">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-[15px] leading-normal text-pretty">{text}</span>
            {path && (
              <span className="text-[13px] text-stone [overflow-wrap:anywhere]">{path}</span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 shrink-0 cursor-pointer rounded-lg border border-border bg-card px-3.5 font-[inherit] text-sm font-semibold text-ink"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
