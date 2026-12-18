import { expect } from '@playwright/test'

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
