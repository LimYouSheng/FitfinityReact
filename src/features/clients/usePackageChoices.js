import { pageRecovery } from '../../hooks/pageRecovery.js'
import { useContext, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import useResourcePage from '../../hooks/useResourcePage.js'
import { catalogueKey, catalogueQuery } from '../../services/apiPortalCatalogue.js'

/** A page is only a page: retain the exact selected template separately from search results. */
export default function usePackageChoices(selectedId, fallback) {
  const portal = useContext(PortalData)
  const read = portal?.snapshot?.capabilities?.readCaching ? portal.services?.readCataloguePage : undefined
  const revision = portal?.snapshot?.serverAt
  const page = useResourcePage({ resource: 'packages', selection: true, status: 'active', query: '' }, '', read, revision, catalogueQuery, catalogueKey, 0, true, null, 'packageOptions')
  const visible = page?.items.find(item => item.id === selectedId)
  const detail = useResourcePage({ resource: 'packages', subject: selectedId }, selectedId, selectedId && !visible ? read : undefined, revision, catalogueQuery, catalogueKey, 0, true, null, 'packageSelection')
  const [reviewed, setReviewed] = useState(null)
  const { user, sessionGeneration } = portal?.snapshot ?? {}
  const scope = JSON.stringify([user?.id, user?.role, sessionGeneration, selectedId])
  const checkingSelection = detail?.pending && !detail.error
  const checking = visible ? page.authorityPending : detail?.authorityPending || checkingSelection
  // An exact lookup can still hold the offer from before a newer list read.
  // Keep the reviewed terms and match while it checks the same selection.
  const retained = reviewed?.scope === scope ? reviewed.item : null
  const selected = visible ?? (checking && retained ? retained : detail?.items[0])
  if (selected && (!retained || selected.version !== retained.version)) setReviewed({ scope, item: selected })
  if (!selected && reviewed) setReviewed(null)
  if (!read) return { items: fallback }
  const items = [...(page?.items ?? []), ...(selected && !visible ? [selected] : [])]
  // A failed exact lookup must leave the loaded alternatives available.
  const failed = pageRecovery(page, detail)
  return { items, checking, remote: { ...page, error: failed?.error, retry: failed?.retry ?? page?.retry },
    defaultId: !selectedId ? page?.items[0]?.id : null, pending: Boolean(page?.pending || checkingSelection) }
}
