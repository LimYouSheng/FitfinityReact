import { useContext, useId, useLayoutEffect, useState } from 'react'
import { ConfirmationChecking, ConfirmationRefreshing, TrackConfirmationCheck, TrackSubmission } from '../hooks/useDialogReturn.js'
import BusyLabel, { ConfirmingWrite } from './BusyLabel.jsx'
import ControlIcon from './ControlIcon.jsx'
import ModalPortal, { useBackdropDismiss } from './ModalPortal.jsx'

// Preserve the full accessible action name when the visible label is shorter.
const compactLabels = {
  'Review Reassignment': 'Review',
  'Request Verification': 'Send Request',
}

// The current record can finish checking after the portal itself is ready.
// Local scopes must never re-enable an action while a parent is still checking.
export function ConfirmationCheckScope({ pending, children }) {
  const checking = useContext(ConfirmationChecking)
  return <ConfirmationChecking value={checking || Boolean(pending)}>{children}</ConfirmationChecking>
}

// Creation drafts have one exit control. Field pickers and step navigation
// can consume Escape or Back without also requesting a discard.
export function CreationDialog(props) {
  return <ConfirmDialog hideConfirm cancelLabel={null} {...props} explicitClose creation />
}

export default function ConfirmDialog(props) {
  const refreshing = useContext(ConfirmationRefreshing)
  const [pending, setPending] = useState(null)
  // Release the editor so that its read can start, but retain the exact preview
  // while that read is outstanding. Never resurrect an idle or cancelled dialog.
  if (props.open && props.busyLabel && !pending) setPending(props)
  if (pending && (props.open ? !props.busyLabel : !refreshing)) setPending(null)
  if (!props.open && refreshing && pending) return <DialogContents {...pending} cancelDisabled />
  return <DialogContents {...props} />
}

function DialogContents({
  open,
  title,
  children,
  confirmLabel = 'Confirm',
  confirmDescription,
  confirmIcon = null,
  busyLabel,
  busyTextOnly = false,
  preparingLabel,
  cancelLabel = 'Cancel',
  secondaryAction, formStatus, headerActions, progress: formProgress, draftAction,
  danger = false,
  deactivation = false,
  blocking = false,
  confirmDisabled = false,
  cancelDisabled = false,
  confirmForm,
  hideConfirm = false,
  explicitClose = false,
  creation = false,
  onConfirm,
  onCancel,
  className = '',
  onKeyDown,
}) {
  const descriptionId = useId()
  const track = useContext(TrackSubmission)
  const submitting = Boolean(open && busyLabel)
  useLayoutEffect(() => {
    if (submitting) return track?.()
  }, [submitting, track])
  const checks = useContext(TrackConfirmationCheck)
  useLayoutEffect(() => {
    if (open && !hideConfirm && !submitting) return checks?.register(descriptionId)
  }, [checks, descriptionId, open, hideConfirm, submitting])
  const checking = Boolean(useContext(ConfirmationChecking))
  const background = useContext(ConfirmingWrite)
  const progress = !background && (busyLabel || preparingLabel)
  const label = deactivation ? 'Deactivate' : compactLabels[confirmLabel] ?? confirmLabel
  const dismiss = useBackdropDismiss(explicitClose || cancelDisabled || busyLabel ? null : onCancel)
  if (!open) return null

  return (
    <ModalPortal blocking={blocking} committing={Boolean(busyLabel)}>
      <div className="modal-backdrop" role="presentation" data-submitting={submitting || undefined} data-explicit-close={explicitClose ? (creation ? 'creation' : 'editor') : undefined} {...dismiss}>
        <section className={`modal-card${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-label={title} onKeyDown={onKeyDown}>
          <div className="modal-head">
            {formStatus ? <div className="assessment-heading"><h2>{title}</h2>{formStatus}</div> : <h2>{title}</h2>}{headerActions}
            <button type="button" className="icon-button" aria-label="Close dialog" disabled={cancelDisabled || Boolean(busyLabel)} onClick={onCancel}><ControlIcon name="close" /></button>
          </div>
          {formProgress}<div className="modal-body">{children}</div>
          {(cancelLabel || !hideConfirm) && (
            <div className="modal-actions"><div className="modal-action-group">
              {secondaryAction}
              {confirmDescription && <span id={descriptionId} className="visually-hidden">{confirmDescription}</span>}
              {cancelLabel && <button data-action-size="confirmation" type="button" className="secondary-button" disabled={cancelDisabled || Boolean(busyLabel)} onClick={onCancel}>{cancelLabel}</button>}
              {draftAction}
              {!hideConfirm && (
                <button data-action-size="confirmation"
                  type={confirmForm ? 'submit' : 'button'}
                  form={confirmForm}
                  className={danger || deactivation ? 'danger-button' : 'primary-button'}
                  disabled={checking || confirmDisabled || Boolean(busyLabel || preparingLabel)}
                  onClick={onConfirm}
                  aria-describedby={confirmDescription ? descriptionId : undefined} aria-busy={Boolean(busyLabel || preparingLabel)} aria-label={confirmDescription ? confirmLabel : progress || confirmLabel}
                >
                  {confirmDescription ? <span className="confirmation-label">{label}{progress && <BusyLabel />}</span>
                    : <>
                      <span className="dialog-action-label" aria-hidden={progress ? true : undefined}>{confirmIcon}{label}</span>
                      {progress && <span className="dialog-action-progress">
                        {busyTextOnly ? <span role="status">{progress}</span> : <BusyLabel>{progress}</BusyLabel>}
                      </span>}
                    </>}
                </button>
              )}
            </div></div>
          )}
        </section>
      </div>
    </ModalPortal>
  )
}
