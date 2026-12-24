import { useContext, useId, useState } from 'react'
import { ConfirmationRefreshing } from '../hooks/useDialogReturn.js'
import BusyLabel from './BusyLabel.jsx'
import ControlIcon from './ControlIcon.jsx'
import ModalPortal, { useBackdropDismiss } from './ModalPortal.jsx'

// Keep confirmation controls compact without losing their full accessible action names.
const compactLabels = {
  'Request Verification': 'Send Request',
  'Check Original Import': 'Check Import',
  'Check Original Request': 'Check Request',
  'Check original acknowledgement': 'Check Sign-off',
  'Check original change': 'Check Change',
  'Check original copy': 'Check Copy',
  'Check Account Setup': 'Check Setup',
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
  secondaryAction, formStatus, headerActions, progress, draftAction,
  danger = false,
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
  const dismiss = useBackdropDismiss(explicitClose || cancelDisabled || busyLabel ? null : onCancel)
  if (!open) return null

  return (
    <ModalPortal blocking={blocking} committing={Boolean(busyLabel)}>
      <div className="modal-backdrop" role="presentation" data-explicit-close={explicitClose ? (creation ? 'creation' : 'editor') : undefined} {...dismiss}>
        <section className={`modal-card${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-label={title} onKeyDown={onKeyDown}>
          <div className="modal-head">
            {formStatus ? <div className="assessment-heading"><h2>{title}</h2>{formStatus}</div> : <h2>{title}</h2>}{headerActions}
            <button type="button" className="icon-button" aria-label="Close dialog" disabled={cancelDisabled || Boolean(busyLabel)} onClick={onCancel}><ControlIcon name="close" /></button>
          </div>
          {progress}<div className="modal-body">{children}</div>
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
                  className={danger ? 'danger-button' : 'primary-button'}
                  disabled={confirmDisabled || Boolean(busyLabel || preparingLabel)}
                  onClick={onConfirm}
                  aria-describedby={confirmDescription ? descriptionId : undefined} aria-busy={Boolean(busyLabel)} aria-label={confirmDescription ? confirmLabel : busyLabel || preparingLabel || confirmLabel}
                >
                  {confirmDescription ? <span className="confirmation-label">{confirmLabel}{busyLabel && <BusyLabel />}</span> : busyLabel || preparingLabel ? busyTextOnly ? <span role="status">{busyLabel || preparingLabel}</span> : <BusyLabel>{busyLabel || preparingLabel}</BusyLabel> : <>{confirmIcon}{compactLabels[confirmLabel] ?? confirmLabel}</>}
                </button>
              )}
            </div></div>
          )}
        </section>
      </div>
    </ModalPortal>
  )
}
