import ResourceReadiness from '../../src/app/ResourceReadiness.js'
import ClientProfileTabs from '../../src/features/clients/ClientProfileTabs.jsx'
import ClientPackageFields from '../../src/features/clients/ClientPackageFields.jsx'
import PackagesPage from '../../src/features/setup/PackagesPage.jsx'
import PackageProgress from '../../src/features/clients/PackageProgress.jsx'
import StrengthProgress from '../../src/features/clients/StrengthProgress.jsx'
import RemunerationPage from '../../src/features/remuneration/RemunerationPage.jsx'
import AssessmentHistoryDialog from '../../src/test/fixtures/AssessmentHistoryDialog.jsx'
import AdminApprovalInbox from '../../src/features/messages/AdminApprovalInbox.jsx'
import { ASSESSMENT_FORMS } from '../../src/app/assessmentForms.js'
import { payFixture } from '../../src/test/fixtures/remuneration.js'
import { cycleTrainers, payCycle } from '../../src/app/remuneration.js'
import { createRoot } from 'react-dom/client'
import { NotificationProvider } from '../../src/components/NotificationProvider.jsx'
import { ActionConfirmationProvider } from '../../src/components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../src/components/EditGuardProvider.jsx'
import AppShell from '../../src/components/AppShell.jsx'
import FixedWeeklySchedule from '../../src/features/clients/FixedWeeklySchedule.jsx'
import ClientProfilePage from '../../src/features/clients/ClientProfilePage.jsx'
import TrainerProfilePage from '../../src/features/trainers/TrainerProfilePage.jsx'
import ClientsPage from '../../src/features/clients/ClientsPage.jsx'
import TrainersPage from '../../src/features/trainers/TrainersPage.jsx'
import SessionDetailsLoading from '../../src/features/sessions/SessionDetailsLoading.jsx'
import SessionDetailsPage from '../../src/features/sessions/SessionDetailsPage.jsx'
import MessagesPage, { MessageInbox } from '../../src/features/messages/MessagesPage.jsx'
import { PortalData } from '../../src/hooks/usePortalData.js'
import { seed } from '../../src/data/seed.js'
import { mockPolicy } from '../../src/data/mockPolicy.js'

const query = new URLSearchParams(location.search)
const state = query.get('state') ?? 'client'
const loading = query.get('phase') !== 'loaded'
const hold = () => new Promise(() => {})
const noop = () => {}
localStorage.setItem('fitfinity.theme', 'dark')
document.documentElement.dataset.theme = 'dark'
const user = { id: 'review-owner', role: 'owner', name: 'Review Owner', status: 'active' }
const client = { ...seed.clients[0], name: query.has('long') ? 'Alexandra Catherine Tan Wei Ling' : seed.clients[0].name }
const trainer = seed.trainers.find(row => row.id === client.trainerId) ?? seed.trainers[0]
const session = seed.sessions.find(row => row.clientId === client.id) ?? seed.sessions[0]
const message = { id: 'review-message', title: 'Exercise plan saved', body: 'The exercise plan was saved.', createdAt: '2026-09-01T06:27:00Z', kind: 'system', recipientRole: 'owner', readBy: {}, undo: { id: 'review-undo', expired: true, expiresAt: '2026-09-02T06:27:00Z' } }
const portal = { snapshot: { user, data: seed, policy: mockPolicy, sessionGeneration: 0, capabilities: {} }, services: {} }
const payData = payFixture()
const payViews = [{ key: '2026-09', cycle: payCycle('2026-09', payData.settings.remuneration), trainers: cycleTrainers(payData, '2026-09', user, new Date('2026-10-02T10:00:00Z')) }]
const history = { items: [{ revisionId: 'revision', assessmentId: 'assessment', date: '2026-09-01', status: 'filled', revision: 1, actorName: 'Review Trainer', savedAt: '2026-09-01T06:00:00Z' }], hasMore: false }
const approvals = { items: [{ id: 'review-request', actorName: 'Review Admin', area: 'packages', status: 'pending', version: 1 }], pending: null, currentPage: 1, pageCount: 1 }
function View() {
  if (state === 'package-form') return <section className="panel"><h2>Package details</h2><ClientPackageFields loading={loading} packages={seed.packages} policy={mockPolicy} draft={{ packageId: seed.packages[0].id, startDate: '2026-09-02', sessionsPerWeek: 2, genderPreference: 'No gender preference' }} onChange={noop} /></section>
  if (state === 'client-packages') return <ClientProfileTabs tab="package" readOnly={query.has('api')} renewalReadOnly={false} packageActionWorkflow={query.has('api') ? () => ({}) : undefined} recordLoading={loading} user={user} client={loading ? { id: client.id, people: [] } : client} clients={seed.clients} sessions={seed.sessions} trainers={seed.trainers} today="2026-09-02" packages={seed.packages} policy={mockPolicy} timeZone="Asia/Singapore" />
  if (state.startsWith('pay-')) return <RemunerationPage user={user} views={loading ? [] : payViews} policy={mockPolicy} loading={loading} cycleKey={state === 'pay-cycles' ? undefined : '2026-09'} trainerId={state === 'pay-sessions' ? 't1' : undefined} onNavigate={noop} onOpenSession={noop} />
  if (state === 'history') return <AssessmentHistoryDialog definition={ASSESSMENT_FORMS[0]} person={{ id: 'review-person', name: client.name }} services={{ readAssessmentHistory: loading ? hold : async () => history }} onClose={noop} timeZone="Asia/Singapore" />
  if (state === 'approvals') return <AdminApprovalInbox subject={approvals.items[0].id} user={user} services={{ readAdminRequests: loading ? hold : async () => approvals }} />
  if (state === 'packages' || state === 'package-detail') return <PackagesPage packages={seed.packages} policy={mockPolicy} readPage={loading ? hold : undefined} selectedId={state === 'package-detail' ? seed.packages[0].id : undefined} onNavigate={noop} onBack={noop} />
  if (state === 'progress-packages') return <PackageProgress loading={loading} client={loading ? { id: client.id } : client} sessions={seed.sessions} user={user} onOpenPackage={noop} timeZone="Asia/Singapore" />
  if (state === 'strength') return <StrengthProgress loading={loading} client={{ ...client, strengthProgress: loading ? [] : [{ id: 'review-exercise', name: 'Dumbbell Row', points: [{ date: '2026-09-01', load: 10 }, { date: '2026-09-02', load: 12 }] }] }} user={user} timeZone="Asia/Singapore" reportsAvailable={false} />

  if (state === 'schedule') return <FixedWeeklySchedule slots={loading ? [] : [{ id: 'review-slot', day: 'Monday', from: '18:00', to: '19:00' }]} recordLoading={loading} editable />
  if (state === 'client') return <ClientProfilePage loading={loading} notesPending={loading} user={user} client={client} clients={seed.clients} trainer={trainer} trainers={seed.trainers} sessions={seed.sessions} packages={seed.packages} policy={mockPolicy} today="2026-09-02" timeZone="Asia/Singapore" readOnly />
  if (state === 'trainer') return <TrainerProfilePage loading={loading} viewer={user} trainer={trainer} trainers={seed.trainers} clients={seed.clients} sessions={seed.sessions} policy={mockPolicy} readOnly />
  if (state === 'clients') return <ClientsPage user={user} clients={[client]} trainers={seed.trainers} readPage={loading ? hold : undefined} onOpen={noop} onAdd={noop} />
  if (state === 'trainers') return <TrainersPage user={user} trainers={[trainer]} readPage={loading ? hold : undefined} onOpen={noop} onAdd={noop} />
  if (state === 'session') return loading ? <SessionDetailsLoading /> : <SessionDetailsPage user={user} session={session} client={client} trainer={trainer} trainers={seed.trainers} policy={mockPolicy} today="2026-09-02" readOnly />
  if (state === 'messages') return <MessagesPage sharedUnread unreadCount={loading ? undefined : 1} user={user} messages={[message]} timeZone="Asia/Singapore" readPage={loading ? hold : undefined} onMarkRead={noop} onMarkUnread={noop} />
  if (state === 'renewals') return <ResourceReadiness.Provider value={{ inbox: { ready: !loading } }}>
    <MessageInbox embedded user={user} messages={loading ? [] : [message]} timeZone="Asia/Singapore" onMarkRead={noop} onMarkUnread={noop} />
  </ResourceReadiness.Provider>
}
createRoot(document.getElementById('root')).render(<NotificationProvider><ActionConfirmationProvider><EditGuardProvider><PortalData value={portal}><AppShell user={user} route={state === 'client' ? 'clients' : state === 'trainer' ? 'trainers' : state === 'session' ? 'sessions' : state} messages={[]} onRoute={noop} onSignOut={noop}><View /></AppShell></PortalData></EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
