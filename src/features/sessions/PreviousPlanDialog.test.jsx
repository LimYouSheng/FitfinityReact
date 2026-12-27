import { useState } from 'react'
import { ConfirmationRefreshing } from '../../hooks/useDialogReturn.js'
import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import PreviousPlanDialog from './PreviousPlanDialog.jsx'

afterEach(cleanup)
const source = { date: '2026-10-01', items: [{ id: 'one', name: 'Squat', weight: '12 kg', reps: '8', rounds: '3', rest: '60s', customDetails: [{ id: 'detail', value: 'Slow descent' }] }] }
function show(onCopy = vi.fn().mockResolvedValue({}), value = { source }) {
  const onEnd = vi.fn(), onBegin = vi.fn()
  render(<PreviousPlanDialog available onPreview={async () => value} onCopy={onCopy} onBegin={onBegin} onEnd={onEnd} />)
  return { onCopy, onEnd, onBegin }
}
it('shows the prescribed count and rest text for a single repetition', async () => {
  const item = { id: 'one', name: 'Squat', reps: '1', rounds: '1', rest: '2 min' }
  show(undefined, { source: { ...source, items: [item] } })
  fireEvent.click(screen.getByRole('button', { name: 'Previous Plan' }))
  expect(await screen.findByText('1 rep · 1 round · 2 min rest')).toBeVisible()
})

it('previews ordered prescriptions without writing until explicit replacement confirmation', async () => {
  const onCopy = vi.fn(), onEnd = vi.fn()
  let finish
  function CopyAndRefresh({ refreshed }) {
    const [refreshing, setRefreshing] = useState(false)
    return <ConfirmationRefreshing value={refreshing && !refreshed}>
      <PreviousPlanDialog available onPreview={async () => ({ source })} onCopy={async value => {
        onCopy(value)
        await new Promise(resolve => { finish = resolve })
        setRefreshing(true)
      }} onBegin={() => {}} onEnd={onEnd} />
    </ConfirmationRefreshing>
  }
  const view = render(<CopyAndRefresh />)
  fireEvent.click(screen.getByRole('button', { name: 'Previous Plan' }))
  expect(await screen.findByText('Slow descent')).toBeVisible()
  expect(screen.getByText(/Videos remain with their original session/)).toBeVisible()
  expect(onCopy).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Replace Plan' }))
  expect(screen.getByRole('button', { name: 'Saving' })).toBeDisabled()
  finish()
  await waitFor(() => expect(onEnd).toHaveBeenCalledTimes(1))
  expect(screen.getByText('Slow descent')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Saving' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  view.rerender(<CopyAndRefresh refreshed />)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onCopy).toHaveBeenCalledWith({ source })
})
it('no-source preview offers no replacement action', async () => {
  const { onCopy } = show(undefined, { source: null })
  fireEvent.click(screen.getByRole('button', { name: 'Previous Plan' }))
  expect(await screen.findByText('No previous exercise plan is available.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Replace Plan' })).toBeNull()
  expect(onCopy).not.toHaveBeenCalled()
})
it('dismisses a lost copy and restores the same preview without submitting it on reopen', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('Lost')).mockResolvedValueOnce({})
  const { onEnd } = show(save)
  fireEvent.click(screen.getByRole('button', { name: 'Previous Plan' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Replace Plan' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Lost')
  for (const name of ['Cancel', 'Close dialog']) {
    const close = screen.getByRole('button', { name })
    expect(close).toBeEnabled()
    fireEvent.click(close)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Previous Plan' }))
    expect(await screen.findByText('Slow descent')).toBeVisible()
    expect(save).toHaveBeenCalledOnce()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Replace Plan' }))
  await waitFor(() => expect(onEnd).toHaveBeenCalledTimes(3))
  expect(save.mock.calls[1][0].source).toEqual(save.mock.calls[0][0].source)
})
