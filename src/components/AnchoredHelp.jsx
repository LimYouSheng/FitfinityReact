import { createPortal } from 'react-dom'
import { useState, useRef, useId, useLayoutEffect } from 'react'

export default function AnchoredHelp({ label, icon, children, className = '' }) {
  const [mode, setMode] = useState('')
  const leave = useRef(null)
  const key = useId()
  const anchor = useRef(null)
  const popup = useRef(null)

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
      // A tap to dismiss must not activate a control underneath the popup.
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
    // The profile tabs or a wrapping name can move the icon after a resize.
    // Remeasure the open help when layout settles, before the next paint.
    const layout = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    layout?.observe(target.closest('.modal-body, main') ?? document.body)
    layout?.observe(panel)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    document.addEventListener('click', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      layout?.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      document.removeEventListener('click', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [mode])

  return <span className={`info-anchor ${className}`.trim()}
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
        event.stopPropagation()
        if (!event.detail) setMode(mode === 'keyboard' ? '' : 'keyboard')
        else if (mode !== 'hover') setMode(mode ? '' : 'touch')
      }}>
      {icon}
    </button>
    {mode && createPortal(<div ref={popup} role="tooltip" id={key} className="permission-details" onClick={event => event.stopPropagation()}>
      {children}
    </div>, anchor.current?.closest('[data-modal-layer]') ?? document.body)}
  </span>
}
