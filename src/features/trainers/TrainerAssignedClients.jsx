import { searchKey } from '../../utils/validation.js'
import SearchInput from '../../components/SearchInput.jsx'
import { clientIsActive, clientPending } from '../../app/clientActivity.js'
import RecordLink from '../../components/RecordLink.jsx'
import usePendingResource from '../../hooks/usePendingResource.js'
import LoadingIndicator from '../../components/LoadingIndicator.jsx'
import { DirectoryStatusBadge } from '../../components/StatusBadge.jsx'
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
import { weeklyFrequencyLabel } from '../../app/packages.js'
import { clientAssignedToTrainer } from '../../app/clientPackages.js'

export default function TrainerAssignedClients({ trainer, clients, sessions, weeklyFrequencies, onOpenClient, loading: recordLoading = false }) {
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
    const search = searchKey(assignedQuery)
    return assignedClients.filter(client => {
      if (search && ![client.name, client.email, ...(client.people ?? []).map(person => person.email)]
        .some(value => searchKey(value).includes(search))) return false
      if (assignedType && client.type !== assignedType) return false
      if (assignedFrequency && ![client.package, ...(client.additionalPackages ?? [])].some(purchase =>
        purchase && purchase.status !== 'inactive' && (purchase.trainerId ?? client.trainerId) === trainer.id &&
        String(purchase.sessionsPerWeek) === assignedFrequency)) return false
      return true
    })
  }, [assignedClients, assignedFrequency, assignedQuery, assignedType, trainer.id])

  const assignedClientPagination = usePagination(filteredAssignedClients, `${trainer.id}|${assignedQuery}|${assignedType}|${assignedFrequency}`, 'trainer.assignedPage', remote)

  return (
    <RecordPanel as="h2" icon="clients" title="Assigned Clients" filters={[assignedQuery.trim()?'Search':'',assignedType,assignedFrequency ? weeklyFrequencyLabel(assignedFrequency, true) : ''].filter(Boolean)} count={assignedClientPagination.total} unit="client" pending={loading}>

      {remote?.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
      <div className="list-controls assigned-client-controls">
        <SearchInput autoComplete="off"
          aria-label="Search assigned clients" limit={400}
          value={assignedQuery}
          onQuery={setAssignedQuery}
          placeholder="Search name or email"
        />
        <SelectField aria-label="Filter assigned clients by type" value={assignedType} onChange={event => setAssignedType(event.target.value)}>
          <option value="">All types</option>
          <option value="Individual">Individual</option>
          <option value="Couple">Couple</option>
        </SelectField>
        <SelectField aria-label="Filter assigned clients by frequency" value={assignedFrequency} onChange={event => setAssignedFrequency(event.target.value)}>
          <option value="">All frequencies</option>
          {weeklyFrequencies.map(frequency => <option key={frequency} value={frequency}>{weeklyFrequencyLabel(frequency)}</option>)}
        </SelectField>
      </div>

      <div className="compact-list" aria-label="Assigned client list">
        <div className="compact-list-head client-compact-grid"><span>Client</span><span>Type</span><span>View</span></div>
        {assignedClientPagination.items.map(client => (
          <RecordRow className={`compact-list-row client-compact-grid ${!clientPending(client) && !clientIsActive(client) ? 'inactive-row' : ''}`} key={client.id} onOpen={() => onOpenClient(client.id)}>
            <div className="compact-name-wrap"><strong className="compact-primary">{client.name}</strong><DirectoryStatusBadge pending={clientPending(client)} inactive={!clientIsActive(client)}>Client inactive</DirectoryStatusBadge></div>
            <span className="compact-secondary">{client.type}</span>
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
