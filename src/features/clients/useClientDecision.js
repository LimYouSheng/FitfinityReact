import { useActionConfirmation } from '../../components/ActionConfirmationProvider.jsx'
import { useAccessNotice } from '../../components/NotificationProvider.jsx'
import { createContext, useContext, useEffectEvent, useLayoutEffect, useState } from 'react'
import { clientPackages } from '../../app/purchaseLookup.js'
import { unsavedEdits } from '../../app/rejectedReview.js'

// The editor holds its original profile and notes. Decisions also need the
// latest directory read, even while that editor deliberately retains its draft.
export const ClientReview = createContext(null)
// A pending file operation needs the same profile snapshot as its eventual
// review, without marking the worksheet as edited or blocking navigation.
export const ClientFileActivity = createContext(null)

export function useCheckedClient() {
  return useContext(ClientReview)
}

// A real version change ends a visible, unsubmitted review. Permission
// loss, cancellation and the original submitted receipt have their own paths.
export function useClientConfirmation(owner, revision, editable, paused, onRetired) {
  const key = version => JSON.stringify([owner, version, editable])
  const confirm = useActionConfirmation(key(revision), paused, {
    revision, onRetired, message: editable ? unsavedEdits('The client changed') : undefined,
  })
  return ({ comparisonRevision, ...options }, action) => confirm(comparisonRevision == null
    ? options : { ...options, comparisonKey: key(comparisonRevision) }, action)
}

function purchaseVersions(client) {
  return client ? JSON.stringify(clientPackages(client).map(row => [row.id, row.version, row.status]).sort()) : null
}

export function useClientDecision(review, submitted, close) {
  // A change to the underlying record retires a pending review. An edit-only
  // change leaves the existing decision to the API for this same reader.
  const client = useCheckedClient()
  // Reactivation and renewal include every purchase in the server review,
  // even though only the affected IDs are exposed to the editor.
  const versions = review && (review.purchaseIds || review.renewalExpected) ? purchaseVersions(client) : null
  const [baseline, setBaseline] = useState(null)
  if (!versions && baseline) setBaseline(null)
  if (versions && !baseline) setBaseline(versions)
  const purchases = client && review ? clientPackages(client) : []
  const stale = client && review && !submitted && (
    client.version > (review.clientVersion ?? review.version ?? review.expectedVersion) ||
    (versions && baseline && versions !== baseline) ||
    (review.purchases && Object.hasOwn(review, 'trainerId') && review.purchases.length !== purchases.length) ||
    review.purchases?.some(row => !purchases.some(item =>
      item.id === row.id && !(item.version > row.version) && (!row.status || item.status === row.status))) ||
    (review.purchaseId && !purchases.some(item => item.id === review.purchaseId && !(item.version > review.purchaseVersion)))
  )
  useObsoleteDecision(stale, close)
}

export function useChangedPerson(person) {
  const checked = useCheckedClient()
  return checked?.people?.some(row => row.id === person.id && row.version > person.version)
}

export function useObsoleteDecision(stale, close, message = unsavedEdits('The client changed')) {
  const notify = useAccessNotice()
  const retire = useEffectEvent(() => {
    close()
    notify?.({ tone: 'error', message })
  })
  useLayoutEffect(() => { if (stale) retire() }, [stale])
}
