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
import Panel from '../../components/Panel.jsx'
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
    .sort((a, b) => Number(a.status === 'inactive') - Number(b.status === 'inactive') || (b.startDate ?? '').localeCompare(a.startDate ?? ''))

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
    <Panel>
      <div className="section-head">
        <div><h2>Assigned Clients</h2></div>
      </div>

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
          <RecordRow className={`compact-list-row client-compact-grid ${client.status === 'inactive' ? 'inactive-row' : ''}`} key={client.id} onOpen={() => onOpenClient(client.id)}>
            <div className="compact-name-wrap"><strong className="compact-primary">{client.name}</strong>{client.status === 'inactive' && <span className="inline-inactive">Client inactive</span>}</div>
            <span className="compact-secondary">{client.package ? `${client.type} · ${client.package.total} sessions · ${client.package.sessionsPerWeek === 2 ? 'Twice' : 'Once'} weekly` : 'No current package'}</span>
            <button type="button" className="secondary-button small compact-view action-icon" aria-label={`View ${client.name}`} onClick={() => onOpenClient(client.id)}><span aria-hidden="true">→</span></button>
          </RecordRow>
        ))}
        {loading && !assignedClientPagination.items.length && <div className="compact-list-row client-compact-grid"><div className="compact-name-wrap"><strong className="compact-primary"><LoadingIndicator label="Loading assigned client…" /></strong></div><span className="compact-secondary"><LoadingIndicator label="Loading client package…" /></span><button className="secondary-button small compact-view action-icon" disabled aria-label="View client"><span aria-hidden="true">→</span></button></div>}
        {!loading && !remote?.error && !assignedClientPagination.items.length && <div className="empty">No matching assigned clients.</div>}
      </div>
      <PaginationControls {...assignedClientPagination} onPage={assignedClientPagination.setPage} />
    </Panel>
  )
}
