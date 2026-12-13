import { useRef, useState } from 'react'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import LifecycleAction from '../../components/LifecycleAction.jsx'
import BusyLabel from '../../components/BusyLabel.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import RecordRow from '../../components/RecordRow.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import useReviewLifetime from '../../hooks/useReviewLifetime.js'

const mediaLabel = type => !type ? '—' : type.startsWith('image/') ? 'Photo' : 'Video'

export default function ExerciseTable({ items, pending, status, onNavigate, onChangeStatus, busy, setBusy }) {
  const [selection, setSelection] = useState([])
  const confirm = useActionConfirmation()
  const begin = useReviewLifetime(false)
  const locked = useRef(false)
  const selected = items.filter(item => selection.some(row => row.id === item.id && row.version === item.version && row.status === item.status))
  const group = selected[0]?.status ?? (items.some(row => row.status === 'active') ? 'active' : items[0]?.status ?? status)
  const eligible = items.filter(row => row.status === group)
  const all = selected.length > 0 && selected.length === eligible.length
  const deactivate = group !== 'inactive'
  const action = deactivate ? 'Deactivate' : 'Reactivate'
  async function changeStatus() {
    if (!selected.length || locked.current || busy || pending) return
    const current = begin()
    locked.current = true
    try {
      await confirm({ busyLabel: deactivate ? 'Deactivating' : 'Reactivating',
        title: `${action} ${selected.length} exercise${selected.length === 1 ? '' : 's'}?`,
        danger: deactivate, confirmLabel: action,
        message: deactivate ? 'These exercises will be hidden from new plans. Existing plans will stay unchanged.' : 'These exercises will be available for new plans.',
        detail: <ul className="exercise-selection-list">{selected.map(row => <li key={row.id}>{row.name}</li>)}</ul>,
      }, async () => {
        if (!current()) return
        setBusy(true)
        await onChangeStatus(selected, current)
        setSelection([])
      })
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  return <>
    <div className="message-bulk-actions exercise-bulk-actions">
      <label className="message-page-selection"><input type="checkbox" autoComplete="off" aria-label={`Select all ${group} exercises on this page`}
        checked={all} disabled={pending || busy || !eligible.length} ref={node => { if (node) node.indeterminate = selected.length > 0 && !all }}
        onChange={event => setSelection(event.target.checked ? eligible : [])} />
        {selected.length} selected</label>
      {deactivate ? <LifecycleAction label="Deactivate selected exercises" busy={busy} disabled={pending || !selected.length} onClick={changeStatus} />
        : <button type="button" data-action-size="creation" className="secondary-button" disabled={busy || pending || !selected.length} onClick={changeStatus}
            aria-label="Reactivate selected exercises">{busy ? <BusyLabel /> : 'Reactivate'}</button>}
    </div>
    <div className="library-table" role="table" aria-label="Exercise library">
      <div className="library-grid library-table-head" role="row">
        <span role="columnheader" aria-label="Select" />
        {['Exercise', 'Category', 'Media', 'Status', 'View'].map(label => <span key={label} role="columnheader">{label}</span>)}
      </div>
      {pending && !items.length && <div className="library-grid library-row" role="row">
        <span role="cell"><input type="checkbox" autoComplete="off" disabled aria-label="Select exercise" /></span>
        {['Exercise', 'Category', 'Media', 'Status'].map(label => <span key={label} role="cell" className={label === 'Media' || label === 'Category' ? 'library-extra-cell' : undefined}><LoadingIndicator label={`Loading ${label.toLowerCase()}…`} /></span>)}
        <span role="cell"><button className="secondary-button action-icon" disabled aria-label="View exercise">→</button></span>
      </div>}
      {items.map(item => {
        const checked = selected.includes(item)
        const open = () => { if (!busy) onNavigate(`exercises/${item.id}`) }
        return <RecordRow className={`library-grid library-row${checked ? ' checked' : ''}`} role="row" key={item.id} onOpen={open}>
          <span role="cell"><input type="checkbox" autoComplete="off" aria-label={`Select ${item.name}`} checked={checked}
            disabled={pending || busy || (selected.length > 0 && group !== item.status)}
            onChange={event => setSelection(event.target.checked ? [...selected, item] : selected.filter(row => row !== item))} /></span>
          <span role="cell"><strong>{item.name}</strong><small>{item.category}</small></span>
          <span role="cell" className="library-extra-cell">{item.category}</span>
          <span role="cell" className="library-extra-cell library-media-cell">{mediaLabel(item.media?.type ?? item.mediaType)}</span>
          <span role="cell"><StatusBadge tone={item.status === 'active' ? 'green' : 'neutral'}>{item.status === 'active' ? 'Active' : 'Inactive'}</StatusBadge></span>
          <span role="cell"><button type="button" disabled={busy} className="secondary-button action-icon" aria-label={`View exercise ${item.name}`} onClick={open}><span aria-hidden="true">→</span></button></span>
        </RecordRow>
      })}
    </div>
  </>
}
