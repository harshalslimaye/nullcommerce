import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { PageHeader, PageMain } from '../../components/app-shell';
import { StatusBadge } from '../../components/status-badge';
import { scansQuery } from '../../lib/queries';
import { scanStates, toRows } from '../../lib/scans';

// Placeholder until the Overview screen is built: shows which scan was opened.
export const Route = createFileRoute('/scans/$scanId')({
  loader: ({ context }) => context.queryClient.ensureQueryData(scansQuery),
  component: ScanPage,
});

function ScanPage() {
  const { scanId } = Route.useParams();
  const { data: scans = [] } = useQuery(scansQuery);
  const row = toRows(scans, new Date()).find((candidate) => candidate.id === scanId);

  if (!row) {
    return (
      <>
        <PageHeader title="Scan not found" />
        <PageMain>
          <p className="m-0 text-stone">
            We couldn't find this scan. <Link to="/scans">Back to scans</Link>
          </p>
        </PageMain>
      </>
    );
  }

  const state = scanStates[row.state];
  return (
    <>
      <PageHeader title={row.name} />
      <PageMain>
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-6">
          <div className="flex items-center justify-between gap-3">
            <span className="text-stone">{row.host}</span>
            <StatusBadge tone={state.tone} label={state.label} />
          </div>
          <p className="m-0 text-stone">The store overview is coming next.</p>
          <Link to="/scans">← Back to scans</Link>
        </div>
      </PageMain>
    </>
  );
}
