import { account, expect, post, preparedDashboard, read, sessionView, signIn, staleFocus, test } from './fixtures.js'
import { checkClientProfile, checkOwnProfile, checkTrainerProfile } from './navigation-profiles.js'
import {
  at, checkContentDraft, checkCreationCancel, checkPasswordBack, checkRouteHistory, creationRoutes, nav,
} from './navigation-journeys.js'
import {
  checkAssignedClient, checkCalendarReturn, checkClientHistory, checkPayHistory, checkRenewalReturn,
} from './navigation-history.js'

// Keep the expected destinations independent of the application's menu constants.
// A missing item must fail its journey instead of disappearing from discovery.
const people = { sessions: 'Sessions', clients: 'Clients' }
const management = { packages: 'Packages', exercises: 'Exercise Library', content: 'Content Management' }
const staff = { ...people, trainers: 'Trainers', ...management }
const personal = { remuneration: 'Remuneration', messages: 'Messages' }
const profiles = { owner: 'owner-profile', admin: 'account', trainer: 'my-profile' }
const destinations = {
  owner: { ...staff, ...personal, 'owner-profile': 'Profile', admins: 'Admin' },
  admin: { ...staff, ...personal, account: 'Profile' },
  trainer: { ...people, ...personal, 'my-profile': 'Profile' },
}

// Use separate seeded identities for the navigation, management and creation
// groups so each scenario can sign in normally within the API's rate limits.
async function start(page, role, scope = 'navwork') {
  const email = role === 'trainer' ? `${test.info().project.name}-${scope}@example.test` : account(scope, role)
  await signIn(page, role, email, '/#/dashboard')
  await preparedDashboard(page, role)
  const { user } = await read(page, '/me')
  expect(user.role).toBe(role)
  const shell = page.locator('.portal-shell')
  await expect(shell).toHaveAttribute('data-user-id', user.id)
  await expect(shell).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator('.role-switcher, .sidebar-footer')).toHaveCount(0)
  const labels = Object.values(destinations[role])
  const limited = role === 'admin' && scope === 'navmanage'
  const expected = ['Dashboard', ...labels.filter(label => !limited || label !== 'Remuneration')]
  const links = page.locator('.sidebar nav .nav-link')
  await expect(links).toHaveCount(expected.length)
  expect(await links.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')).sort())).toEqual(expected.sort())
}

test.describe.configure({ mode: 'parallel' })
for (const [role, links] of Object.entries(destinations)) {
  for (const [key, label] of Object.entries(links)) {
    test(`${role} ${key} supports chevron, swipe and native Forward`, async ({ page }) => {
      await start(page, role, Object.hasOwn(management, key) || key === 'admins' ? 'navmanage' : 'navwork')
      await checkRouteHistory(page, { key, label })
    })
  }
  test(`${role} swipes from Change Password back to the right profile`, async ({ page }) => {
    await start(page, role)
    await checkPasswordBack(page, profiles[role])
  })
}

test('Admin without pay access can still reach Profile and Messages', async ({ page }) => {
  await start(page, 'admin', 'navmanage')
  await nav(page, 'Profile')
  await at(page, 'account')
  await expect(page.getByRole('region', { name: 'Admin login email' })).toBeVisible()
  await nav(page, 'Messages')
  await at(page, 'messages')
  await expect(page.getByRole('heading', { name: 'Messages', exact: true })).toBeVisible()
})

test('unsaved content swipe preserves the draft on Stay and exits once on Leave', async ({ page }) => {
  await start(page, 'owner', 'navcreate')
  await checkContentDraft(page)
})

for (const [route, label, add] of creationRoutes) {
  test(`${route} creation Cancel restores its list without a history loop`, async ({ page }) => {
    await start(page, 'owner', 'navcreate')
    await checkCreationCancel(page, route, label, add)
  })
}

// Historical pay and the client's history share the same 22 completed bookings.
// Assignment, calendar and renewals use a separate client whose name never changes.
for (const role of ['owner', 'trainer']) {
  test(role + ' pay history restores the completed group, session and amounts across reload, Back and Forward', async ({ page }, info) => {
    await start(page, role, 'navhistory')
    const name = info.project.name + ' navhistory Trainer'
    const { trainers } = await read(page, '/api/directory')
    const trainer = trainers.find(row => row.name === name)
    expect(trainer).toBeDefined()
    if (role === 'trainer') expect(trainers).toEqual([trainer])
    await checkPayHistory(page, role, trainer)
  })
}

/** Commit a name change through the ordinary versioned API during the gesture. */
async function renameDuringSwipe(page, client, name) {
  const [person] = client.people
  const response = await post(page, '/api/clients/' + client.id + '/personal-details', {
    expectedVersion: client.version, remarks: client.remarks, genderPreference: 'No gender preference',
    people: [{
      id: person.id, expectedVersion: person.version, name, birthday: person.birthday,
      gender: person.gender, email: person.email,
      phone: { countryCode: person.phone_country_code, number: person.phone_number },
      emergencyContact: {
        name: person.emergency_name, relationship: person.emergency_relationship,
        countryCode: person.emergency_country_code, number: person.emergency_number,
      },
    }],
  })
  expect(response.status()).toBe(200)
  expect(await response.json()).toMatchObject({ id: client.id, version: client.version + 1 })
  const id = new URL(page.url()).hash.split('/').at(-1)
  const refreshed = page.waitForResponse(result => sessionView(result.url(), id))
  await staleFocus(page)
  expect((await refreshed).status()).toBe(200)
}

test('client history restores page two and the search after a real session refresh during swipe', async ({ page }, info) => {
  await page.clock.setFixedTime(new Date())
  await start(page, 'owner', 'navhistory')
  const query = info.project.name + ' navhistory'
  const client = (await read(page, '/api/directory')).clients.find(row => row.name === query)
  expect(client).toBeDefined()
  const refreshed = query + ' refreshed'
  await checkClientHistory(page, { ...client, query, refreshed }, () => renameDuringSwipe(page, client, refreshed))
  const saved = await read(page, '/api/clients/' + client.id)
  expect(saved).toMatchObject({ name: refreshed, version: client.version + 1 })
})

async function assignedPair(page, project) {
  const query = project + ' navwork'
  const { trainers, clients } = await read(page, '/api/directory')
  const trainer = trainers.find(row => row.name === query + ' Trainer')
  const client = clients.find(row => row.name === query)
  expect(trainer).toBeDefined()
  expect(client).toMatchObject({ trainer_id: trainer.id })
  return { trainer, client: { ...client, query } }
}

test('swiping out of a nested client restores Assigned Clients and the trainer search', async ({ page }, info) => {
  await start(page, 'owner', 'navhistory')
  const { trainer, client } = await assignedPair(page, info.project.name)
  await checkAssignedClient(page, trainer, client)
  await expect(page.getByLabel('Search trainer', { exact: true })).toHaveValue(trainer.name)
})

test('renewal swipe closes the message first and restores the chosen calendar month', async ({ page }, info) => {
  await start(page, 'owner', 'navhistory')
  await checkRenewalReturn(page, info.project.name + ' navwork renewal')
})

test('calendar swipe closes the day first and session Back restores that booked day', async ({ page }, info) => {
  await start(page, 'owner', 'navhistory')
  const { clients, sessions } = await read(page, '/api/session-calendar')
  const client = clients.find(row => row.name === info.project.name + ' navwork')
  expect(client).toBeDefined()
  const booking = sessions.find(row => row.clientId === client.id && row.sessionNumber === 1)
  expect(booking).toBeDefined()
  await checkCalendarReturn(page, booking.date, { name: client.name, id: booking.id })
})

test('Owner changes client profile sections and cancels an unsaved edit', async ({ page }, info) => {
  await start(page, 'owner', 'navmanage')
  const { client } = await assignedPair(page, info.project.name)
  await checkClientProfile(page, client)
})

test('Owner changes Trainer profile sections and sees the assigned client', async ({ page }, info) => {
  await start(page, 'owner', 'navmanage')
  const { trainer, client } = await assignedPair(page, info.project.name)
  await checkTrainerProfile(page, trainer, client)
})

test('Trainer uses personal profile sections and finds the assigned client in Clients', async ({ page }, info) => {
  await start(page, 'trainer')
  const { trainer, client } = await assignedPair(page, info.project.name)
  await expect(page.getByRole('heading', { name: 'Welcome back, ' + info.project.name + ' navwork', exact: true })).toBeVisible()
  await checkOwnProfile(page, trainer, client)
})
