import { checkCadence, checkClientReview, checkNoMatches, checkReset, clientSummary } from '../tests/client-matching.js'
import { checkWithoutSaving } from './client-draft.js'
import { expect, read, test } from './fixtures.js'

const mondayOnly = 'Weekly Monday', bothDays = 'Weekly Twice'
const early = { from: '06:00', to: '07:00' }

function terms(directory, count) {
  const row = directory.packages.find(p => p.name === 'Weekly ' + count)
  expect(row).toMatchObject({ status: 'active', total_sessions: count, validity_days: 90 })
  return row
}

async function checkPreviews(page, interact, expected) {
  await checkWithoutSaving(page, 'owner', async ({ directory, availableFrom }) => {
    const monday = new Date(availableFrom + 'T00:00:00Z')
    monday.setUTCDate(monday.getUTCDate() + (8 - monday.getUTCDay()) % 7)
    const start = monday.toISOString().slice(0, 10)
    const initial = terms(directory, 12), expanded = terms(directory, 24)
    const responses = []
    page.on('response', response => {
      if (response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/client-onboarding/matches') {
        responses.push(response)
      }
    })
    await interact(page, { start, packageId: initial.id, expandedPackageId: expanded.id, mondayOnly, bothDays, ...early })
    expect(responses).toHaveLength(expected.length)
    for (const [index, { blocks, trainers, expand }] of expected.entries()) {
      const response = responses[index]
      const offer = expand ? expanded : initial
      const days = blocks.flat()
      expect(response.status()).toBe(200)
      expect(response.request().postDataJSON()).toMatchObject({
        packageId: offer.id, packageVersion: offer.version, startDate: start,
        sessionsPerWeek: days.length, clientPreferences: blocks.map(days => ({ days, ...early })),
      })
      const schedule = days.map(day => ({ day, ...early }))
      expect((await response.json()).matches).toMatchObject(trainers.map(name => {
        const trainer = directory.trainers.find(t => t.name === name)
        return {
          trainerId: trainer.id, trainerVersion: trainer.version, trainerName: name,
          matches: blocks.length, total: blocks.length, schedule, windows: [schedule],
        }
      }))
    }
    const first = expected.at(-1).trainers[0]
    if (await page.getByLabel('Form summary', { exact: true }).isVisible()) {
      await expect(clientSummary(page, 'Trainer Matching')).toContainText(first)
    } else {
      await expect(page.getByLabel('Matched trainer', { exact: true })).toHaveValue(directory.trainers.find(t => t.name === first).id)
    }
  }, 'matching')
}

const weekly = { blocks: [['Monday']], trainers: [mondayOnly, bothDays] }
const twice = { blocks: [['Monday', 'Wednesday']], trainers: [bothDays] }

test('Owner removes and restores availability without losing the package, date, client or remarks', async ({ page }) => {
  await checkPreviews(page, checkReset, [twice, twice])
})

test('Changing to 24 sessions requires a second day and removes the Monday-only Trainer', async ({ page }) => {
  await checkPreviews(page, checkCadence, [weekly, { blocks: [['Monday'], ['Wednesday']], trainers: [bothDays], expand: true }])
})

test('No Sunday match blocks review until the Owner replaces that time with Monday', async ({ page }) => {
  await checkPreviews(page, (page, plan) =>
    checkNoMatches(page, plan, async () => (await read(page, '/api/directory')).clients),
  [{ blocks: [['Sunday']], trainers: [] }, weekly])
})

test('Client review shows the entered details, chosen Trainer and four Edit actions before any save', async ({ page }) => {
  await checkPreviews(page, async (page, plan) => {
    await page.goto('/#/clients/new')
    await checkClientReview(page, plan)
  }, [weekly])
})
