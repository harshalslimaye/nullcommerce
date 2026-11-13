import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useRouterState } from '@tanstack/react-router';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { scansQuery } from '../lib/queries';
import { isRunning, scanStates, toRows } from '../lib/scans';
import { type ThemeChoice, useTheme } from '../lib/theme';
import { ListIcon, MenuIcon, OverviewIcon, ReportIcon, ShoppersIcon, SidebarIcon } from './icons';
import { StatusDot } from './status-badge';

const MenuContext = createContext<() => void>(() => undefined);

const themeChoices: { value: ThemeChoice; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const [theme, setTheme] = useTheme();
  const { data: scans = [] } = useQuery(scansQuery);
  const rows = toRows(scans, new Date());
  const running = rows.filter((row) => isRunning(row.state));
  const { scanId } = useParams({ strict: false });
  const current = rows.find((row) => row.id === scanId);

  return (
    <aside
      className={`flex h-full flex-col border-r border-border bg-side transition-[width] duration-150 ease-out ${
        collapsed ? 'w-16' : 'w-60'
      }`}
    >
      <div className="flex h-14 items-center justify-between gap-2 pr-3 pl-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-6 shrink-0 items-center justify-center rounded-[7px] bg-primary">
            <div className="size-2.5 rounded-full border-2 border-on-primary" />
          </div>
          {!collapsed && (
            <span className="whitespace-nowrap font-serif text-lg font-semibold tracking-[-0.01em]">
              Null Commerce
            </span>
          )}
        </div>
        {!collapsed && (
          <button
            type="button"
            title="Collapse sidebar"
            onClick={onToggle}
            className="hidden size-7 cursor-pointer items-center justify-center rounded-lg text-stone hover:bg-hover lg:flex"
          >
            <SidebarIcon size={16} />
          </button>
        )}
      </div>

      {collapsed && (
        <button
          type="button"
          title="Expand sidebar"
          onClick={onToggle}
          className="mx-3 mb-1 flex h-9 cursor-pointer items-center justify-center rounded-lg text-stone hover:bg-hover"
        >
          <SidebarIcon size={16} />
        </button>
      )}

      <nav className="flex flex-col gap-0.5 px-3 py-1">
        <Link
          to="/scans"
          // Only on the list itself: inside a scan, the scan's own section is highlighted.
          activeOptions={{ exact: true }}
          title={collapsed ? 'Scans' : undefined}
          className="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium text-ink no-underline hover:bg-hover hover:text-ink"
          activeProps={{ className: 'bg-active !text-primary font-semibold hover:bg-active' }}
        >
          <ListIcon className="shrink-0" />
          {!collapsed && <span>Scans</span>}
        </Link>
      </nav>

      {!collapsed && current && (
        <div className="mx-3 mt-5 flex flex-col gap-0.5 border-t border-border pt-4">
          <div className="flex flex-col gap-1 px-2.5 pb-2.5">
            <span className="truncate text-sm font-semibold">{current.name}</span>
            <span className="flex items-center gap-1.5 text-[13px] text-stone">
              <StatusDot tone={scanStates[current.state].tone} />
              {current.scanned} · {scanStates[current.state].label}
            </span>
          </div>
          <Link
            to="/scans/$scanId"
            params={{ scanId: current.id }}
            activeOptions={{ exact: true }}
            className="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium text-ink no-underline hover:bg-hover hover:text-ink"
            activeProps={{ className: 'bg-active !text-primary font-semibold hover:bg-active' }}
          >
            <OverviewIcon className="shrink-0" />
            <span>Overview</span>
          </Link>
          {current.shoppers ? (
            <Link
              to="/scans/$scanId/shoppers"
              params={{ scanId: current.id }}
              className="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium text-ink no-underline hover:bg-hover hover:text-ink"
              activeProps={{ className: 'bg-active !text-primary font-semibold hover:bg-active' }}
            >
              <ShoppersIcon className="shrink-0" />
              <span className="flex-1">Shoppers</span>
              <span className="text-xs text-stone">{current.shoppers}</span>
            </Link>
          ) : (
            <div
              aria-disabled="true"
              className="flex items-start gap-2.5 rounded-lg px-2.5 py-[9px] text-sm font-medium text-stone"
            >
              <ShoppersIcon className="shrink-0" />
              <span className="flex flex-col gap-0.5">
                <span>Shoppers</span>
                <span className="text-xs font-normal">once they're created</span>
              </span>
            </div>
          )}
          <div
            aria-disabled="true"
            className="flex items-start gap-2.5 rounded-lg px-2.5 py-[9px] text-sm font-medium text-stone"
          >
            <ReportIcon className="shrink-0" />
            <span className="flex flex-col gap-0.5">
              <span>Report</span>
              <span className="text-xs font-normal">after shoppers visit</span>
            </span>
          </div>
        </div>
      )}

      {!collapsed && running.length > 0 && (
        <div className="mx-3 mt-5 border-t border-border pt-4">
          <div className="px-2.5 pb-2 text-xs font-medium text-stone">Running now</div>
          {running.map((row) => (
            <Link
              key={row.id}
              to="/scans/$scanId"
              params={{ scanId: row.id }}
              className="flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-ink no-underline hover:bg-hover hover:text-ink"
            >
              <span className="flex pt-1.5">
                <StatusDot tone="progress" />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-sm font-medium">{row.name}</span>
                <span className="text-[13px] text-stone">
                  {[scanStates[row.state].label, row.detail].filter(Boolean).join(' · ')}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}

      <div className="flex-1" />

      {!collapsed && (
        <div className="p-3">
          <fieldset className="m-0 grid min-w-0 grid-cols-3 gap-0.5 rounded-lg border border-border bg-card p-[3px]">
            <legend className="sr-only">Theme</legend>
            {themeChoices.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={theme === value}
                onClick={() => setTheme(value)}
                className={`h-[26px] cursor-pointer rounded-md text-xs font-medium ${
                  theme === value ? 'bg-active text-primary' : 'text-stone hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </fieldset>
        </div>
      )}
    </aside>
  );
}

// The sidebar and page area. Below 1024px the sidebar becomes a drawer opened from the header.
export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  // Close the drawer after navigating.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on route change only
  useEffect(() => setMenuOpen(false), [pathname]);

  return (
    <MenuContext.Provider value={() => setMenuOpen(true)}>
      <div className="flex min-h-screen">
        <div className="sticky top-0 hidden h-screen shrink-0 lg:block">
          <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
        </div>
        {menuOpen && (
          <div className="fixed inset-0 z-20 lg:hidden">
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setMenuOpen(false)}
              className="absolute inset-0 cursor-default bg-ink/30"
            />
            <div className="absolute inset-y-0 left-0">
              <Sidebar collapsed={false} onToggle={() => setMenuOpen(false)} />
            </div>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </MenuContext.Provider>
  );
}

export type Crumb =
  | { label: string }
  | { label: string; to: '/scans' }
  | { label: string; to: '/scans/$scanId' | '/scans/$scanId/shoppers'; scanId: string };

const crumbClass = 'font-medium text-stone no-underline hover:text-primary-hover';

// A page title, or breadcrumbs for a page inside a scan.
export function PageHeader({
  title,
  crumbs,
  actions,
}: {
  title?: string;
  crumbs?: Crumb[];
  actions?: ReactNode;
}) {
  const openMenu = useContext(MenuContext);
  return (
    <header className="flex h-14 shrink-0 items-center border-b border-border">
      <div className="mx-auto flex w-full max-w-[1200px] items-center gap-3 px-4 sm:px-8">
        <button
          type="button"
          aria-label="Open menu"
          onClick={openMenu}
          className="-ml-1.5 flex size-8 cursor-pointer items-center justify-center rounded-lg text-stone hover:bg-hover lg:hidden"
        >
          <MenuIcon />
        </button>
        {crumbs ? (
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 flex-1 items-center gap-2 whitespace-nowrap text-sm"
          >
            {crumbs.map((crumb, index) => (
              <span
                key={crumb.label}
                // A phone shows only the last two crumbs, so the current page's name has room.
                className={`min-w-0 items-center gap-2 ${
                  index < crumbs.length - 2 ? 'hidden sm:flex' : 'flex'
                }`}
              >
                {index > 0 && (
                  <span
                    className={`text-stone ${index === crumbs.length - 2 ? 'hidden sm:inline' : ''}`}
                  >
                    /
                  </span>
                )}
                {'scanId' in crumb && (
                  <Link
                    to={crumb.to}
                    params={{ scanId: crumb.scanId }}
                    className={`${crumbClass} truncate`}
                  >
                    {crumb.label}
                  </Link>
                )}
                {'to' in crumb && !('scanId' in crumb) && (
                  <Link to={crumb.to} className={crumbClass}>
                    {crumb.label}
                  </Link>
                )}
                {!('to' in crumb) && (
                  <span aria-current="page" className="truncate font-semibold">
                    {crumb.label}
                  </span>
                )}
              </span>
            ))}
          </nav>
        ) : (
          <h1 className="m-0 flex-1 font-serif text-[28px] font-semibold leading-none tracking-[-0.015em]">
            {title}
          </h1>
        )}
        {actions}
      </div>
    </header>
  );
}

export const PageMain = ({ children }: { children: ReactNode }) => (
  <main className="mx-auto flex w-full max-w-[1200px] flex-col gap-8 p-4 sm:gap-10 sm:p-8">
    {children}
  </main>
);
