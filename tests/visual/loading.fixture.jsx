import { createRoot } from 'react-dom/client'
import App from '../../src/App.jsx'
import { DashboardGreeting } from '../../src/features/dashboard/DashboardPage.jsx'
import { NotificationProvider } from '../../src/components/NotificationProvider.jsx'
import { ActionConfirmationProvider } from '../../src/components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../src/components/EditGuardProvider.jsx'
import { UpdateStatus } from '../../src/components/AppUpdateGate.jsx'
import AppShell from '../../src/components/AppShell.jsx'
import SessionDetailsLoading from '../../src/features/sessions/SessionDetailsLoading.jsx'
import OwnerProfilePage from '../../src/features/owner/OwnerProfilePage.jsx'
import ClientAssessments from '../../src/features/clients/ClientAssessments.jsx'
import AdminManagementPage from '../../src/features/staff/AdminManagementPage.jsx'
import ContentManagementPage from '../../src/features/content/ContentManagementPage.jsx'
import FixedWeeklySchedule from '../../src/features/clients/FixedWeeklySchedule.jsx'
import ClientProfileTabs from '../../src/features/clients/ClientProfileTabs.jsx'
import MessagesPage from '../../src/features/messages/MessagesPage.jsx'
import { PortalData } from '../../src/hooks/usePortalData.js'
import { seed } from '../../src/data/seed.js'
const state = new URLSearchParams(location.search).get('state') || 'session'
document.documentElement.dataset.theme = 'dark'
const hold = () => new Promise(() => {})
const user = { id: 'owner', role: 'owner', name: 'Review Owner', status: 'active' }
const services = { ownerService: { getProfile: hold }, staffService: { getAll: hold, getById: hold } }
const portal = { snapshot: { user, sessionGeneration: 0, capabilities: { readCaching: true }, data: seed }, services: { readSessionPage: hold } }
const disconnectedServices = { load: async () => { throw Object.assign(new Error('Network unavailable'), { code: 'NETWORK_ERROR' }) } }
function Contents() {
  if (state.startsWith('update')) {
    const value = state === 'update' ? 'ready' : state === 'update-progress' ? { completed: 24, total: 40 } : 'idle'
    return <UpdateStatus.Provider value={value}><AppShell user={user} userId={user.id} users={[user]} messages={[]} route="dashboard" canGoBack onBack={() => {}} onRoute={() => {}}>
      <div className="page-head dashboard-page-head"><DashboardGreeting name={user.name} /></div>
    </AppShell></UpdateStatus.Provider>
  }
  if (state === 'offline-entry') return <App services={disconnectedServices} />
  return <main style={{maxWidth:1100,margin:'24px auto',padding:16}}>
    {state === 'schedule' && <FixedWeeklySchedule slots={[]} recordLoading editable />}
    {state === 'session' && <SessionDetailsLoading />}
    {state === 'owner' && <OwnerProfilePage user={user} services={services} />}
    {state === 'health' && <section className="panel detail-surface health-assessments"><div className="section-head"><h2>Health &amp; Assessments</h2></div><ClientAssessments people={[{name:'Review Client'}]} activePerson={0} readOnly loading /></section>}
    {state === 'admins' && <AdminManagementPage services={services} />}
    {state === 'admin' && <AdminManagementPage selectedId="review" services={services} />}
    {state === 'content' && <ContentManagementPage loading entries={[]} />}
    {['history', 'upcoming'].includes(state) && <PortalData value={portal}><ClientProfileTabs tab={state} client={seed.clients[0]} clients={seed.clients} user={user} sessions={[]} trainers={seed.trainers} today="2026-09-02" timeZone="Asia/Singapore" /></PortalData>}
    {state === 'messages' && <MessagesPage sharedUnread user={user} messages={[]} timeZone="Asia/Singapore" readPage={hold} />}
  </main>
}
createRoot(document.getElementById('root')).render(<NotificationProvider><ActionConfirmationProvider><EditGuardProvider><Contents /></EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
