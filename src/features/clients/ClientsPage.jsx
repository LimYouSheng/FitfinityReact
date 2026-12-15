import { clientIsActive, clientPending } from '../../app/clientActivity.js'
import RecordLink from '../../components/RecordLink.jsx'
import useDirectoryPage from '../../hooks/useDirectoryPage.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { clientPackageTrainers } from '../../app/clientPackages.js'
import RecordRow from '../../components/RecordRow.jsx'
import { canAddClient, managesOperations } from '../../app/permissions.js'
import SelectField from '../../components/SelectField.jsx'
import usePageState from '../../hooks/usePageState.js'
import { useCallback, useMemo, useState } from 'react'
import RecordPanel from '../../components/RecordPanel.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import { visibleClientsForUser } from '../../app/status.js'
import usePagination from '../../hooks/usePagination.js'

export default function ClientsPage({ user, clients, trainers, sessions = [], onOpen, onAdd, creationAllowed, readPage, revision }) {
  const [query, setQuery] = usePageState('ClientsPage.query', '')
  const [searchOpen, setSearchOpen] = useState(false)
  const [statusFilter, setStatusFilter] = usePageState('ClientsPage.statusFilter', 'all')
  const [typeFilter, setTypeFilter] = usePageState('ClientsPage.typeFilter', '')
  const [trainerFilter, setTrainerFilter] = usePageState('ClientsPage.trainerFilter', '')

  const resetKey = `${user.id}|${query}|${statusFilter}|${typeFilter}|${managesOperations(user) ? trainerFilter : ''}`
  const remote = useDirectoryPage({ resource: 'clients', query, status: statusFilter, kind: typeFilter, ...(managesOperations(user) && trainerFilter ? { trainer: trainerFilter } : {}) }, resetKey, readPage, revision)
  const pageTrainers = remote?.directory?.data.trainers ?? trainers
  const assignedTrainers = useCallback(client => clientPackageTrainers(client, pageTrainers), [pageTrainers])
  const trainerName = useCallback(client => assignedTrainers(client).map(trainer => trainer.name).join(', ') || '—', [assignedTrainers])

  const base = useMemo(
    () => remote ? remote.items : visibleClientsForUser(user, clients, sessions),
    [clients, user, sessions, remote]
  )

  const trainerOptions = useMemo(() => {
    if (remote?.trainerChoices) return remote.trainerChoices
    const assigned = new Map(base.flatMap(client => assignedTrainers(client)).map(trainer => [trainer.id, trainer]))
    return [...assigned.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [base, assignedTrainers, remote])

  const suggestions = useMemo(() => {
    const value = query.trim().toLowerCase()
    if (!value) return []

    return base
      .filter(client =>
        client.name.toLowerCase().includes(value) ||
        trainerName(client).toLowerCase().includes(value)
      )
      .slice(0, 6)
  }, [base, query, trainerName])

  const effectiveStatus = statusFilter
  const effectiveTrainer = managesOperations(user) ? trainerFilter : ''

  const visible = useMemo(() => {
    const value = query.trim().toLowerCase()

    return base.filter(client => {
      if (
        value &&
        !client.name.toLowerCase().includes(value) &&
        !trainerName(client).toLowerCase().includes(value)
      ) return false

      if (effectiveStatus === 'active' && !clientIsActive(client)) return false
      if (effectiveStatus === 'pending' && !clientPending(client)) return false
      if (effectiveStatus === 'inactive' && (clientIsActive(client) || clientPending(client))) return false
      if (typeFilter && client.type !== typeFilter) return false
      if (effectiveTrainer && !assignedTrainers(client).some(trainer => trainer.id === effectiveTrainer)) return false

      return true
    })
  }, [base, effectiveStatus, effectiveTrainer, query, typeFilter, trainerName, assignedTrainers])

  const pagination = usePagination(
    visible,
    resetKey, 'pagination', remote,
  )

  return (
    <>
      {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
      <RecordPanel filters={[query && 'Search', statusFilter !== 'all' && (statusFilter==='active'?'Active':statusFilter==='pending'?'Pending':'Inactive'),typeFilter,trainerFilter && trainerOptions.find(t=>t.id===trainerFilter)?.name].filter(Boolean)} icon="clients"  title="Clients" count={pagination.total} unit="client" pending={remote?.pending}
        action={(creationAllowed ?? canAddClient(user, trainers)) && onAdd && <button data-action-size="creation" type="button" className="onboarding-button primary" onClick={onAdd} aria-label="Add Client"><span className="new-object">Client<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 10H17M10 3V17"/></svg></span></button>}>
        <div className={`list-controls client-controls ${user.role === 'trainer' ? 'trainer-client-controls' : ''}`.trim()}>
          <div className="search-suggest-wrap">
            <input autoComplete="off"
              aria-label="Search client"
              aria-autocomplete="list"
              value={query}
              onClick={() => setSearchOpen(true)}
              onBlur={() => window.setTimeout(() => setSearchOpen(false), 120)}
              onChange={event => {
                setQuery(event.target.value)
                setSearchOpen(true)
              }}
              placeholder="Search clients" title="Search client or trainer"
            />

            {searchOpen && query.trim() && suggestions.length > 0 && (
              <div className="search-suggestions" role="listbox" aria-label="Client search suggestions">
                {suggestions.map(client => (
                  <button
                    key={client.id}
                    type="button"
                    role="option"
                    onMouseDown={event => event.preventDefault()}
                    onClick={() => {
                      setQuery(client.name)
                      setSearchOpen(false)
                    }}
                  >
                    <strong>{client.name}</strong>
                    <span>{trainerName(client)}{clientPending(client) ? ' • Pending' : !clientIsActive(client) ? ' • Inactive' : ''}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <SelectField
            aria-label="Filter clients by status"
            value={statusFilter}
            onChange={event => setStatusFilter(event.target.value)}
          >
            <option value="all">All status</option><option value="pending">Pending</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </SelectField>

          <SelectField
            aria-label="Filter clients by type"
            value={typeFilter}
            onChange={event => setTypeFilter(event.target.value)}
          >
            <option value="">All types</option>
            <option value="Individual">Individual</option>
            <option value="Couple">Couple</option>
          </SelectField>

          {managesOperations(user) && <SelectField
            aria-label="Filter clients by trainer"
            value={trainerFilter}
            onChange={event => setTrainerFilter(event.target.value)}
          >
            <option value="">All trainers</option>
            {trainerOptions.map(trainer => (
              <option key={trainer.id} value={trainer.id}>{trainer.name}</option>
            ))}
          </SelectField>}
        </div>

        <div className="compact-list" aria-label="Client list">
          <div className="compact-list-head client-compact-grid">
            <span>Client</span>
            <span>Trainer</span>
            <span>View</span>
          </div>

          {remote?.pending && <div className="compact-list-row client-compact-grid"><div className="compact-name-wrap"><strong className="compact-primary"><LoadingIndicator label="Loading client name…" /></strong></div><span className="compact-secondary"><LoadingIndicator label="Loading trainer name…" /></span><RecordLink disabled className="compact-view" aria-label="View client" /></div>}
          {pagination.items.map(client => (
            <RecordRow
              className={`compact-list-row client-compact-grid ${clientIsActive(client) || clientPending(client) ? '' : 'inactive-row'}`.trim()}
              key={client.id}
              onOpen={() => onOpen(client.id)}
            >
              <div className="compact-name-wrap">
                <strong className="compact-primary">{client.name}</strong>
                {!clientIsActive(client) && <span className="inline-inactive">{clientPending(client) ? 'Pending' : 'Inactive'}</span>}
              </div>

              <span className="compact-secondary">{trainerName(client)}</span>

              <RecordLink
                className="compact-view"
                onClick={() => onOpen(client.id)}
                aria-label={`View ${client.name}`} />
            </RecordRow>
          ))}

          {!remote?.pending && !(remote?.items ?? visible).length && <div className="empty">No matching clients.</div>}
        </div>

        <PaginationControls {...pagination} onPage={pagination.setPage} />
      </RecordPanel>
    </>
  )
}
