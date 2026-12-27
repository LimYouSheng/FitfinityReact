import { validText } from '../../utils/validation.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import SavingLabel from '../../components/SavingLabel.jsx'
import { useState } from 'react'
import Panel from '../../components/Panel.jsx'
import useSessionDecision from './useSessionDecision.js'

export default function SessionNotes({ reviewChanged, loading = false, outcome, displayedSummary, activeEditor, setActiveEditor, saving, setSaving, setDetailsError, canEditNotes, canEditSummary = canEditNotes, summaryRecovery, canEditOutcome = canEditNotes, outcomeRecovery, onSaveOutcome, onBeginSummary, onSaveClientSummary }) {
  const outcomeUncertain = Boolean(outcomeRecovery)
  const summaryUncertain = Boolean(summaryRecovery)
  const confirmAction = useSessionDecision(reviewChanged, setDetailsError)
  // Read mode uses current props. Only an explicit Edit chooses the
  // interrupted or saved value for its draft, even during a refresh.
  const [outcomeDraft, setOutcomeDraft] = useState(outcome)
  const [summaryDraft, setSummaryDraft] = useState(displayedSummary)

  const invalidNotes = activeEditor === 'outcome' && !outcomeUncertain && !validText(outcomeDraft.trainerComments, 20000, { multiline: true })
  const invalidSummary = activeEditor === 'summary' && !summaryUncertain && !validText(summaryDraft, 20000, { required: true, multiline: true })
  const cancel = () => { setDetailsError(''); setActiveEditor(null) }
  const beginOutcome = () => {
    if (saving) return
    setDetailsError(''); setActiveEditor('outcome')
    setOutcomeDraft(outcomeRecovery ?? outcome)
  }
  const saveOutcome = async () => {
    const commit = async () => {
      setSaving(true)
      try {
        await onSaveOutcome(outcomeDraft)
        setDetailsError('')
        setActiveEditor(null)
      } catch (failure) {
        setDetailsError(failure.message || 'Could not complete this action.')
      } finally {
        setSaving(false)
      }
    }
    if (outcomeUncertain) await commit()
    else await confirmAction({
      title: 'Save personal notes?',
      message: 'These notes are for staff and stay out of the client summary.',
      confirmLabel: 'Save Notes',
    }, commit)
  }

  const beginSummary = () => {
    if (saving) return
    onBeginSummary?.()
    setDetailsError(''); setActiveEditor('summary')
    setSummaryDraft(summaryRecovery ?? displayedSummary)
  }
  const saveSummary = async () => {
    const commit = async () => {
      setSaving(true)
      try {
        await onSaveClientSummary(summaryDraft)
        setDetailsError('')
        setActiveEditor(null)
      } catch (failure) {
        setDetailsError(failure.message || 'Could not complete this action.')
      } finally {
        setSaving(false)
      }
    }
    if (summaryUncertain) await commit()
    else await confirmAction({
      title: 'Save client-facing summary?',
      message: 'This will replace the summary prepared for sharing with the client.',
      confirmLabel: 'Save Summary',
    }, commit)
  }


  return (
    <>
          <Panel className={`top-gap session-section session-outcome-panel ${activeEditor === 'outcome' ? 'editing-section' : ''}`}>
            <div className="section-head">
              <h2>Personal Notes</h2>
              {activeEditor === 'outcome' ? (
                <div className="inline-actions">
                  <button data-action-size="form" type="button" className="text-action muted-action" disabled={saving} onClick={cancel}>Cancel</button>
                  <button data-action-size="form" type="button" className="text-action" disabled={saving || invalidNotes} onClick={saveOutcome} aria-label={saving ? 'Saving' : 'Save'}>{saving ? <SavingLabel /> : 'Save'}</button>
                </div>
              ) : canEditOutcome && (
                <button data-action-size="edit" type="button" className="text-action" disabled={Boolean(activeEditor) || saving} onClick={beginOutcome}>Edit</button>
              )}
            </div>

            {activeEditor === 'outcome' ? (
              <div className="session-outcome-editor">
                <textarea aria-label="Personal notes" aria-invalid={invalidNotes} autoComplete="off" rows="3" disabled={saving || outcomeUncertain}
                  value={outcomeDraft.trainerComments} onChange={event => setOutcomeDraft(current => ({ ...current, trainerComments: event.target.value }))} />
                {invalidNotes && <small className="validation-copy" role="alert">Enter personal notes of up to 20,000 characters.</small>}
              </div>
            ) : (
              <div className="session-outcome-list">{loading ? <LoadingIndicator label="Loading personal notes…" /> : outcome.trainerComments || 'No notes yet.'}</div>
            )}
          </Panel>

          <Panel className={`top-gap session-section client-summary-panel ${activeEditor === 'summary' ? 'editing-section' : ''}`}>
            <div className="section-head">
              <h2>Client-Facing Summary</h2>
              {activeEditor === 'summary' ? (
                <div className="inline-actions">
                  <button data-action-size="form" type="button" className="text-action muted-action" disabled={saving} onClick={cancel}>Cancel</button>
                  <button data-action-size="form" type="button" className="text-action" disabled={saving || invalidSummary} onClick={saveSummary} aria-label={saving ? 'Saving' : 'Save'}>{saving ? <SavingLabel /> : 'Save'}</button>
                </div>
              ) : canEditSummary && (
                <button data-action-size="edit" type="button" className="text-action" disabled={loading || Boolean(activeEditor)} onClick={beginSummary}>Edit</button>
              )}
            </div>

            {activeEditor === 'summary' ? (
              <div className="client-summary-editor">
                <textarea autoComplete="off" aria-label="Client-facing summary" aria-invalid={invalidSummary} rows="8" disabled={saving || summaryUncertain} value={summaryDraft} onChange={event => setSummaryDraft(event.target.value)} />
                {invalidSummary && <small className="validation-copy" role="alert">Enter a client-facing summary of up to 20,000 characters.</small>}
              </div>
            ) : (
              <div className="client-summary-copy">{loading ? <LoadingIndicator label="Loading client summary…" /> : displayedSummary}</div>
            )}

          </Panel>

    </>
  )
}
