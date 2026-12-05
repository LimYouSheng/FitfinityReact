import { PortalData } from '../../hooks/usePortalData.js'
import useResourcePage from '../../hooks/useResourcePage.js'
import { catalogueKey, catalogueQuery } from '../../services/apiPortalCatalogue.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { CUSTOM_EXERCISE } from '../../app/exerciseLibrary.js'
import { groupedActiveExercises } from '../../app/exerciseCatalog.js'

export default function ExerciseNamePicker({ catalog = [], index, choice, name, pending, onChoose, onCustomName }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [customMode, setCustomMode] = useState(false)
  const portal = useContext(PortalData)
  const readPage = portal?.snapshot?.capabilities?.readCaching && open && !customMode ? portal.services?.readCataloguePage : undefined
  const remote = useResourcePage({ resource: 'exercises', status: 'active', query }, query, readPage, portal?.snapshot?.serverAt, catalogueQuery, catalogueKey, 0, false, null, `exerciseChoices-${index}`)
  const pickerRef = useRef(null)
  const customInputRef = useRef(null)

  useEffect(() => {
    const closeOutside = event => {
      if (pickerRef.current && !pickerRef.current.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside, true)
    return () => document.removeEventListener('pointerdown', closeOutside, true)
  }, [])

  useEffect(() => {
    if (open && customMode) customInputRef.current?.focus()
  }, [customMode, open])

  const filteredLibrary = useMemo(() => {
    const search = query.trim().toLowerCase()
    return groupedActiveExercises(remote?.items ?? catalog)
      .map(([category, names]) => [category, remote ? names : names.filter(item => item.toLowerCase().includes(search))])
      .filter(([, names]) => names.length)
  }, [catalog, query, remote])

  const displayName = choice === CUSTOM_EXERCISE
    ? name || 'Select exercise'
    : name

  const selectLibraryExercise = exerciseName => {
    onChoose(exerciseName)
    setQuery('')
    setCustomMode(false)
    setOpen(false)
  }

  return (
    <div className="exercise-name-picker" ref={pickerRef}>
      <span className="exercise-picker-label">Exercise name</span>
      <button
        type="button"
        className={`exercise-picker-trigger ${pending ? 'pending-empty' : ''}`}
        role="combobox"
        aria-label={`Exercise ${index} name`}
        aria-expanded={open}
        onClick={() => setOpen(current => !current)}
      >
        <span>{displayName}</span>
        <span aria-hidden="true"><ControlIcon name="chevron" /></span>
      </button>

      {open && (
        <div className="exercise-picker-menu" aria-label={`Exercise ${index} choices`}>
          <input autoComplete="off"
            type="search"
            aria-label={`Search exercise ${index}`}
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search exercises"
          />

          <button
            type="button"
            className="exercise-picker-custom"
            onClick={() => {
              onChoose(CUSTOM_EXERCISE)
              setCustomMode(true)
            }}
          >
            Custom Exercise
          </button>

          {customMode && (
            <div className="exercise-picker-custom-entry">
              <input autoComplete="off"
                ref={customInputRef}
                className={!name.trim() ? 'pending-empty' : ''}
                aria-label={`Exercise ${index} custom name`}
                value={name}
                onChange={event => onCustomName(event.target.value)}
                placeholder="Enter custom exercise name"
              />
              <button data-action-size="form" type="button" className="secondary-button" disabled={!name.trim()} onClick={() => setOpen(false)} aria-label="Use Custom Exercise">
                Use
              </button>
            </div>
          )}

          {remote?.error && <FailureFeedback error={remote.error.message} />}
          {remote?.pending && <LoadingIndicator label="Loading exercise choices…" />}
          <div className="exercise-picker-results">
            {filteredLibrary.map(([category, names]) => (
              <section className="exercise-picker-group" key={category}>
                <strong>{category}</strong>
                {names.map(exerciseName => (
                  <button type="button" key={exerciseName} onClick={() => selectLibraryExercise(exerciseName)} className="secondary-button">
                    {exerciseName}
                  </button>
                ))}
              </section>
            ))}
            {!filteredLibrary.length && !remote?.pending && !remote?.error && <p>No matching exercises.</p>}
            {remote && <PaginationControls {...remote} currentPage={remote.currentPage ?? remote.requestedPage} pageCount={remote.pageCount ?? Math.max(1, remote.requestedPage)} onPage={remote.setPage} />}
          </div>
        </div>
      )}
    </div>
  )
}
