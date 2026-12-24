import { act, cleanup } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from '../test/renderWithNotifications.jsx'
import FailureFeedback from './FailureFeedback.jsx'
import { PORTAL_NAVIGATION } from '../hooks/usePortalData.js'

afterEach(cleanup)
it('recovers only the failed page being revisited, not the page being left', async () => {
  history.replaceState(null, '', '/#/clients')
  const recover = vi.fn()
  render(<FailureFeedback error="Unavailable" reading onRecover={recover} />)
  await act(async () => window.dispatchEvent(new CustomEvent(PORTAL_NAVIGATION, { detail: { path: 'trainers' } })))
  expect(recover).not.toHaveBeenCalled()
  await act(async () => window.dispatchEvent(new CustomEvent(PORTAL_NAVIGATION, { detail: { path: 'clients', reselect: true } })))
  expect(recover).toHaveBeenCalledTimes(1)
  await act(async () => window.dispatchEvent(new Event('online')))
  expect(recover).toHaveBeenCalledTimes(2)
})
