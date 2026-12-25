import { useContext } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import useResourcePage from '../../hooks/useResourcePage.js'
import { catalogueKey, catalogueQuery } from '../../services/apiPortalCatalogue.js'

/** A page is only a page: retain the exact selected template separately from search results. */
export default function usePackageChoices(selectedId, fallback) {
  const portal = useContext(PortalData)
  const read = portal?.snapshot?.capabilities?.readCaching ? portal.services?.readCataloguePage : undefined
  const revision = portal?.snapshot?.serverAt
  const page = useResourcePage({ resource: 'packages', selection: true, status: 'active', query: '' }, '', read, revision, catalogueQuery, catalogueKey, 0, false, null, 'packageOptions')
  const visible = page?.items.find(item => item.id === selectedId)
  const detail = useResourcePage({ resource: 'packages', subject: selectedId }, selectedId, selectedId && !visible ? read : undefined, revision, catalogueQuery, catalogueKey, 0, false, null, 'packageSelection')
  if (!read) return { items: fallback }
  const selected = visible ?? detail?.items[0]
  const items = [...(page?.items ?? []), ...(selected && !visible ? [selected] : [])]
  // A failed exact lookup must leave the loaded alternatives available.
  const checkingSelection = selectedId && !selected && detail?.pending && !detail.error
  const failed = page?.error ? page : detail?.error ? detail : null
  return { items, remote: { ...page, error: failed?.error, retry: failed?.retry ?? page?.retry },
    defaultId: !selectedId ? page?.items[0]?.id : null, pending: Boolean(page?.pending || checkingSelection) }
}
