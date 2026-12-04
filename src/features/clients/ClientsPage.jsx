import { clientPackageTrainers } from '../../app/clientPackages.js'
import RecordRow from '../../components/RecordRow.jsx'
import { canAddClient, managesOperations } from '../../app/permissions.js'
import SelectField from '../../components/SelectField.jsx'
import usePageState from '../../hooks/usePageState.js'
import { useCallback, useMemo, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import { isActive, visibleClientsForUser } from '../../app/status.js'
import usePagination from '../../hooks/usePagination.js'

export default function ClientsPage({ user, clients, trainers, sessions = [], onOpen, onAdd }) {
  const [query, setQuery] = usePageState('ClientsPage.query', '')
  const [searchOpen, setSearchOpen] = useState(false)
  const [statusFilter, setStatusFilter] = usePageState('ClientsPage.statusFilter', 'all')
  const [typeFilter, setTypeFilter] = usePageState('ClientsPage.typeFilter', '')
  const [trainerFilter, setTrainerFilter] = usePageState('ClientsPage.trainerFilter', '')

  const assignedTrainers = useCallback(client => clientPackageTrainers(client, trainers), [trainers])
  const trainerName = useCallback(client => assignedTrainers(client).map(trainer => trainer.name).join(', ') || '—', [assignedTrainers])

  const base = useMemo(
    () => visibleClientsForUser(user, clients, sessions),
    [clients, user, sessions]
  )

  const trainerOptions = useMemo(() => {
    const assigned = new Map(base.flatMap(client => assignedTrainers(client)).map(trainer => [trainer.id, trainer]))
    return [...assigned.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [base, assignedTrainers])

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

      if (effectiveStatus === 'active' && !isActive(client)) return false
      if (effectiveStatus === 'inactive' && isActive(client)) return false
      if (typeFilter && client.type !== typeFilter) return false
      if (effectiveTrainer && !assignedTrainers(client).some(trainer => trainer.id === effectiveTrainer)) return false

      return true
    })
  }, [base, effectiveStatus, effectiveTrainer, query, typeFilter, trainerName, assignedTrainers])

  const pagination = usePagination(
    visible,
    `${user.id}|${query}|${effectiveStatus}|${typeFilter}|${effectiveTrainer}`,
  )

  return (
    <>
      <div className="page-head directory-page-head">
        <div>
          <span className="eyebrow">Operations</span>
          <h1>Clients</h1>
        </div>

        {canAddClient(user, trainers) && onAdd && (
          <button data-action-size="creation" type="button" className="onboarding-button primary" onClick={onAdd}>
            Add Client
          </button>
        )}
      </div>

      <Panel>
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
              placeholder="Search client or trainer"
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
                    <span>{trainerName(client)}{!isActive(client) ? ' • Inactive' : ''}</span>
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
            <option value="all">All status</option>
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

          {pagination.items.map(client => (
            <RecordRow
              className={`compact-list-row client-compact-grid ${isActive(client) ? '' : 'inactive-row'}`.trim()}
              key={client.id}
              onOpen={() => onOpen(client.id)}
            >
              <div className="compact-name-wrap">
                <strong className="compact-primary">{client.name}</strong>
                {!isActive(client) && <span className="inline-inactive">Inactive</span>}
              </div>

              <span className="compact-secondary">{trainerName(client)}</span>

              <button
                className="secondary-button small compact-view action-icon"
                type="button"
                onClick={() => onOpen(client.id)}
                aria-label={`View ${client.name}`}
              ><span aria-hidden="true">→</span></button>
            </RecordRow>
          ))}

          {!visible.length && <div className="empty">No matching clients.</div>}
        </div>

        <PaginationControls {...pagination} onPage={pagination.setPage} />
      </Panel>
    </>
  )
}
