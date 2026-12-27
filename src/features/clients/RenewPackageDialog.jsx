import { refusedEdit, rejectedReview } from '../../app/rejectedReview.js'
import { useCreationReturn } from '../../hooks/useCreationReturn.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useState } from 'react'
import { renewalMatchBody } from '../../services/apiClientRenewal.js'
import { CreationDialog } from '../../components/ConfirmDialog.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import { packageDraftForClient } from '../../app/packageRenewal.js'
import ClientOnboardingForm from './ClientOnboardingForm.jsx'

export default function RenewPackageDialog({ editable = true, saveDisabled = false, client, clients = [], trainers, sessions, packages, policy, today, onSave, onClose, renewalWorkflow }) {
  const creationReturn = useCreationReturn()
  const { guardNavigation } = useEditGuard()
  const [initial, setInitial] = useState(() => renewalWorkflow ? null : packageDraftForClient(client, sessions, packages, today))
  const [submitted, setSubmitted] = useState(null)
  const [readReview] = useState(() => renewalWorkflow?.review)
  const [source] = useState(() => ({ client, sessions, packages }))
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!readReview) return
    let current = true
    readReview().then(reviewed => {
      if (!current) return
      if (reviewed.pending) {
        setSubmitted(reviewed.pending)
        setInitial(reviewed.pending)
        return
      }
      const grouped = new Map()
      for (const block of reviewed.clientPreferences) {
        const key = `${block.from}/${block.to}`
        if (!grouped.has(key)) grouped.set(key, { id: `saved-preference-${grouped.size + 1}`, days: [], from: block.from, to: block.to })
        for (const day of block.days) if (!grouped.get(key).days.includes(day)) grouped.get(key).days.push(day)
      }
      const saved = { ...source.client, name: reviewed.name, trainerId: reviewed.trainerId,
        package: { ...source.client.package, ...reviewed.package }, fixedWeeklySchedule: reviewed.fixedWeeklySchedule, clientPreferences: [...grouped.values()] }
      const draft = packageDraftForClient(saved, source.sessions, source.packages, today, reviewed.minimumStartDate)
      if (current) { setInitial({ ...draft, packageId: reviewed.package?.templateId ?? draft.packageId, minimumStartDate: reviewed.minimumStartDate, renewalExpected: reviewed.expected, expectedVersion: reviewed.version }); setError('') }
    }).catch(error => { if (current) setError(error.message) })
    return () => { current = false }
  }, [readReview, attempt, source, today])
  const [saving, setSaving] = useState(false)
  const cancel = () => { if (!saving) guardNavigation(onClose) }
  return <CreationDialog open className="add-purchase" title={`Add Package · ${client.name}`} onCancel={cancel}>
    {!initial && error && <FailureFeedback error={error} onRecover={() => { setError(''); setAttempt(value => value + 1) }} reading retained />}
    {<ClientOnboardingForm editable={editable} onStalePackage={renewalWorkflow && initial ? onClose : undefined} submittedPackage={submitted} saveDisabled={saveDisabled} key={initial ? 'reviewed' : 'loading'} loading={!initial} today={today} packageDraft={initial ?? packageDraftForClient(client, sessions, packages, today)} previewMatches={renewalWorkflow?.preview} matchBody={renewalWorkflow ? renewalMatchBody : undefined} packages={packages} policy={policy} trainers={trainers} sessions={sessions} clients={clients}
      onCancel={cancel} onCreated={(_id, result) => {
        onClose()
        if (!result.presented) creationReturn?.reveal('purchase', { id: result.purchaseId })
      }} onCreate={async (draft, retryOnly) => {
        setSaving(true)
        try {
          const result = retryOnly ? await onSave(draft, true) : await onSave(draft)
          return result ?? { id: client.id }
        } catch (error) {
          if (refusedEdit(error) || rejectedReview(error)) onClose()
          throw error
        } finally { setSaving(false) }
      }} />}
  </CreationDialog>
}
