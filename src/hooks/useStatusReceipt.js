import { useContext, useEffect, useEffectEvent } from 'react'
import { ConfirmationChecking } from './useDialogReturn.js'
import { PortalData } from './usePortalData.js'
import { useNotifications } from '../components/NotificationProvider.jsx'

// A refresh can remove the original status button while its reply is unknown.
// The new status is a reason to read the receipt, never proof of this save.
export default function useStatusReceipt(kind, record, original, release) {
  const portal = useContext(PortalData)
  const { notify } = useNotifications()
  const checking = useContext(ConfirmationChecking)
  const revision = portal?.snapshot?.serverAt
  const recover = portal?.services?.recoverProfileSaves
  const status = original?.body ? { deactivate: 'inactive', reactivate: 'active' }[original.body.operation] : original?.draft.status
  // Packages only consult the exact result already verified by idle recovery.
  // A later revision may have changed status again after a save or edit.
  const waiting = Boolean(original && record?.id === original.id &&
    (kind === 'packages' || record.status === status) && record.version > (original.body ?? original).expectedVersion)
  const settle = useEffectEvent(() => {
    release()
    // The idle profile recovery owns the package success banner.
    if (kind !== 'packages') notify({ message: 'Previous save confirmed.' })
  })
  const check = useEffectEvent(() => recover({ kind, statusChange: original }))
  useEffect(() => {
    if (!waiting || !recover || checking) return
    let current = true
    check().then(result => {
      if (current && result.recovered) settle()
    }).catch(() => { /* The next authorised return may settle the same receipt. */ })
    return () => { current = false }
  }, [waiting, recover, checking, revision, kind, record?.id])
  return waiting
}
