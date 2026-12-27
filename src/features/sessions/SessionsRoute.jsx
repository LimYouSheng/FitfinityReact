import ApiSessionEntry from './ApiSessionEntry.jsx'
import usePendingResource from '../../hooks/usePendingResource.js'
import SessionDetailsLoading from './SessionDetailsLoading.jsx'
import { useMemo } from 'react'
import usePortalData from '../../hooks/usePortalData.js'
import { visibleSessionsForUser } from '../../app/sessionRules.js'
import UnavailablePage from '../placeholders/UnavailablePage.jsx'
import ApiSessionDetailsRoute from './ApiSessionDetailsRoute.jsx'
import SessionDetailsRoute from './SessionDetailsRoute.jsx'
import SessionsPage from './SessionsPage.jsx'

/** Session keys retire editors on record changes. Pending actions belong to their original editors. */
export default function SessionsRoute({ detailId, clients, trainers, navigate, openClient, onChangeSaved }) {
  const { snapshot, services, today } = usePortalData()
  const { user, data, capabilities } = snapshot
  const calendarPending = usePendingResource('calendar')
  const sessions = data.sessions
  const apiMode = capabilities?.apiBackedWorkflows === true
  const selectedSession = useMemo(() => detailId
    ? visibleSessionsForUser(user, sessions ?? [], clients).find(item => item.id === detailId) ?? null
    : null, [clients, detailId, sessions, user])
  if (apiMode && capabilities?.readCaching && detailId) return <ApiSessionEntry key={detailId} id={detailId} navigate={navigate} openClient={openClient} onChangeSaved={onChangeSaved} />
  if (selectedSession) return apiMode
    ? <ApiSessionDetailsRoute key={selectedSession.id} selectedSession={selectedSession} navigate={navigate} openClient={openClient} onChangeSaved={onChangeSaved} />
    : <SessionDetailsRoute key={selectedSession.id} selectedSession={selectedSession} navigate={navigate} openClient={openClient} />
  if (detailId && calendarPending) return <SessionDetailsLoading user={user} />
  if (detailId) return <UnavailablePage message="This session is unavailable for your account." />
  return <SessionsPage readPage={capabilities?.readCaching ? services.readSessionPage : undefined} revision={snapshot.serverAt} today={today} user={user} sessions={sessions ?? []} clients={clients} trainers={trainers} onOpen={id => navigate(`sessions/${id}`)} />
}
