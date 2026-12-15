import { createRoot } from 'react-dom/client'
import App from '../../../src/App.jsx'
import { ActionConfirmationProvider } from '../../../src/components/ActionConfirmationProvider.jsx'
import { EditGuardProvider } from '../../../src/components/EditGuardProvider.jsx'
import { NotificationProvider } from '../../../src/components/NotificationProvider.jsx'
import StatusBadge from '../../../src/components/StatusBadge.jsx'
import { applyTheme, readTheme } from '../../../src/app/theme.js'
import { saveAssessment } from '../../../src/app/assessmentForms.js'
import { createPortalServices } from '../../../src/services/portalService.js'
import { mockPortalAdapter } from '../../../src/services/mockPortalAdapter.js'

const state = Number(new URLSearchParams(location.search).get('state'))
applyTheme(readTheme())

function assessmentRecord(person) {
  if (state < 27 || state > 29) return {}
  const record = saveAssessment('health_history', {
    date: '2026-09-02', assessor: 'Chau', answers: { health: 'Healthy', health_details: 'No current injuries. Regular strength training.' },
  }, '2026-09-02T09:30:00Z', { completed: state !== 27 })
  return { health_history: { ...record, clientName: person.name, clientBirthday: person.birthday, assessmentId: 'intake', revision: 1 } }
}

const services = createPortalServices({
  ...mockPortalAdapter,
  async load() {
    const snapshot = await mockPortalAdapter.load()
    if (![25, 26, 27, 28, 29, 36, 37, 38, 41].includes(state)) {
      return { ...snapshot, capabilities: { ...snapshot.capabilities, demoControls: false } }
    }
    return { ...snapshot, capabilities: {
      ...snapshot.capabilities, demoControls: false, apiBackedWorkflows: true, trainerEmailWrites: true, trainerEmailVerification: true,
      trainerPersonalWrites: true, clientPersonalWrites: true, clientAssessmentWorkflows: true, clientRenewalWrites: true,
      trainerApprovalWrites: true, trainerAvailabilityWrites: true, trainerRateWrites: true, trainerDeactivationWrites: true,
    } }
  },
  session(request) {
    if (['pendingTrainerEmailChange', 'pendingEmailChange'].includes(request.operation)) return Promise.resolve(null)
    return mockPortalAdapter.session(request)
  },
  async readClientAssessments(client) {
    return { people: client.people.map(person => ({ ...person, assessments: assessmentRecord(person) })), businessDate: '2026-09-02', pending: null }
  },
  async recoverAssessmentPdfImport() { return { pending: null } },
  async exportAssessmentPdfs() { throw new Error('Use the API walkthrough for PDF export') },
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
