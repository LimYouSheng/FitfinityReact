import useResourcePage from './useResourcePage.js'
import { directoryPageKey, directoryQuery } from '../services/apiPortalDirectory.js'

export default function useDirectoryPage(filters, resetKey, readPage, revision) {
  return useResourcePage(filters, resetKey, readPage, revision, directoryQuery, directoryPageKey)
}
