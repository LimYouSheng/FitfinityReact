import RecordPanel from '../../components/RecordPanel.jsx'
import RecordRow from '../../components/RecordRow.jsx'
import RecordLink from '../../components/RecordLink.jsx'
import SelectField from '../../components/SelectField.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import usePagination from '../../hooks/usePagination.js'
import usePageState from '../../hooks/usePageState.js'
import { matchesCycle } from '../../app/remuneration.js'
import { formatDate } from '../../utils/date.js'

export const cycleLabel = cycle => formatDate(cycle.start) + ' – ' + formatDate(cycle.end)
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export default function PayCycleList({ user, views, onNavigate, loading, remote }) {
  const local = usePageState('remuneration.filters', {})
  const [filters, setFilters] = remote?.historyFilters ?? local
  const { year, month, status } = filters
  const active = [year, months[Number(month) - 1], status && (status === 'current' ? 'Current' : 'Closed')].filter(Boolean)
  const years = new Set(remote?.years ?? views.map(view => view.key.slice(0, 4)))
  if (year) years.add(year)
  const change = field => event => {
    const value = event.target.value
    remote?.setPage(1)
    setFilters(previous => ({ ...previous, [field]: value }))
  }
  const matches = remote ? views : views.filter(view => matchesCycle(view, filters))
  const pagination = usePagination(matches, JSON.stringify([user.id, year, month, status]), 'remuneration.cyclePage', remote)
  return <RecordPanel icon="pay" title="Remuneration" count={pagination.total} unit="cycle" pending={loading} filters={active}>
    <div className="list-controls pay-cycle-controls">
      <SelectField aria-label="Year" value={year || ''} onChange={change('year')}>
        <option value="">All years</option>
        {[...years].map(value => <option key={value} value={value}>{value}</option>)}
      </SelectField>
      <SelectField aria-label="Month" value={month || ''} onChange={change('month')}>
        <option value="">All months</option>
        {months.map((name, index) => <option key={name} value={String(index + 1).padStart(2, '0')}>{name}</option>)}
      </SelectField>
      <SelectField aria-label="Cycle status" value={status || ''} onChange={change('status')}>
        <option value="">All statuses</option>
        <option value="current">Current</option>
        <option value="closed">Closed</option>
      </SelectField>
    </div>
    <div className="remuneration-toolbar"><span className="pay-period-label">Monthly pay cycles</span></div>
    <div className="compact-list" aria-label="Pay cycles">
      <div className="compact-list-head remuneration-cycle-grid" aria-hidden="true"><span>Pay cycle</span><span>Status</span><span>View</span></div>
      {pagination.items.map(view => <RecordRow as="article" className="compact-list-row remuneration-cycle-grid" key={view.key} data-cycle-key={view.key} onOpen={() => onNavigate('remuneration/' + view.key)}>
        <strong>{cycleLabel(view.cycle)}</strong>
        {view.isCurrent ? <StatusBadge tone="blue">Current</StatusBadge> : <StatusBadge tone="neutral">Closed</StatusBadge>}
        <RecordLink className="compact-view" aria-label={'View pay cycle ' + view.key} onClick={() => onNavigate('remuneration/' + view.key)} />
      </RecordRow>)}
      {loading && !views.length && <article className="compact-list-row remuneration-cycle-grid">
        <LoadingIndicator label="Loading pay cycle…" /><LoadingIndicator label="Loading status…" />
        <RecordLink className="compact-view" disabled aria-label="View pay cycle" />
      </article>}
      {!loading && !matches.length && <p className="empty">{active.length ? 'No matching pay cycles.' : 'No pay cycles available.'}</p>}
    </div>
    <PaginationControls {...pagination} onPage={pagination.setPage} />
  </RecordPanel>
}
