import { clientIsActive, clientPending } from '../../app/clientActivity.js'
import RecordLink from '../../components/RecordLink.jsx'
import usePendingResource from '../../hooks/usePendingResource.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import RecordRow from '../../components/RecordRow.jsx'
import { useContext, useMemo } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import useResourcePage from '../../hooks/useResourcePage.js'
import { directoryPageKey, directoryQuery } from '../../services/apiPortalDirectory.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import usePageState from '../../hooks/usePageState.js'
import usePagination from '../../hooks/usePagination.js'
import PaginationControls from '../../components/PaginationControls.jsx'
import SelectField from '../../components/SelectField.jsx'
import RecordPanel from '../../components/RecordPanel.jsx'
import { clientAssignedToTrainer } from '../../app/clientPackages.js'

export default function TrainerAssignedClients({ trainer, clients, sessions, onOpenClient, loading: recordLoading = false }) {
  const pending = usePendingResource('calendar')
  const portal = useContext(PortalData)
  const [assignedQuery, setAssignedQuery] = usePageState('TrainerProfilePage.assignedQuery', '')
  const [assignedType, setAssignedType] = usePageState('TrainerProfilePage.assignedType', '')
  const [assignedFrequency, setAssignedFrequency] = usePageState('TrainerProfilePage.assignedFrequency', '')
  const query = { resource: 'clients', trainer: trainer.id, assigned: true, query: assignedQuery, kind: assignedType, frequency: assignedFrequency }
  const remote = useResourcePage(query, JSON.stringify(query), !recordLoading && portal?.snapshot.capabilities?.readCaching ? portal.services.readDirectoryPage : null, portal?.snapshot.serverAt, directoryQuery, directoryPageKey)
  const loading = recordLoading || (remote ? remote.pending : pending)
  const assignedClients = clients
    .filter(client =>
      clientAssignedToTrainer(client, trainer.id, sessions)
    )
    .sort((a, b) => Number(clientIsActive(b)) - Number(clientIsActive(a)) || (b.startDate ?? '').localeCompare(a.startDate ?? ''))

  const filteredAssignedClients = useMemo(() => {
    const search = assignedQuery.trim().toLowerCase()
    return assignedClients.filter(client => {
      if (search && !client.name.toLowerCase().includes(search) && !client.email.toLowerCase().includes(search)) return false
      if (assignedType && client.type !== assignedType) return false
      if (assignedFrequency && String(client.package?.sessionsPerWeek) !== assignedFrequency) return false
      return true
    })
  }, [assignedClients, assignedFrequency, assignedQuery, assignedType])

  const assignedClientPagination = usePagination(filteredAssignedClients, `${trainer.id}|${assignedQuery}|${assignedType}|${assignedFrequency}`, 'trainer.assignedPage', remote)

  return (
    <RecordPanel as="h2" icon="clients" title="Assigned Clients" filters={[assignedQuery.trim()?'Search':'',assignedType,assignedFrequency?(assignedFrequency==='1'?'Once weekly':'Twice weekly'):''].filter(Boolean)} count={assignedClientPagination.total} unit="client" pending={loading}>

      {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
      <div className="list-controls assigned-client-controls">
        <input autoComplete="off"
          aria-label="Search assigned clients"
          value={assignedQuery}
          onChange={event => setAssignedQuery(event.target.value)}
          placeholder="Search name or email"
        />
        <SelectField aria-label="Filter assigned clients by type" value={assignedType} onChange={event => setAssignedType(event.target.value)}>
          <option value="">All types</option>
          <option value="Individual">Individual</option>
          <option value="Couple">Couple</option>
        </SelectField>
        <SelectField aria-label="Filter assigned clients by frequency" value={assignedFrequency} onChange={event => setAssignedFrequency(event.target.value)}>
          <option value="">All frequencies</option>
          <option value="1">Once per week</option>
          <option value="2">Twice per week</option>
        </SelectField>
      </div>

      <div className="compact-list" aria-label="Assigned client list">
        <div className="compact-list-head client-compact-grid"><span>Client</span><span>Package</span><span>View</span></div>
        {assignedClientPagination.items.map(client => (
          <RecordRow className={`compact-list-row client-compact-grid ${!clientPending(client) && !clientIsActive(client) ? 'inactive-row' : ''}`} key={client.id} onOpen={() => onOpenClient(client.id)}>
            <div className="compact-name-wrap"><strong className="compact-primary">{client.name}</strong>{!clientIsActive(client) && <span className="inline-inactive">{clientPending(client) ? 'Client pending' : 'Client inactive'}</span>}</div>
            <span className="compact-secondary assigned-breakdown">{client.package ? <><span>{client.type} · {client.package.total} sessions</span><span>{client.package.sessionsPerWeek === 2 ? 'Twice' : 'Once'} weekly</span></> : 'No current package'}</span>
            <RecordLink className="compact-view" aria-label={`View ${client.name}`} onClick={() => onOpenClient(client.id)} />
          </RecordRow>
        ))}
        {loading && !assignedClientPagination.items.length && <div className="compact-list-row client-compact-grid"><div className="compact-name-wrap"><strong className="compact-primary"><LoadingIndicator label="Loading assigned client…" /></strong></div><span className="compact-secondary"><LoadingIndicator label="Loading client package…" /></span><RecordLink className="compact-view" disabled aria-label="View client" /></div>}
        {!loading && !remote?.error && !assignedClientPagination.items.length && <div className="empty">No matching assigned clients.</div>}
      </div>
      <PaginationControls {...assignedClientPagination} onPage={assignedClientPagination.setPage} />
    </RecordPanel>
  )
}
