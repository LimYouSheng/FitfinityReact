export function DirectoryStatusBadge({ pending, inactive, children = 'Inactive' }) {
  if (pending) return <span className="inline-inactive">Pending</span>
  return inactive ? <StatusBadge className="inline-inactive">{children}</StatusBadge> : null
}

export default function StatusBadge({ tone = 'neutral', className = '', children }) {
  return <span className={`status-badge ${tone} ${className}`.trim()}>{children}</span>
}
