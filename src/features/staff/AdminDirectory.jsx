import { useCreatedList } from '../../hooks/useCreationReturn.js'
import RecordLink from '../../components/RecordLink.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import useResourcePage from '../../hooks/useResourcePage.js'
import { adminPageQuery, adminPageKey } from '../../services/apiPortalAdmins.js'
import RecordRow from '../../components/RecordRow.jsx'
import { useState } from 'react'
import RecordPanel from '../../components/RecordPanel.jsx'
import SelectField from '../../components/SelectField.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import usePageState from '../../hooks/usePageState.js'
import usePagination from '../../hooks/usePagination.js'
import { GENDERS } from '../../app/contact.js'

/** Owner-only directory: preserve navigation filters without storing editable staff data. */
export default function AdminDirectory({ loading = false, records: initialRecords, readPage, revision, onNavigate, onCreate }) {
  const [query, setQuery] = usePageState('AdminDirectory.query', '')
  const [status, setStatus] = usePageState('AdminDirectory.status', 'all')
  const [gender, setGender] = usePageState('AdminDirectory.gender', '')
  const [searchOpen, setSearchOpen] = useState(false)
  const resetKey = `${query}|${status}|${gender}`
  const arrival = useCreatedList('admins')
  const remote = useResourcePage({ created: arrival, query, status, gender }, resetKey, readPage, revision, adminPageQuery, adminPageKey)
  const records = remote ? remote.items : initialRecords
  const pending = remote ? remote.pending : loading
  const matches = record => `${record.details.name} ${record.details.email}`.toLowerCase().includes(query.trim().toLowerCase())
  const suggestions = query.trim() ? records.filter(matches).slice(0, 6) : []
  const visible = records.filter(record => matches(record) && (status === 'all' || record.status === status) && (!gender || record.details.gender === gender))
  const pagination = usePagination(visible, resetKey, 'AdminDirectory.page', remote, arrival, pending)
  return <>
    <RecordPanel icon="admin" title="Admin" count={pagination.total} unit="admin" pending={pending}
        action={<button data-action-size="creation" type="button" className="onboarding-button primary" onClick={onCreate} aria-label="Create Admin"><span className="new-object">Admin<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 10H17M10 3V17"/></svg></span></button>}>
      {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
      <div className="list-controls admin-controls">
        <div className="search-suggest-wrap" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false) }}>
          <input autoComplete="off" aria-label="Search admin" aria-autocomplete="list" placeholder="Search admins" title="Search admin or email" value={query}
            onFocus={() => setSearchOpen(true)} onChange={event => { setQuery(event.target.value); setSearchOpen(true) }} />
          {searchOpen && suggestions.length > 0 && <div className="search-suggestions" role="listbox" aria-label="Admin search suggestions">
            {suggestions.map(record => <button key={record.id} type="button" role="option" onMouseDown={event => event.preventDefault()}
              onClick={() => { setQuery(record.details.name); setSearchOpen(false) }}><strong>{record.details.name}</strong><span>{record.details.email}{record.status === 'inactive' ? ' • Inactive' : ''}</span></button>)}
          </div>}
        </div>
        <SelectField aria-label="Filter admins by status" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="all">All status</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </SelectField>
        <SelectField aria-label="Filter admins by gender" value={gender} onChange={event => setGender(event.target.value)}>
          <option value="">All genders</option>{GENDERS.map(value => <option key={value}>{value}</option>)}
        </SelectField>
      </div>
      <div className="compact-list" aria-label="Admin list">
        <div className="compact-list-head trainer-compact-grid"><span>Admin</span><span>Email</span><span>View</span></div>
        {pagination.items.map(record => <RecordRow recordId={record.id} className={`compact-list-row trainer-compact-grid ${record.status === 'inactive' ? 'inactive-row' : ''}`.trim()} key={record.id} onOpen={() => onNavigate(`admins/${record.id}`)}>
          <div className="compact-name-wrap"><strong className="compact-primary">{record.details.name}</strong>{record.status === 'inactive' && <span className="inline-inactive">Inactive</span>}</div>
          <span className="compact-secondary">{record.details.email}</span>
          <RecordLink className="compact-view" aria-label={`View ${record.details.name}`} onClick={() => onNavigate(`admins/${record.id}`)} />
        </RecordRow>)}
        {pending && <div className="compact-list-row trainer-compact-grid"><div className="compact-name-wrap"><strong className="compact-primary"><LoadingIndicator label="Loading admin name…" /></strong></div><span className="compact-secondary"><LoadingIndicator label="Loading admin email…" /></span><RecordLink className="compact-view" disabled aria-label="View admin" /></div>}{!pending && !remote?.error && !visible.length && <div className="empty">No matching admins.</div>}
      </div>
      <PaginationControls {...pagination} onPage={pagination.setPage} />
    </RecordPanel>
  </>
}
