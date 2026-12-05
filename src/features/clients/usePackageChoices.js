import { useContext, useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import useResourcePage from '../../hooks/useResourcePage.js'
import { catalogueKey, catalogueQuery } from '../../services/apiPortalCatalogue.js'

/** A page is only a page: retain the exact selected template separately from search results. */
export default function usePackageChoices(selectedId, fallback) {
  const portal = useContext(PortalData)
  const read = portal?.snapshot?.capabilities?.readCaching ? portal.services?.readCataloguePage : undefined
  const [search, setSearch] = useState('')
  const revision = portal?.snapshot?.serverAt
  const page = useResourcePage({ resource: 'packages', selection: true, status: 'active', query: search }, search, read, revision, catalogueQuery, catalogueKey, 0, false, null, 'packageOptions')
  const visible = page?.items.find(item => item.id === selectedId)
  const detail = useResourcePage({ resource: 'packages', subject: selectedId }, selectedId, selectedId && !visible ? read : undefined, revision, catalogueQuery, catalogueKey, 0, false, null, 'packageSelection')
  if (!read) return { items: fallback }
  const selected = visible ?? detail?.items[0]
  const items = [...(page?.items ?? []), ...(selected && !visible ? [selected] : [])]
  return { items, remote: { ...page, search, setSearch, error: page?.error ?? detail?.error }, defaultId: !selectedId && !search ? page?.items[0]?.id : null, pending: Boolean(page?.pending || (selectedId && !selected && detail?.pending)) }
}
