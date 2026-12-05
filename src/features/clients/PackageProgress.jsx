import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import RecordRow from '../../components/RecordRow.jsx'
import { pastClientPackages, progressForPackage } from '../../app/clientPackages.js'
import { businessClock } from '../../app/clock.js'
import { clientProgressExercises, progressSessionSummary } from '../../app/progress.js'
import { useMemo } from 'react'
import { formatDate } from '../../utils/date.js'
import Panel from '../../components/Panel.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePagination from '../../hooks/usePagination.js'
import StrengthProgress from './StrengthProgress.jsx'

export default function PackageProgress({ loading = false, client, sessions = [], user, progressData, completedByPackage, packageId, onOpenPackage, ...props }) {
  const reportClient = useMemo(() => ({ ...client, strengthProgress: progressData ?? clientProgressExercises(client, sessions) }), [client, sessions, progressData])
  const today = businessClock(new Date(), props.timeZone).date
  const startedAdditional = (client.additionalPackages ?? []).filter(item => item.status !== 'inactive' && item.startDate <= today)
  const packages = [ ...(!client.package || client.package.status === 'inactive' ? [] : [client.package]), ...startedAdditional, ...pastClientPackages(client) ]
    .sort((a, b) => b.startDate.localeCompare(a.startDate) || a.id.localeCompare(b.id))
  const pages = usePagination(packages, client.id, `client.${client.id}.progressPackagesPage`)
  const kind = purchased => purchased.status !== 'inactive' &&
    (purchased.id === client.package?.id || startedAdditional.includes(purchased) && purchased.endDate >= today) ? 'Current' : 'Past'
  if (packageId) {
    const purchased = packages.find(item => item.id === packageId)
    if (!purchased && !loading) return <Panel><p className="empty">This package is unavailable.</p></Panel>
    const scopedClient = { ...reportClient, reportPackageId: packageId, strengthProgress: progressForPackage(reportClient, packageId) }
    return <div className="stack-gap">
      <div className="section-head package-progress-title">
        <h2>{purchased ? <>{kind(purchased)} · {purchased.name ?? `${purchased.total} Sessions`}</> : <LoadingIndicator label="Loading package name…" />}</h2>
        <p aria-label="Package progress dates">{purchased ? <><time dateTime={purchased.startDate}>{formatDate(purchased.startDate)}</time> – <time dateTime={purchased.endDate}>{formatDate(purchased.endDate)}</time>{purchased.status === 'inactive' ? ' · Inactive' : ''}</> : <LoadingIndicator label="Loading package dates…" />}</p>
      </div>
      <StrengthProgress loading={loading} key={packageId} client={scopedClient} user={user} {...props} />
    </div>
  }
  return <Panel>
    <div className="section-head"><h2>Progress Packages</h2></div>
    <div className="compact-list package-progress-list" aria-label="Progress packages">
      <div className="compact-list-head package-progress-grid" aria-hidden="true"><span>Package</span><span>Dates</span><span>Completed</span><span /></div>
      {pages.items.map(purchased => <RecordRow as="article" className="compact-list-row package-progress-grid" key={purchased.id} data-package-id={purchased.id} onOpen={() => onOpenPackage(purchased.id)}>
        <div><strong>{purchased.name ?? `${purchased.total} Sessions`}</strong><span>{kind(purchased)}{purchased.status === 'inactive' ? ' · Inactive' : ''}</span></div>
        <span>{formatDate(purchased.startDate)} – {formatDate(purchased.endDate)}</span>
        <span>{loading ? <LoadingIndicator label="Loading completed sessions…" /> : `${completedByPackage ? (completedByPackage[purchased.id] ?? 0) : progressSessionSummary(client, sessions, purchased.id).completed} / ${purchased.total}`}</span>
        <button type="button" className="secondary-button small compact-view action-icon" onClick={() => onOpenPackage(purchased.id)} aria-label="View"><span aria-hidden="true">→</span></button>
      </RecordRow>)}
      {loading && !packages.length && <article className="compact-list-row package-progress-grid"><div><strong><LoadingIndicator label="Loading package name…" /></strong><span><LoadingIndicator label="Loading package kind…" /></span></div><span><LoadingIndicator label="Loading package dates…" /></span><span><LoadingIndicator label="Loading completed sessions…" /></span><button className="secondary-button small compact-view action-icon" disabled aria-label="View">→</button></article>}
      {!loading && !packages.length && <p className="empty">No packages yet.</p>}
    </div>
    <PaginationControls {...pages} onPage={pages.setPage} />
  </Panel>
}
