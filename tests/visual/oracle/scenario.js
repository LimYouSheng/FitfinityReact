import { expect } from '@playwright/test'
import { saveAssessment } from '../../../src/app/assessmentForms.js'
import { seed } from '../../../src/data/seed.js'
import { defaultAdminApprovals } from '../../../src/app/adminApprovals.js'

function pendingClient(template) {
  const client = { ...template, id: 'ava', name: 'Ava Lim', email: 'ava@example.test', package: null,
    additionalPackages: [], packageHistory: [], fixedWeeklySchedule: [], startDate: '', requiresIntake: true,
    trainerId: null, strengthProgress: [], lastAttended: null, healthNotes: '', notesAvailable: false }
  client.people = [{ ...template.people?.[0], id: 'person-ava', version: 1, name: client.name, email: client.email,
    birthday: client.birthday, gender: client.gender, emergencyContact: client.emergencyContact, phone: client.phone, assessments: {} }]
  return client
}

export async function scenario(page, theme, id) {
  const time = value => page.clock.setFixedTime(new Date(`2026-09-02T${value}:00+08:00`))
  // Recording elapsed time uses performance.now() as well as the wall clock.
  if (id === 73) await page.clock.install({ time: new Date('2026-09-02T17:59:00+08:00') })
  else await time('18:00')
  await page.addInitScript(theme => {
    if (location.protocol !== 'about:') localStorage.setItem('fitfinity-theme', theme)
  }, theme)
  const data = structuredClone(seed)
  const session = data.sessions.find(row => row.id === 's1')
  Object.assign(session, { date: '2026-09-02', from: '18:00', to: '19:00' })
  data.users.push({ id: 'jamie', name: 'Jamie Tan', role: 'admin', email: 'jamie@example.test',
    gender: 'Female', birthday: '1991-03-26', phone: { countryCode: '+65', number: '81234567' },
    approvalNeeded: defaultAdminApprovals(), status: 'active', adminEmailVersion: 1 })
  if ([25, 26, 27, 28, 29, 50, 51, 137].includes(id)) data.clients.unshift(pendingClient(data.clients[0]))
  if ([27, 28, 29].includes(id)) {
    data.clients[0].people[0].assessments.health_history = saveAssessment('health_history', {
      date: '2026-09-02', assessor: 'Chau', answers: { health: 'Healthy', health_details: 'No current injuries. Regular strength training.' },
    }, '2026-09-02T09:30:00Z', { completed: id !== 27 })
  }
  async function open(path, userId = 'u-owner') {
    await page.addInitScript(({ data, userId }) => {
      if (location.protocol === 'about:') return
      localStorage.setItem('fitfinity-m2-demo-db-v4', JSON.stringify(data))
      localStorage.setItem('fitfinity-demo-session-v1', JSON.stringify({ userId, expiresAt: Date.now() + 86400000 }))
    }, { data, userId })
    await page.goto('/tests/visual/oracle/portal.html?state=' + id + '#/' + path)
    await expect(page.locator('.portal-shell')).toHaveAttribute('aria-busy', 'false')
    await expect(page.locator('.sidebar')).toHaveCSS('box-shadow', 'none')
  }
  const field = name => page.getByLabel(name, { exact: true })
  const button = name => page.getByRole('button', { name, exact: true })
  const click = name => button(name).click()
  async function tab(name) {
    const toggle = page.locator('.profile-menu summary')
    if (await toggle.isVisible()) await toggle.click()
    await page.locator('.profile-menu').getByRole('button', { name, exact: true }).click()
  }
  const fixture = (name, state) => page.goto(`/tests/visual/${name}.fixture.html?state=${state}&theme=${theme}`)
  return { id, page, theme, data, session, time, open, field, button, click, tab, fixture }
}
