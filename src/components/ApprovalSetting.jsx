import { createPortal } from 'react-dom'
import { useState, useRef, useId, useLayoutEffect } from 'react'
import LoadingIndicator from './LoadingIndicator.jsx'

import { permissionHelp } from '../app/permissionHelp.js'

function Help({ label }) {
  const [mode, setMode] = useState('')
  const leave = useRef(null)
  const key = useId()
  const anchor = useRef(null)
  const popup = useRef(null)
  const [actions, on, off, note] = permissionHelp[label]

  useLayoutEffect(() => () => clearTimeout(leave.current), [])
  useLayoutEffect(() => {
    if (!mode) return
    const panel = popup.current, target = anchor.current
    const dismiss = () => setMode('')
    const place = () => {
      // Match the visible icon, which is off-centre inside its padded touch target.
      const rect = target.querySelector('svg').getBoundingClientRect()
      // A temporarily collapsed viewport cannot establish whether the icon
      // scrolled away. Recompute placement on the next usable resize.
      if (innerHeight < rect.height || innerWidth < rect.width) return
      const center = rect.left + rect.width / 2
      if (rect.bottom < 0 || rect.top > innerHeight) return dismiss()
      const { width, height } = panel.getBoundingClientRect()
      const gap = 12
      const below = innerHeight - rect.bottom
      const down = below >= height + gap + 10 || below > rect.top
      const left = Math.max(10, Math.min(innerWidth - width - 10, center - width + 22))
      const top = Math.max(10, Math.min(innerHeight - height - 10, down ? rect.bottom + gap : rect.top - height - gap))
      panel.style.left = left + 'px'
      panel.style.top = top + 'px'
      panel.style.setProperty('--tip-x', Math.max(14, Math.min(width - 14, center - left)) + 'px')
      panel.dataset.direction = down ? 'down' : 'up'
    }
    const outside = event => {
      if (target.contains(event.target) || panel.contains(event.target)) return
      // A tap to dismiss must not toggle a permission underneath the popup.
      if (mode === 'touch' && !event.target.closest('.permission-info')) {
        event.preventDefault()
        event.stopPropagation()
      }
      dismiss()
    }
    const escape = event => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      dismiss()
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    document.addEventListener('click', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      document.removeEventListener('click', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [mode])

  return <div className="info-anchor"
    onPointerEnter={event => {
      clearTimeout(leave.current)
      if (event.pointerType === 'mouse' && matchMedia('(hover:hover)').matches) setMode('hover')
    }}
    onPointerLeave={event => {
      if (event.pointerType === 'mouse' && mode === 'hover') leave.current = setTimeout(() => setMode(''), 140)
    }}>
    <button type="button" className="permission-info" ref={anchor}
      aria-label={`About ${label}`} aria-expanded={Boolean(mode)} aria-describedby={mode ? key : undefined}
      onBlur={() => { if (mode === 'keyboard') setMode('') }}
      onClick={event => {
        if (!event.detail) setMode(mode === 'keyboard' ? '' : 'keyboard')
        else if (mode !== 'hover') setMode(mode ? '' : 'touch')
      }}>
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round">
        <circle cx="10" cy="10" r="8.1"/><path d="M10 9.3v4.3"/><circle cx="10" cy="6.2" r="1" fill="currentColor" stroke="none"/>
      </svg>
    </button>
    {mode && createPortal(<div ref={popup} role="tooltip" id={key} className="permission-details">
      <ul>{actions.map(action => <li key={action}>{action}</li>)}</ul>
      <dl><dt>Checked</dt><dd>{on}</dd><dt>Unchecked</dt><dd>{off}</dd></dl>
      {note && <p>{note}</p>}
    </div>, document.body)}
  </div>
}

export default function ApprovalSetting({ loading = false, label, description, checked, disabled = false, onChange }) {
  return <div className="approval-setting">
    <label className="permission-choice">
      {loading ? <LoadingIndicator variant="spinner" label={`Loading ${label.toLowerCase()} requirement…`}/> : <input autoComplete="off" type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange?.(event.target.checked)}/>}
      <span>{label}{description && <small>{description}</small>}</span>
    </label>
    {!loading && <Help label={label}/>}
  </div>
}
