import usePageState from '../../hooks/usePageState.js'
import StatusBadge from '../../components/StatusBadge.jsx'
import { payReady } from '../../app/remuneration.js'

export function PayStatus({ record, approved = record.status === 'Approved' }) {
  const ready = payReady(record)
  return <StatusBadge className="remuneration-status" tone={approved || ready ? 'green' : 'amber'}>
    {approved ? 'Approved' : ready ? 'Ready' : 'Not ready'}
  </StatusBadge>
}

function Group({ scope, label, records, total, children, loading }) {
  const [open, setOpen] = usePageState(`payGroup.${scope}.${label}`, false)
  return <>
    <button className="list-heading pay-group" type="button" aria-label={`${label} ${loading ? '…' : records.length + ' / ' + total}`} disabled={loading} aria-expanded={open} onClick={() => setOpen(!open)}>
      {label}<span>{loading ? '…' : `${records.length} / ${total}`}</span>
      <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6"><path d={open ? 'M5 13 L10 8 L15 13' : 'M5 8 L10 13 L15 8'} /></svg>
    </button>
    {open && (records.length ? children(records) : <p className="empty">No records in this group.</p>)}
  </>
}

export default function PayGroups({ scope = 'review', records = [], trainers = false, children, loading = false }) {
  const done = trainers ? payReady : row => row.status === 'completed'
  return <>
    <Group scope={scope} loading={loading} label={trainers ? 'Not ready' : 'Not completed'} records={records.filter(row => !done(row))} total={records.length}>{children}</Group>
    <Group scope={scope} loading={loading} label={trainers ? 'Ready' : 'Completed'} records={records.filter(done)} total={records.length}>{children}</Group>
  </>
}
