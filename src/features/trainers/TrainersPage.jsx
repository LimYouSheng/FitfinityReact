import { useCreatedList } from '../../hooks/useCreationReturn.js'
import RecordLink from '../../components/RecordLink.jsx'
import useDirectoryPage from '../../hooks/useDirectoryPage.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import RecordRow from '../../components/RecordRow.jsx'
import SelectField from '../../components/SelectField.jsx'
import usePageState from '../../hooks/usePageState.js'
import { useMemo, useState } from 'react'
import RecordPanel from '../../components/RecordPanel.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import { isActive, trainerPending, visibleTrainersForOwner } from '../../app/status.js'
import usePagination from '../../hooks/usePagination.js'

export default function TrainersPage({ trainers, onOpen, onAdd, readPage, revision }) {
  const [query, setQuery] = usePageState('TrainersPage.query', '')
  const [searchOpen, setSearchOpen] = useState(false)
  const [statusFilter, setStatusFilter] = usePageState('TrainersPage.statusFilter', 'all')
  const [typeFilter, setTypeFilter] = usePageState('TrainersPage.typeFilter', '')
  const [genderFilter, setGenderFilter] = usePageState('TrainersPage.genderFilter', '')

  const resetKey = `${query}|${statusFilter}|${typeFilter}|${genderFilter}`
  const arrival = useCreatedList('trainers')
  const remote = useDirectoryPage({ created: arrival, resource: 'trainers', query, status: statusFilter, kind: typeFilter, gender: genderFilter }, resetKey, readPage, revision)
  const base = useMemo(
    () => remote ? remote.items : visibleTrainersForOwner(trainers),
    [trainers, remote]
  )

  const types = useMemo(
    () => remote?.typeChoices ?? [...new Set(base.map(trainer => trainer.trainerType).filter(Boolean))].sort(),
    [base, remote?.typeChoices]
  )

  const suggestions = useMemo(() => {
    const value = query.trim().toLowerCase()
    if (!value) return []

    return base
      .filter(trainer =>
        trainer.name.toLowerCase().includes(value) ||
        trainer.trainerType.toLowerCase().includes(value)
      )
      .slice(0, 6)
  }, [base, query])

  const visible = useMemo(() => {
    const value = query.trim().toLowerCase()

    return base.filter(trainer => {
      if (
        value &&
        !trainer.name.toLowerCase().includes(value) &&
        !trainer.trainerType.toLowerCase().includes(value)
      ) return false

      if (statusFilter === 'pending' && !trainerPending(trainer)) return false
      if (statusFilter === 'active' && (!isActive(trainer) || trainerPending(trainer))) return false
      if (statusFilter === 'inactive' && isActive(trainer)) return false
      if (typeFilter && trainer.trainerType !== typeFilter) return false
      if (genderFilter && trainer.gender !== genderFilter) return false

      return true
    })
  }, [base, query, statusFilter, typeFilter, genderFilter])

  const pagination = usePagination(
    visible,
    resetKey, 'pagination', remote, arrival,
  )

  return (
    <>
      {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
      <RecordPanel icon="trainers" title="Trainers" count={pagination.total} unit="trainer" pending={remote?.pending}
        action={onAdd && <button data-action-size="creation" type="button" className="onboarding-button primary" onClick={onAdd} aria-label="Add Trainer"><span className="new-object">Trainer<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3 10H17M10 3V17"/></svg></span></button>}>
        <div className="list-controls trainer-controls">
          <div className="search-suggest-wrap">
            <input autoComplete="off"
              aria-label="Search trainer"
              aria-autocomplete="list"
              value={query}
              onClick={() => setSearchOpen(true)}
              onBlur={() => window.setTimeout(() => setSearchOpen(false), 120)}
              onChange={event => {
                setQuery(event.target.value)
                setSearchOpen(true)
              }}
              placeholder="Search trainers" title="Search trainer or type"
            />

            {searchOpen && query.trim() && suggestions.length > 0 && (
              <div className="search-suggestions" role="listbox" aria-label="Trainer search suggestions">
                {suggestions.map(trainer => (
                  <button
                    key={trainer.id}
                    type="button"
                    role="option"
                    onMouseDown={event => event.preventDefault()}
                    onClick={() => {
                      setQuery(trainer.name)
                      setSearchOpen(false)
                    }}
                  >
                    <strong>{trainer.name}</strong>
                    <span>{trainer.trainerType}{!isActive(trainer) ? ' • Inactive' : ''}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <SelectField
            aria-label="Filter trainers by status"
            value={statusFilter}
            onChange={event => setStatusFilter(event.target.value)}
          >
            <option value="all">All status</option><option value="pending">Pending</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </SelectField>

          <SelectField
            aria-label="Filter trainers by type"
            value={typeFilter}
            onChange={event => setTypeFilter(event.target.value)}
          >
            <option value="">All types</option>
            {types.map(type => <option key={type} value={type}>{type}</option>)}
          </SelectField>

          <SelectField
            aria-label="Filter trainers by gender"
            value={genderFilter}
            onChange={event => setGenderFilter(event.target.value)}
          >
            <option value="">All genders</option>
            <option value="Female">Female</option>
            <option value="Male">Male</option>
            <option value="Other">Other</option>
            <option value="Prefer not to say">Prefer not to say</option>
          </SelectField>
        </div>

        <div className="compact-list" aria-label="Trainer list">
          <div className="compact-list-head trainer-compact-grid">
            <span>Trainer</span>
            <span>Type</span>
            <span>View</span>
          </div>

          {remote?.pending && <div className="compact-list-row trainer-compact-grid"><div className="compact-name-wrap"><strong className="compact-primary"><LoadingIndicator label="Loading trainer name…" /></strong></div><span className="compact-secondary"><LoadingIndicator label="Loading trainer type…" /></span><RecordLink disabled className="compact-view" aria-label="View trainer" /></div>}
          {pagination.items.map(trainer => (
            <RecordRow recordId={trainer.id}
              className={`compact-list-row trainer-compact-grid ${isActive(trainer) ? '' : 'inactive-row'}`.trim()}
              key={trainer.id}
              onOpen={() => onOpen(trainer.id)}
            >
              <div className="compact-name-wrap">
                <strong className="compact-primary">{trainer.name}</strong>
                {trainerPending(trainer) && <span className="inline-inactive">Pending</span>}
                {!isActive(trainer) && <span className="inline-inactive">Inactive</span>}
              </div>

              <span className="compact-secondary">{trainer.trainerType}</span>

              <RecordLink
                className="compact-view"
                onClick={() => onOpen(trainer.id)}
                aria-label={`View ${trainer.name}`} />
            </RecordRow>
          ))}

          {!remote?.pending && !(remote?.items ?? visible).length && <div className="empty">No matching trainers.</div>}
        </div>

        <PaginationControls {...pagination} onPage={pagination.setPage} />
      </RecordPanel>
    </>
  )
}
