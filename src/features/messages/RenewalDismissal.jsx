import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useRef, useState } from 'react'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'

export default function RenewalDismissal({ message, onDismiss, disabled = false }) {
  const confirm = useActionConfirmation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false), mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const remove = async event => {
    event.stopPropagation()
    if (locked.current || disabled) return
    locked.current = true; setError('')
    try {
      await confirm({ busyLabel: 'Deleting', title: 'Delete renewal follow-up?', confirmLabel: 'Delete',
        message: `Remove ${message.title.replace(/^Renewal follow-up(?: ·|:)\s*/i, '')} from the renewal list without affecting the package.` }, async () => {
        if (mounted.current) { setBusy(true); await onDismiss(message.id) }
      })
    } catch (failure) { if (mounted.current) setError(failure.message || 'Could not delete this follow-up. Try again.') }
    finally { locked.current = false; if (mounted.current) setBusy(false) }
  }
  return <div className="renewal-remove-action">
    <button data-action-size="message" type="button" className="secondary-button small" aria-label={`Delete ${message.title} from renewals`} disabled={busy || disabled} onClick={remove} aria-busy={busy}>{busy ? <BusyLabel>Delete</BusyLabel> : 'Delete'}</button>
    {error && <FailureFeedback error={error} />}
  </div>
}
