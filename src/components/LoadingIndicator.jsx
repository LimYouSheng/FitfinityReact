import { useEffect } from 'react'
import { recordReturnEvent } from '../app/returnDiagnostics.js'

/** Resource placeholders stay local; only authentication uses the full brand mark. */
export default function LoadingIndicator({ label = 'Loading…', variant = 'resource', caption = 'Lifting the weights...' }) {
  if (variant === 'page') return <LoadingMark label={label} caption={caption} />
  if (variant === 'spinner') return <span className="resource-spinner" role="status">
    <span className="saving-spinner" aria-hidden="true" />
    <span className="loading-status-text">{label}</span>
  </span>
  return <span className="resource-loading" role="status">
    <span className="resource-loading-bar" aria-hidden="true" />
    <span className="loading-status-text">{label}</span>
  </span>
}

function LoadingMark({ label, caption }) {
  useEffect(() => {
    recordReturnEvent('brand-loader-mounted')
    return () => recordReturnEvent('brand-loader-unmounted')
  }, [])
  return <span className="loading-indicator" role="status">
    <span className="loading-mark-layers"><Mark className="loading-mark-grey" /><Mark className="loading-mark-colour" /></span>
    <span className="loading-caption" aria-hidden="true">{caption}</span>
    <span className="loading-status-text">{label}</span>
  </span>
}

function Mark({ className }) {
  return <svg className={className} viewBox="0 0 108 80" aria-hidden="true" focusable="false">
      <path className="loading-wave" d="M6 29v28" />
      <path className="loading-wave" d="M21 16v54" />
      <g className="loading-wave loading-person">
        <circle cx="54" cy="22" r="6" />
        <path d="M36 7v14a18 18 0 0 0 36 0V7M36 78V61a18 18 0 0 1 36 0v17" />
      </g>
      <path className="loading-wave" d="M87 16v54" />
      <path className="loading-wave" d="M102 29v28" />
    </svg>
}
