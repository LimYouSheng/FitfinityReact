import { validCurrentPassword, validNewPassword } from '../../app/staffAuthentication.js'
import BusyLabel from '../../components/BusyLabel.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useRef, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useNotifications } from '../../components/NotificationProvider.jsx'

export default function ChangePasswordPage({ policy, onSave, onBack, signOutAfterChange = true }) {
  const [draft, setDraft] = useState({ currentPassword: '', newPassword: '', confirmation: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const { setActiveEdit } = useEditGuard()
  const confirm = useActionConfirmation()
  const { notify } = useNotifications()
  const requirements = `The new password must contain ${policy.minimumLength}–${policy.maximumLength} characters${policy.spacesAllowed === false ? ' without whitespace' : ''}, differ from your current password and match the confirmation.`
  const showRequirements = () => notify({ tone: 'info', message: requirements })
  const dirty = Object.values(draft).some(Boolean)
  useEffect(() => { setActiveEdit(dirty ? 'Change password' : null); return () => setActiveEdit(null) }, [dirty, setActiveEdit])
  const submit = async event => {
    event.preventDefault()
    if (pending.current) return
    setError('')
    if (!draft.currentPassword) { notify({ tone: 'error', message: 'Enter your current password.' }); return }
    if (!validCurrentPassword(draft.currentPassword)) { setError('Enter your current password using up to 256 characters.'); return }
    if (!validNewPassword(draft.newPassword, policy)) {
      setError(`Use ${policy.minimumLength}–${policy.maximumLength} characters${policy.spacesAllowed === false ? ' without whitespace' : ''} for the new password.`)
      return
    }
    if (draft.newPassword !== draft.confirmation) { notify({ tone: 'error', message: 'The new passwords do not match.' }); return }
    if (draft.newPassword === draft.currentPassword) { notify({ tone: 'error', message: 'Choose a different new password.' }); return }
    pending.current = true; setError('')
    try {
      await confirm({ title: 'Change password?', message: signOutAfterChange ? 'The new password takes effect immediately and signs out all sessions.' : 'The new password takes effect immediately.', confirmLabel: 'Change Password' }, async () => {
        setBusy(true)
        await onSave(draft)
        setDraft({ currentPassword: '', newPassword: '', confirmation: '' }); setActiveEdit(null)
      })
    } catch (failure) { setError(failure.message || 'Unable to change the password. Try again.') }
    finally { pending.current = false; setBusy(false) }
  }
  return <>
    <div className="page-head"><h1>Change Password</h1></div>
    <Panel className={`account-editor-panel${dirty ? ' editing-section' : ''}`}><form autoComplete="off" className="account-form" onSubmit={submit} noValidate>
      <fieldset disabled={busy}>{[['currentPassword', 'Current password'], ['newPassword', 'New password'], ['confirmation', 'Confirm new password']].map(([key, label]) => <label key={key}>{label}
        <span className="password-input-wrap">
          <input autoComplete="off" aria-label={label} type="password" required value={draft[key]} onChange={event => { setDraft(value => ({ ...value, [key]: event.target.value })); setError('') }} />
          {key === 'newPassword' && <button type="button" className="password-rules-info" disabled={busy} onClick={showRequirements} aria-label="Password requirements" title="Password requirements">
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="12" cy="12" r="9" /><path d="M12 10v7M12 6.5v1.5" /></svg>
          </button>}
        </span>
      </label>)}</fieldset>
      {error && <FailureFeedback error={error} />}
      <div className="inline-actions"><button data-action-size="form" type="button" className="secondary-button" disabled={busy} onClick={onBack}>Cancel</button><button data-action-size="form" type="submit" className="primary-button" disabled={busy} aria-label="Save Password" aria-busy={busy}>{busy ? <BusyLabel>Save</BusyLabel> : 'Save'}</button></div>
    </form></Panel>
  </>
}
