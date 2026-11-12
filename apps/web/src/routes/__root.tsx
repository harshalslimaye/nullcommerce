import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, Link, Outlet } from '@tanstack/react-router';
import { AppShell, PageHeader, PageMain } from '../components/app-shell';

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
  notFoundComponent: () => (
    <>
      <PageHeader title="Page not found" />
      <PageMain>
        <p className="m-0 text-stone">
          There's nothing here. <Link to="/scans">Go to your scans</Link>
        </p>
      </PageMain>
    </>
  ),
});
