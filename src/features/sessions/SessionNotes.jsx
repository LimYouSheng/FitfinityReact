import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import SavingLabel from '../../components/SavingLabel.jsx'
import { useEffect, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'

export default function SessionNotes({ loading = false, outcome, displayedSummary, activeEditor, setActiveEditor, saving, setSaving, setDetailsError, canEditNotes, canEditSummary = canEditNotes, summaryUncertain = false, canEditOutcome = canEditNotes, outcomeUncertain = false, onSaveOutcome, onSaveClientSummary }) {
  const confirmAction = useActionConfirmation()
  const [outcomeDraft, setOutcomeDraft] = useState(outcome)
  const [summaryDraft, setSummaryDraft] = useState(displayedSummary)

  useEffect(() => {
    if (!activeEditor) {
      setOutcomeDraft(outcome)
      setSummaryDraft(displayedSummary)
    }
  }, [activeEditor, displayedSummary, outcome])

  const cancel = () => { setDetailsError(''); setActiveEditor(null) }
  const beginOutcome = () => {
    if (saving) return
    setDetailsError(''); setActiveEditor('outcome')
    setOutcomeDraft(outcome)
  }
  const saveOutcome = async () => {
    const commit = async () => {
      setSaving(true)
      try {
        await onSaveOutcome(outcomeDraft)
        setDetailsError('')
        setActiveEditor(null)
      } catch (failure) {
        setDetailsError(failure.message || 'Could not complete this action. Try again.')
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
    setDetailsError(''); setActiveEditor('summary')
    setSummaryDraft(displayedSummary)
  }
  const saveSummary = async () => {
    const commit = async () => {
      setSaving(true)
      try {
        await onSaveClientSummary(summaryDraft)
        setDetailsError('')
        setActiveEditor(null)
      } catch (failure) {
        setDetailsError(failure.message || 'Could not complete this action. Try again.')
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
                  <button data-action-size="form" type="button" className="text-action muted-action" disabled={saving || outcomeUncertain} onClick={cancel}>Cancel</button>
                  <button data-action-size="form" type="button" className="text-action" disabled={saving} onClick={saveOutcome} aria-label={saving ? 'Saving' : outcomeUncertain ? 'Check original notes' : 'Save'}>{saving ? <SavingLabel /> : outcomeUncertain ? "Check" : 'Save'}</button>
                </div>
              ) : canEditOutcome && (
                <button data-action-size="edit" type="button" className="text-action" disabled={Boolean(activeEditor) || saving} onClick={beginOutcome}>Edit</button>
              )}
            </div>

            {activeEditor === 'outcome' ? (
              <div className="session-outcome-editor">
                <textarea aria-label="Personal notes" autoComplete="off" rows="3" disabled={saving || outcomeUncertain}
                  value={outcomeDraft.trainerComments} onChange={event => setOutcomeDraft(current => ({ ...current, trainerComments: event.target.value }))} />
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
                  <button data-action-size="form" type="button" className="text-action muted-action" disabled={saving || summaryUncertain} onClick={cancel}>Cancel</button>
                  <button data-action-size="form" type="button" className="text-action" disabled={saving || !summaryDraft.trim()} onClick={saveSummary} aria-label={summaryUncertain ? 'Check original summary' : saving ? 'Saving' : 'Save'}>{summaryUncertain ? "Check" : saving ? <SavingLabel /> : 'Save'}</button>
                </div>
              ) : canEditSummary && (
                <button data-action-size="edit" type="button" className="text-action" disabled={loading || Boolean(activeEditor)} onClick={beginSummary}>Edit</button>
              )}
            </div>

            {activeEditor === 'summary' ? (
              <div className="client-summary-editor">
                <textarea autoComplete="off" aria-label="Client-facing summary" rows="8" disabled={saving || summaryUncertain} value={summaryDraft} onChange={event => setSummaryDraft(event.target.value)} />
              </div>
            ) : (
              <div className="client-summary-copy">{loading ? <LoadingIndicator label="Loading client summary…" /> : displayedSummary}</div>
            )}

          </Panel>

    </>
  )
}
