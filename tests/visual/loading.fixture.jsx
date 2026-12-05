import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import App from '../../src/App.jsx'
import { NotificationProvider } from '../../src/components/NotificationProvider.jsx'
import { ActionConfirmationProvider } from '../../src/components/ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from '../../src/components/EditGuardProvider.jsx'
import AppUpdatePrompt from '../../src/components/AppUpdatePrompt.jsx'
import SessionDetailsLoading from '../../src/features/sessions/SessionDetailsLoading.jsx'
import OwnerProfilePage from '../../src/features/owner/OwnerProfilePage.jsx'
import ClientAssessments from '../../src/features/clients/ClientAssessments.jsx'
import AdminManagementPage from '../../src/features/staff/AdminManagementPage.jsx'
import ContentManagementPage from '../../src/features/content/ContentManagementPage.jsx'
const state = new URLSearchParams(location.search).get('state') || 'session'
document.documentElement.dataset.theme = 'dark'
const hold = () => new Promise(() => {})
const user = { id: 'owner', role: 'owner', name: 'Review Owner', status: 'active' }
const services = { ownerService: { getProfile: hold }, staffService: { getAll: hold, getById: hold } }
const disconnectedServices = { load: async () => { throw Object.assign(new Error('Network unavailable'), { code: 'NETWORK_ERROR' }) } }
if (state.startsWith('update')) {
  const reg = Object.assign(new EventTarget(), { active: {}, waiting: { postMessage() {} }, update: async () => {} })
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: Object.assign(new EventTarget(), { controller: {}, register: async () => reg }) })
}
function Contents() {
  const { setActiveEdit } = useEditGuard()
  useEffect(() => { if (state === 'update-edit') setActiveEdit('Owner details'); if (state === 'update-recording') setActiveEdit('Session recording') }, [setActiveEdit])
  if (state === 'offline-entry') return <App services={disconnectedServices} />
  return <main style={{maxWidth:1100,margin:'24px auto',padding:16}}>
    {state === 'session' && <SessionDetailsLoading />}
    {state === 'owner' && <OwnerProfilePage user={user} services={services} />}
    {state === 'health' && <section className="panel"><h2>Health &amp; Assessments</h2><ClientAssessments people={[{name:'Review Client'}]} activePerson={0} readOnly loading /></section>}
    {state === 'admins' && <AdminManagementPage services={services} />}
    {state === 'admin' && <AdminManagementPage selectedId="review" services={services} />}
    {state === 'content' && <ContentManagementPage loading entries={[]} />}
    {state.startsWith('update') && <><h1>Your account</h1><p>Review Owner</p><AppUpdatePrompt enabled /></>}
  </main>
}
createRoot(document.getElementById('root')).render(<NotificationProvider><ActionConfirmationProvider><EditGuardProvider><Contents /></EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
