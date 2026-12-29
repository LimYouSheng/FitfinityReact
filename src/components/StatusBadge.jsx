import { useLayoutEffect, useRef } from 'react'

export function DirectoryName({ name, pending, inactive, inactiveLabel = 'Inactive' }) {
  const labelRef = useRef(null)
  const pendingRef = useRef(null)

  useLayoutEffect(() => {
    if (!pending || !globalThis.ResizeObserver) return
    const label = labelRef.current
    const pill = pendingRef.current
    // Wrapped names can leave unused space inside their flex box. Keep the
    // existing gap beside the longest visible line without reflowing the name.
    const align = () => {
      const textRight = label.firstElementChild.getBoundingClientRect().right
      const extra = label.getBoundingClientRect().right - textRight
      pill.style.translate = extra > 0 ? `-${extra}px` : ''
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(label)
    document.fonts?.addEventListener('loadingdone', align)
    return () => {
      observer.disconnect()
      document.fonts?.removeEventListener('loadingdone', align)
    }
  }, [name, pending])

  return <div className="compact-name-wrap">
    <strong className="compact-primary" ref={labelRef}><span>{name}</span></strong>
    {pending ? <span ref={pendingRef} className="inline-inactive">Pending</span>
      : inactive && <StatusBadge className="inline-inactive">{inactiveLabel}</StatusBadge>}
  </div>
}

export default function StatusBadge({ tone = 'neutral', className = '', children }) {
  return <span className={`status-badge ${tone} ${className}`.trim()}>{children}</span>
}
