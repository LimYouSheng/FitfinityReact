import LoadingIndicator from './LoadingIndicator.jsx'

const icons = {
  clients: 'M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M21 20v-2a4 4 0 0 0-3-4m-1-11a4 4 0 0 1 0 8',
  messages: 'M3 5h18v14H3zM3 6l9 7 9-7',
  packages: 'M12 2 2 7v10l10 5 10-5V7L12 2M2 7l10 5 10-5M12 12v10M7 4.5l10 5',
  trainers: 'M8 4v16m-4-5V9m16 0v6M16 4v16M8 12h8M2 12h2m16 0h2M4 9h4m8 0h4M4 15h4m8 0h4',
  admin: 'M12 2 4 5v7q0 6 8 10 8-4 8-10V5zM9 12l2 2 4-5',
  exercises: 'M3 7h2m0-3h4v6H5zm5 3h11M3 17h2m0-3h4v6H5zm5 3h11',
  pay: 'M3 7h17a1 1 0 0 1 1 1v12H3V6l14-3v4M21 12h-6v4h6',
  content: 'M5 3h10l4 4v14H5zM9 11h6m-6 5h6',
  progress: 'M3 3v18h18M7 15l4-5 4 3 5-8',
  approval: 'M5 3h14v18H5zM8 12l3 3 5-6',
  renewals: 'M3 10a9 9 0 0 1 15-5l3 3m0-6v6h-6M21 14a9 9 0 0 1-15 5l-3-3m0 6v-6h6',
  calendar: 'M4 5h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1M7 3v4M17 3v4M3 10h18M8 14h.1M12 14h.1M16 14h.1M8 17h.1M12 17h.1',
}

/** A missing total stays unknown until the current view supplies a count. */
export default function ListHeading({ icon, title, as: Heading = 'h2', className = '', children }) {
  return <div className={`list-heading ${className}`.trim()}>
    <Heading>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icons[icon]} /></svg>
      {title}
    </Heading>
    {children}
  </div>
}

export function ListCount({ count, unit, plural = unit + 's', pending = false, label, className }) {
  if (!pending && count == null) return null
  return <span className="list-count" role={label ? 'status' : undefined} aria-live="polite" aria-atomic="true" aria-label={label}>
    {pending ? <LoadingIndicator label={`Loading ${unit} count…`} />
      : <><strong className={className}>{count}</strong> {count === 1 ? unit : plural}</>}
  </span>
}
