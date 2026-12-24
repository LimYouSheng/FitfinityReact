import RecordLink from '../../components/RecordLink.jsx'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import RecordRow from '../../components/RecordRow.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'

const mediaLabel = type => !type ? '—' : type.startsWith('image/') ? 'Photo' : 'Video'

export default function ExerciseTable({ items, pending, onNavigate }) {
  return <div className="library-table" role="table" aria-label="Exercise library">
    <div className="library-grid library-table-head" role="row">
      {['Exercise', 'Category', 'Media', 'Status', 'View'].map(label => <span key={label} role="columnheader">{label}</span>)}
    </div>
    {pending && !items.length && <div className="library-grid library-row" role="row">
      {['Exercise', 'Category', 'Media', 'Status'].map(label => <span key={label} role="cell" className={label === 'Media' || label === 'Category' ? 'library-extra-cell' : undefined}><LoadingIndicator label={`Loading ${label.toLowerCase()}…`} /></span>)}
      <span role="cell"><RecordLink disabled aria-label="View exercise" /></span>
    </div>}
    {items.map(item => {
      const open = () => onNavigate(`exercises/${item.id}`)
      return <RecordRow recordId={item.id} className="library-grid library-row" role="row" key={item.id} onOpen={open}>
        <span role="cell"><strong>{item.name}</strong><small>{item.category}</small></span>
        <span role="cell" className="library-extra-cell">{item.category}</span>
        <span role="cell" className="library-extra-cell library-media-cell">{mediaLabel(item.media?.type ?? item.mediaType)}</span>
        <span role="cell"><StatusBadge tone={item.status === 'active' ? 'green' : 'neutral'}>{item.status === 'active' ? 'Active' : 'Inactive'}</StatusBadge></span>
        <span role="cell"><RecordLink aria-label={`View exercise ${item.name}`} onClick={open} /></span>
      </RecordRow>
    })}
  </div>
}
