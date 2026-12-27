import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import { useMemo } from 'react'
import usePageState from '../../hooks/usePageState.js'
import RecordPanel from '../../components/RecordPanel.jsx'
import { clientPackages, groupPurchases, packageDisplayStatus, progressForPackage } from '../../app/clientPackages.js'
import { businessClock } from '../../app/clock.js'
import { clientProgressExercises, progressSessionSummary } from '../../app/progress.js'
import { formatDate } from '../../utils/date.js'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import StrengthProgress from './StrengthProgress.jsx'

export default function PackageProgress({ loading = false, client, sessions = [], today: businessDate, packageCreditTransactions = [], user, progressData, completedByPackage, packageId, onOpenPackage, ...props }) {
  const reportClient = useMemo(() => ({ ...client, strengthProgress: progressData ?? clientProgressExercises(client, sessions) }), [client, sessions, progressData])
  const today = businessDate ?? businessClock(new Date(), props.timeZone).date
  const packages = clientPackages(client)
    .filter(item => item.startDate <= today)
    .sort((a, b) => b.startDate.localeCompare(a.startDate) || a.id.localeCompare(b.id))
  const { current, past } = groupPurchases(packages, today, packageCreditTransactions)
  const pages = usePagination(past, client.id, `client.${client.id}.progressPackagesPage`, null, null, loading, packageId)
  const [selection, setSelection] = usePageState(`client.${client.id}.expandedProgress`, undefined)
  const open = packageId || (selection === undefined ? current[0]?.id : selection)
  function toggle(id) {
    const next = open === id ? null : id
    if (onOpenPackage && (next || packageId)) onOpenPackage(next)
    if (!onOpenPackage || !next) setSelection(next)
  }
  const unavailable = !loading && packageId && !packages.some(item => item.id === packageId)
  const purchase = item => {
    const expanded = open === item.id
    const status = packageDisplayStatus(item, today)
    const count = completedByPackage ? completedByPackage[item.id] ?? 0 : progressSessionSummary(client, sessions, item.id).completed
    // Match the report inputs and the two versions checked by report_sharing.review.
    // A separate notes read can complete after this file is already authorized.
    const scopedClient = {
      id: client.id, name: client.name, version: client.version,
      reportPackageId: item.id, reportPackageVersion: item.version,
      strengthProgress: progressForPackage(reportClient, item.id),
    }
    return <article key={item.id} className="package-purchase" data-package-id={item.id}>
      <button type="button" className="package-purchase-toggle" aria-expanded={expanded} onClick={() => toggle(item.id)}>
        <span className="package-purchase-title"><strong>{item.name ?? `${item.total} Sessions`}</strong><StatusBadge tone={status === 'Active' ? 'green' : status === 'Upcoming' ? 'blue' : 'neutral'}>{status}</StatusBadge></span>
        <span className="package-purchase-dates">{formatDate(item.startDate)} – {formatDate(item.endDate)}</span>
        <span className="package-purchase-chevron" aria-hidden="true">{expanded ? '⌃' : '⌄'}</span>
      </button>
      {expanded && <div className="package-purchase-body progress-body">
        <StrengthProgress key={item.id} loading={loading} client={scopedClient} completed={count} total={item.total} user={user} {...props} reportsAvailable={props.reportsAvailable !== false && (user?.role !== 'trainer' || item.trainerId === user.trainerId)}/>
      </div>}
    </article>
  }
  return <div className="stack-gap">
    {unavailable && <p role="status">This package is unavailable.</p>}
    <RecordPanel title="Progress" as="h2" icon="progress" count={current.length} unit="package" pending={loading}>
      {loading && !packages.length && <article className="package-purchase" aria-busy="true">
        <div className="package-purchase-title"><LoadingIndicator label="Loading package name…" /></div>
        <StrengthProgress loading client={reportClient} reportsAvailable={false} />
      </article>}
      {current.map(purchase)}
      {!loading && !current.length && <p className="empty">No current progress.</p>}
    </RecordPanel>
    <RecordPanel title="Past Progress" as="h2" icon="progress" count={pages.total} unit="package" pending={loading}>
      {pages.items.map(purchase)}
      {!loading && !past.length && <p className="empty">No past progress.</p>}
      <PaginationControls {...pages} onPage={pages.setPage} />
    </RecordPanel>
  </div>
}
