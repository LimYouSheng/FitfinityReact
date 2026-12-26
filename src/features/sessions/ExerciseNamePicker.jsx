import { searchKey } from '../../utils/validation.js'
import SearchInput from '../../components/SearchInput.jsx'
import { PortalData } from '../../hooks/usePortalData.js'
import useResourcePage from '../../hooks/useResourcePage.js'
import { catalogueKey, catalogueQuery } from '../../services/apiPortalCatalogue.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import PaginationControls from '../../components/PaginationControls.jsx'
import FieldPopover from '../../components/FieldPopover.jsx'
import ControlIcon from '../../components/ControlIcon.jsx'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { CUSTOM_EXERCISE } from '../../app/exerciseLibrary.js'
import { groupedActiveExercises } from '../../app/exerciseCatalog.js'

export default function ExerciseNamePicker({ catalog = [], index, choice, name, pending, onChoose, onCustomName }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [customMode, setCustomMode] = useState(false)
  const focusCustom = useRef(false)
  const lastCustomName = useRef(choice === CUSTOM_EXERCISE ? name : '')
  const portal = useContext(PortalData)
  const readPage = portal?.snapshot?.capabilities?.readCaching && open ? portal.services?.readCataloguePage : undefined
  const readChoices = useCallback(input => readPage({ ...input, forPlan: true }), [readPage])
  const remote = useResourcePage({ resource: 'exercises', status: 'active', query }, query, readPage && readChoices, portal?.snapshot?.serverAt, catalogueQuery, catalogueKey, 0, false, null, `exerciseChoices-${index}`)
  const pickerRef = useRef(null)
  const customInputRef = useRef(null)

  useEffect(() => {
    if (!open && customMode && focusCustom.current) {
      focusCustom.current = false
      customInputRef.current?.focus()
    }
  }, [customMode, open])

  const filteredLibrary = useMemo(() => {
    const search = searchKey(query)
    return groupedActiveExercises(remote?.items ?? catalog)
      .map(([category, names]) => [category, remote ? names : names.filter(item => searchKey(item).includes(search))])
      .filter(([, names]) => names.length)
  }, [catalog, query, remote])

  const displayName = choice === CUSTOM_EXERCISE
    ? name || 'Select exercise'
    : name

  const selectLibraryExercise = exerciseName => {
    if (customMode) lastCustomName.current = name
    onChoose(exerciseName)
    setQuery('')
    setCustomMode(false)
    setOpen(false)
  }

  return (
    <div className="exercise-name-picker">
      <span className="exercise-picker-label">Exercise name</span>
      <button
        type="button"
        className={`exercise-picker-trigger ${pending ? 'pending-empty' : ''}`}
        ref={pickerRef}
        role="combobox"
        aria-label={`Exercise ${index} name`}
        aria-expanded={open}
        onClick={() => setOpen(current => !current)}
      >
        <span>{displayName}</span>
        <span aria-hidden="true"><ControlIcon name="chevron" /></span>
      </button>

      {open && (
        <FieldPopover anchorRef={pickerRef} onClose={() => setOpen(false)} className="exercise-picker-menu" aria-label={`Exercise ${index} choices`}>
          <SearchInput autoComplete="off"
            type="search" limit={180}
            aria-label={`Search exercise ${index}`}
            value={query}
            onQuery={setQuery}
            placeholder="Search exercises"
          />

          <button
            type="button"
            className="exercise-picker-custom"
            onClick={() => {
              focusCustom.current = true
              if (!customMode) onChoose(CUSTOM_EXERCISE, lastCustomName.current)
              setQuery('')
              setOpen(false)
              setCustomMode(true)
            }}
          >
            Custom Exercise
          </button>

          {remote?.error && <FailureFeedback error={remote.error.message} />}
          {remote?.pending && !remote.error && <LoadingIndicator label="Loading exercise choices…" />}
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
            {!filteredLibrary.length && !remote?.pending && !remote?.error && (
              <p>{query.trim() ? 'No matching exercises.' : 'No active exercises in the library.'}</p>
            )}
            {remote && <PaginationControls {...remote} currentPage={remote.currentPage ?? remote.requestedPage} pageCount={remote.pageCount ?? Math.max(1, remote.requestedPage)} onPage={remote.setPage} />}
          </div>
        </FieldPopover>
      )}
      {customMode && <label className="exercise-picker-custom-entry">
        Custom name
        <input autoComplete="off" ref={customInputRef} className={!name.trim() ? 'pending-empty' : ''}
          aria-label={`Exercise ${index} custom name`} value={name}
          onChange={event => onCustomName(event.target.value)} placeholder="Enter custom exercise name" />
      </label>}
    </div>
  )
}
