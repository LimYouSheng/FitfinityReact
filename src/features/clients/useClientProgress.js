import useResourcePage from '../../hooks/useResourcePage.js'
import { clientProgressKey, clientProgressQuery } from '../../services/apiSessionOutcomes.js'

/** Only the visible Progress tab owns this private, scoped read. */
export default function useClientProgress(id, enabled, services, generation, revision) {
  const page = useResourcePage({ id }, `${generation}/${id}`, enabled ? services?.readClientProgress : null,
    revision, clientProgressQuery, clientProgressKey)
  return { exercises: page?.exercises, completedByPackage: page?.completedByPackage,
    loading: Boolean(enabled && page?.pending), error: page?.error, retry: page?.retry }
}
