import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import SavingLabel from '../../components/SavingLabel.jsx'
import { useEffect, useState } from 'react'
import Panel from '../../components/Panel.jsx'
import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { sessionDurationMinutes } from '../../app/sessionRules.js'

export default function SessionNotes({ loading = false, session, outcome, displayedSummary, activeEditor, setActiveEditor, saving, setSaving, setDetailsError, canEditNotes, canEditSummary = canEditNotes, summaryUncertain = false, onBeginSummary, canEditOutcome = canEditNotes, outcomeUncertain = false, onBeginOutcome, onSaveOutcome, onSaveClientSummary }) {
  const confirmAction = useActionConfirmation()
  const [outcomeDraft, setOutcomeDraft] = useState(outcome)
  const [summaryDraft, setSummaryDraft] = useState(displayedSummary)

  useEffect(() => {
    if (!activeEditor) {
      setOutcomeDraft(outcome)
      setSummaryDraft(displayedSummary)
    }
  }, [activeEditor, displayedSummary, outcome])

  const beginOutcome = async () => {
    if (saving) return
    setSaving(true); setDetailsError(''); setActiveEditor('outcome')
    try { if (onBeginOutcome) setOutcomeDraft(await onBeginOutcome()) }
    catch (error) { setDetailsError(error.message); setActiveEditor(null) }
    finally { setSaving(false) }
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
      title: 'Save session outcome?',
      message: 'This will save trainer comments and keep recorded exercise results unchanged. Duration follows the session booking.',
      confirmLabel: 'Save Outcome',
    }, commit)
  }

  const beginSummary = async () => {
    if (saving) return
    setSaving(true); setDetailsError(''); setActiveEditor('summary')
    try {
      if (onBeginSummary) {
        const draft = await onBeginSummary()
        setSummaryDraft(draft || displayedSummary)
      }
    } catch (error) { setDetailsError(error.message); setActiveEditor(null) }
    finally { setSaving(false) }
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
          <Panel className={`top-gap session-outcome-panel ${activeEditor === 'outcome' ? 'editing-section' : ''}`}>
            <div className="section-head">
              <h2>Session Outcome</h2>
              {activeEditor === 'outcome' ? (
                <div className="inline-actions">
                  <button data-action-size="form" type="button" className="text-action muted-action" disabled={saving || outcomeUncertain} onClick={() => setActiveEditor(null)}>Cancel</button>
                  <button data-action-size="form" type="button" className="text-action" disabled={saving} onClick={saveOutcome} aria-label={saving ? 'Saving' : outcomeUncertain ? 'Check original outcome' : 'Save'}>{saving ? <SavingLabel /> : outcomeUncertain ? "Check" : 'Save'}</button>
                </div>
              ) : canEditOutcome && (
                <button data-action-size="edit" type="button" className="text-action" disabled={Boolean(activeEditor) || saving} onClick={beginOutcome}>Edit</button>
              )}
            </div>

            {activeEditor === 'outcome' ? (
              <div className="session-outcome-editor">
                <label>
                  Duration (minutes)
                  <input autoComplete="off" type="number" readOnly value={sessionDurationMinutes(session)} />
                </label>
                <label>
                  Trainer comments
                  <textarea autoComplete="off" rows="3" disabled={saving || outcomeUncertain} value={outcomeDraft.trainerComments} onChange={event => setOutcomeDraft(current => ({ ...current, trainerComments: event.target.value }))} />
                </label>

              </div>
            ) : (
              <dl className="session-outcome-list">
                <div><dt>Duration</dt><dd>{loading ? <LoadingIndicator label="Loading duration…" /> : `${outcome.durationMinutes} minutes`}</dd></div>
                <div><dt>Trainer comments</dt><dd>{loading ? <LoadingIndicator label="Loading trainer comments…" /> : outcome.trainerComments || 'No comments yet.'}</dd></div>
                {(session.exerciseResults ?? []).map(result => <div key={result.id}><dt>{result.name}</dt><dd>{result.loadKg} kg · {result.reps} reps · {result.sets} sets</dd></div>)}
              </dl>
            )}
          </Panel>

          <Panel className={`top-gap client-summary-panel ${activeEditor === 'summary' ? 'editing-section' : ''}`}>
            <div className="section-head">
              <h2>Client-Facing Summary</h2>
              {activeEditor === 'summary' ? (
                <div className="inline-actions">
                  <button data-action-size="form" type="button" className="text-action muted-action" disabled={saving || summaryUncertain} onClick={() => setActiveEditor(null)}>Cancel</button>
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
