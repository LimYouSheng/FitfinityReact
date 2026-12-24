import { useContext, useEffect, useRef } from 'react'
import { HighlightedRecord } from './NotificationProvider.jsx'

export function useHighlightedRow(id) {
  const highlighted = useContext(HighlightedRecord)
  const row = useRef(null)
  const active = Boolean(id && highlighted === id)
  useEffect(() => {
    if (!active) return
    // Run after the route has restored scroll and the modal has released the body.
    const frame = requestAnimationFrame(() => row.current?.scrollIntoView?.({ block: 'center', inline: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [active])
  return { ref: row, 'data-created-row': active || undefined }
}

/** Keep a record's View button keyboard-accessible while extending pointer activation to the row. */
export default function RecordRow({ as: Element = 'div', className = '', onOpen, recordId, children, ...attributes }) {
  const highlight = useHighlightedRow(recordId)
  return <Element {...highlight} {...attributes} className={`${className} selectable-record-row`.trim()} onClick={event => {
    if (event.defaultPrevented || event.target.closest('button, a, input, select, textarea, label, summary, [role="button"], [role="menuitem"], [contenteditable="true"]')) return
    onOpen()
  }}>{children}</Element>
}
