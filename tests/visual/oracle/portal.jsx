import { createRoot } from 'react-dom/client'
import App from '../../../src/App.jsx'
import { ActionConfirmationProvider } from '../../../src/components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../../src/components/EditGuardProvider.jsx'
import { NotificationProvider } from '../../../src/components/NotificationProvider.jsx'
import StatusBadge from '../../../src/components/StatusBadge.jsx'
import { applyTheme, readTheme } from '../../../src/app/theme.js'
import { createPortalServices } from '../../../src/services/portalService.js'
import { mockPortalAdapter } from '../../../src/services/mockPortalAdapter.js'

const state = Number(new URLSearchParams(location.search).get('state'))
applyTheme(readTheme())

const services = createPortalServices({
  ...mockPortalAdapter,
  async authenticatorStatus(input) {
    if (state === 281) return 'unavailable'
    return mockPortalAdapter.authenticatorStatus(input)
  },
  async resetAuthenticator(input) {
    const result = await mockPortalAdapter.resetAuthenticator(input)
    // The write succeeded, but the caller never received the response.
    if (state === 279) throw new Error('Simulated lost reset response')
    // Match the API receipt for a successful reset screenshot.
    return [277, 291].includes(state) ? { completedAt: result.completedAt } : result
  },
  async invoke(request) {
    if (state === 331 && request.operation === 'createAdmin') await new Promise(resolve => { window.finishCreation = resolve })
    return mockPortalAdapter.invoke(request)
  },
  async load() {
    if (state === 319 || state === 321) {
      throw Object.assign(new Error('Service unavailable'), { code: state === 319 ? 'MAINTENANCE' : 'SERVICE_UNAVAILABLE' })
    }
    const snapshot = await mockPortalAdapter.load()
    const trainerEmail = [36, 37, 38, 39, 41].includes(state)
      ? { trainerEmailWrites: true, trainerEmailVerification: true } : {}
    return { ...snapshot, capabilities: { ...snapshot.capabilities, ...trainerEmail, demoControls: false } }
  },
  session(request) {
    if (['pendingManagedAdminEmailChange', 'pendingTrainerEmailChange', 'pendingEmailChange'].includes(request.operation)) return Promise.resolve(null)
    return mockPortalAdapter.session(request)
  },
  async readClientAssessments(client) {
    if (window.waitForAssessmentRead) await window.waitForAssessmentRead()
    return mockPortalAdapter.readClientAssessments(client)
  },
})

// Page 108 is a component reference. Render the actual shared badges in both palettes.
function Badges() {
  const groups = {
    blue: ['Planned', 'Upcoming', 'In progress', 'Current'],
    green: ['Active', 'Completed', 'Approved', 'Acknowledged'],
    amber: ['Pending', 'Not planned', 'Not acknowledged', 'Draft', 'Pending approval'],
    neutral: ['Inactive', 'Cancelled', 'Expired', 'Fully used', 'Undone'],
    red: ['Rejected', 'Failed'],
  }
  const palettes = readTheme() === 'light' ? ['light', 'dark'] : ['dark', 'light']
  return palettes.map(theme => <section key={theme} data-theme={theme}
    style={{ colorScheme: theme, padding: 24, background: theme === 'dark' ? '#10111b' : 'white' }}>
    <h2>{theme === 'dark' ? 'Dark' : 'Light'} mode</h2>
    {Object.entries(groups).map(([tone, names]) => <p key={tone} className="inline-actions">
      {names.map(name => <StatusBadge tone={tone} key={name}>{name}</StatusBadge>)}
    </p>)}
  </section>)
}

createRoot(document.getElementById('root')).render(state === 108 ? <Badges /> :
  <NotificationProvider><ActionConfirmationProvider><EditGuardProvider>
    <App services={services} />
  </EditGuardProvider></ActionConfirmationProvider></NotificationProvider>)
