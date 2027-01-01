import { expect } from '@playwright/test'
import { expandFilters } from './expand-filters.js'

// Keep these expectations independent of the app's capability and navigation code.
const tabs = {
  ownerViewingClient: ['Overview', 'Health & Assessments', 'Package', 'Session History', 'Upcoming Sessions', 'Progress'],
  ownerViewingTrainer: ['Overview', 'Permissions', 'Availability', 'Assigned Clients', 'Security'],
  managerViewingTrainer: ['Overview', 'Permissions', 'Availability', 'Assigned Clients'],
  trainerSelf: ['Overview', 'Permissions', 'Availability'],
  ownerViewingAdmin: ['Overview', 'Permissions', 'Security'],
}

export async function expectProfileTabs(page, view) {
  // Phone uses the same list inside a collapsed menu.
  await expect(page.locator('.profile-tabs .profile-link')).toHaveText(tabs[view])
}

export async function expectAssignedFrequencies(page) {
  await expandFilters(page)
  const frequency = page.getByLabel('Filter assigned clients by frequency', { exact: true })
  await expect(frequency).toBeVisible()
  await expect(frequency.locator('option')).toHaveText([
    'All frequencies', 'Once per week', 'Twice per week',
    '3 times per week', '4 times per week', '5 times per week', '6 times per week', '7 times per week',
  ])
}
