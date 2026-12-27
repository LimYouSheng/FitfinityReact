import { coverOnly } from '../../app/permissions.js'
import useProfileReaderKey from '../../hooks/useProfileReaderKey.js'
import useReturnAfterCoverLoss from '../../hooks/useReturnAfterCoverLoss.js'
import { useMemo } from 'react'
import usePortalData, { PortalData } from '../../hooks/usePortalData.js'
import useResourcePage from '../../hooks/useResourcePage.js'
import { directoryQuery, directoryPageKey } from '../../services/apiPortalDirectory.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import ClientProfileRoute from './ClientProfileRoute.jsx'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'

/** Resolve the requested Client independently of the currently retained roster page. */
export default function ApiClientProfileEntry({ subject, parts, navigate, openSession }) {
  const portal = usePortalData()
  const { snapshot, services } = portal
  const { activeEdit } = useEditGuard()
  const remote = useResourcePage({ resource: 'clients', subject }, subject, services.readDirectoryPage, snapshot.serverAt, directoryQuery, directoryPageKey, 0, true, null, 'pagination', Boolean(activeEdit))
  const selected = remote.items[0]
  const empty = useMemo(() => ({ id: subject, name: '', people: [], purchases: [], fixedWeeklySchedule: [] }), [subject])
  const scope = remote.scope
  const context = useMemo(() => ({ ...portal, snapshot: {
    ...snapshot,
    data: { ...snapshot.data,
      clients: selected ? [...snapshot.data.clients.filter(row => row.id !== subject), selected] : snapshot.data.clients,
      trainers: remote.directory?.data.trainers ?? snapshot.data.trainers,
    },
    capabilities: scope ? { ...snapshot.capabilities,
      clientPersonalWrites: snapshot.capabilities.clientPersonalWrites && scope.personalWrite,
      clientNoteWrites: snapshot.capabilities.clientNoteWrites && scope.coachingNotes,
    } : snapshot.capabilities,
  } }), [portal, snapshot, selected, subject, scope, remote.directory])
  // A separate purchase can start during cover without changing who may edit.
  // Only a cover-only boundary, different people or a new reader replaces the editor.
  const reader = useProfileReaderKey(snapshot, subject, selected && [
    coverOnly(snapshot.user, selected), selected.people?.map(person => person.id),
  ])
  const denied = useReturnAfterCoverLoss(subject, scope?.temporaryCover, remote.error, navigate, selected && 'clients')
  if (denied) return <p>This client is unavailable for your account.</p>
  return <PortalData value={context}>
    {remote.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
    <ClientProfileRoute revalidate={remote.revalidateProfile} key={reader} selectedClient={selected ?? empty} progressAuthorized={scope ? scope.coachingNotes : true} loading={!selected} authorityPending={remote.authorityPending} parts={parts} navigate={navigate} openSession={openSession} />
  </PortalData>
}
