import { directoryData, directoryId, onboardingPolicy } from '../src/test/directory.js'
import { expect, passwordSignIn, verifyAuthenticator } from './auth-api-fixture.js'
import { signOut } from './staff-navigation.js'

export { expect, test } from './auth-api-fixture.js'

// macOS uses the staff bundle and controlled HTTP. The corresponding tests-api
// journeys exercise the same controls with FastAPI and an isolated database.
export async function signIn(page, { state }) {
  await passwordSignIn(page, state.user.email)
  await expect(page.getByRole('heading', { name: 'Multi-factor authentication', exact: true })).toBeFocused()
  await verifyAuthenticator(page)
  const shell = page.locator('.portal-shell')
  await expect(shell).toHaveAttribute('data-user-id', state.user.id)
  await expect(shell).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator('.role-switcher')).toHaveCount(0)
}

export async function openNavigation(page, staffApi) {
  const { state, origin } = staffApi
  state.step = 'SOFTWARE_TOKEN_MFA'
  state.directory = {
    ...directoryData(), clientOnboardingPolicy: onboardingPolicy,
    personalMessages: true, sessionReads: true, remunerationWorkflows: true,
    exerciseLibraryWorkflows: true, contentWorkflows: true, clientPersonalWrites: true,
    clientAssessmentWorkflows: true, sessionOutcomeWrites: true,
  }
  state.messageRecords = []
  await page.goto(origin)
  await signIn(page, staffApi)
}

export async function switchToTrainer(page, staffApi) {
  await signOut(page)
  const { state } = staffApi
  expect(state.signedIn).toBe(false)
  const [trainer] = state.directory.trainers
  state.user = { id: directoryId(80), role: 'trainer', name: trainer.name, trainerId: trainer.id, email: trainer.email }
  state.directory = {
    ...directoryData(), clientOnboardingPolicy: onboardingPolicy, viewerId: state.user.id, packages: [],
    personalMessages: true, sessionReads: true, remunerationWorkflows: true,
  }
  await signIn(page, staffApi)
}
