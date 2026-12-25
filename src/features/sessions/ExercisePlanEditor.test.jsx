import { render } from '../../test/renderWithNotifications.jsx'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { formatTimestamp } from '../../utils/date.js'
import ExercisePlanEditor from './ExercisePlanEditor.jsx'

const exercise = {
  id: 'exercise-1', name: 'Squat', weight: '20 kg', reps: '10', rounds: '3', rest: '60 sec', videoAttached: true,
}

function show(overrides = {}) {
  const props = {
    items: [exercise], catalog: [], sessionId: 'completed-session',
    canEdit: false, canViewVideo: true, editing: false,
    onBeginEdit: vi.fn(), onEndEdit: vi.fn(), onSave: vi.fn(),
    onLoadVideo: vi.fn().mockResolvedValue(new Blob(['saved video'], { type: 'video/webm' })),
    onSaveVideo: vi.fn(), onRemoveVideo: vi.fn(), ...overrides,
  }
  return { props, ...render(<ActionConfirmationProvider><ExercisePlanEditor {...props} /></ActionConfirmationProvider>) }
}

beforeEach(() => {
  vi.stubGlobal('URL', { createObjectURL: vi.fn().mockReturnValue('blob:saved-video'), revokeObjectURL: vi.fn() })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks() })

it.each([true, false])('opens saved media without flashing creation actions while checking details (editable %s)', async mediaEditable => {
  const expiresAt = '2026-12-28T05:52:00Z'
  const review = Promise.withResolvers()
  const { props } = show({ mediaEditable, onBeginVideo: () => review.promise, onLoadVideo: () => new Promise(() => {}) })
  fireEvent.click(screen.getByRole('button', { name: /video for Squat/i }))
  const dialog = screen.getByRole('dialog')
  const bin = () => within(dialog).queryByRole('button', { name: 'Remove saved video' })
  expect(dialog.querySelector('.exercise-video-choices')).toBeNull()
  expect(dialog.querySelector('.exercise-video-placeholder .resource-spinner')).toBeVisible()
  expect(dialog.querySelector('.until .resource-loading-bar')).toBeVisible()
  if (mediaEditable) {
    expect(bin()).toBeDisabled()
    fireEvent.click(bin())
    expect(props.onRemoveVideo).not.toHaveBeenCalled()
  } else expect(bin()).toBeNull()
  review.resolve({ media: { expiresAt } })
  await waitFor(() => expect(dialog.querySelector('time')).toHaveAttribute('datetime', expiresAt))
  expect(dialog.querySelector('.exercise-video-choices,.until .resource-loading-bar')).toBeNull()
  expect(within(dialog).getByText('Loading saved video…')).toBeInTheDocument()
  if (mediaEditable) expect(bin()).toBeEnabled()
  else expect(bin()).toBeNull()
})

it('uses a known expiry immediately and waits for review before allowing removal', () => {
  const expiresAt = '2026-12-28T05:52:00Z'
  show({ mediaEditable: true, items: [{ ...exercise, video: { expiresAt } }], onBeginVideo: () => new Promise(() => {}) })
  fireEvent.click(screen.getByRole('button', { name: 'Manage video for Squat' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog.querySelector('time')).toHaveAttribute('datetime', expiresAt)
  expect(dialog.querySelector('.until .resource-loading-bar,.exercise-video-choices')).toBeNull()
  expect(within(dialog).getByRole('button', { name: 'Remove saved video' })).toBeDisabled()
})

it('keeps the read-only heading free of counts and shows one empty message', () => {
  show({ items: [] })
  expect(document.querySelector('.exercise-plan-head').textContent).toBe('Exercise Plan')
  expect(screen.getAllByText(/No exercise plan yet/)).toHaveLength(1)
  expect(screen.queryByRole('button', { name: 'Start Plan' })).not.toBeInTheDocument()
})

it('keeps invalid exercise values visible and enables saving when corrected', () => {
  const { props } = show({ canEdit: true, editing: true })
  const weight = screen.getByLabelText('Exercise 1 weight')
  const save = screen.getByRole('button', { name: 'Save' })
  fireEvent.change(weight, { target: { value: 'x'.repeat(101) } })
  expect(weight).toHaveValue('x'.repeat(101))
  expect(screen.getByRole('alert')).toHaveTextContent('100 characters for weight in exercise 1')
  expect(save).toBeDisabled()
  fireEvent.change(weight, { target: { value: 'Bodyweight' } })
  expect(save).toBeEnabled()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(props.onSave).not.toHaveBeenCalled()
})

it('confirms clearing the last saved exercise and allows cancelling before saving', async () => {
  const { props } = show({ canEdit: true, editing: true, items: [{ ...exercise, videoAttached: false }] })
  fireEvent.click(screen.getByRole('button', { name: 'Remove exercise 1 from plan' }))
  const save = screen.getByRole('button', { name: 'Save' })
  expect(save).toBeEnabled()
  fireEvent.click(save)
  const dialog = await screen.findByRole('dialog', { name: 'Save exercise plan?' })
  expect(dialog).toHaveTextContent('Remove all exercises from this session?')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(props.onSave).not.toHaveBeenCalled()
  fireEvent.click(save)
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Save exercise plan?' })).getByRole('button', { name: 'Confirm', description: 'Save Plan' }))
  await waitFor(() => expect(props.onEndEdit).toHaveBeenCalledOnce())
  expect(props.onSave).toHaveBeenCalledWith([])
})

it('opens a completed exercise video for playback without allowing edits and releases its preview when closed', async () => {
  const blob = new Blob(['retained recording'], { type: 'video/webm' })
  const expiresAt = '2026-09-16T10:15:00.000Z'
  const timeZone = 'Asia/Singapore'
  const { props } = show({
    items: [{ ...exercise, video: { expiresAt } }], timeZone,
    onLoadVideo: vi.fn().mockResolvedValue(blob),
  })
  expect(screen.queryByRole('button', { name: 'Edit exercise plan' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'View video for Squat' }))
  const dialog = screen.getByRole('dialog', { name: 'Squat' })
  await waitFor(() => expect(dialog.querySelector('video')).toHaveAttribute('src', 'blob:saved-video'))
  expect(dialog.querySelector('video')).toHaveAttribute('controls')
  expect(props.onLoadVideo).toHaveBeenCalledWith('exercise-1')
  expect(URL.createObjectURL).toHaveBeenCalledWith(blob)
  expect(dialog.querySelector('time')).toHaveAttribute('datetime', expiresAt)
  expect(dialog.querySelector('time')).toHaveTextContent(formatTimestamp(expiresAt, timeZone))
  expect(dialog.querySelector('time')).toHaveTextContent(/06:15\s*pm/i)
  expect(dialog.querySelector('time').parentElement).toHaveTextContent('Available until')
  expect(within(dialog).queryByLabelText(/Record new video|Attach video/)).toBeNull()
  expect(within(dialog).queryByRole('button', { name: /Save Video|Remove/ })).toBeNull()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:saved-video'))
  for (const action of [props.onBeginEdit, props.onSave, props.onSaveVideo, props.onRemoveVideo]) {
    expect(action).not.toHaveBeenCalled()
  }
})

it('offers read-only playback only when access is allowed and a saved video exists', () => {
  for (const overrides of [{ canViewVideo: false }, { items: [{ ...exercise, videoAttached: false }] }]) {
    const view = show(overrides)
    expect(screen.queryByRole('button', { name: /video for Squat/i })).toBeNull()
    expect(view.props.onLoadVideo).not.toHaveBeenCalled()
    expect(document.querySelectorAll('.exercise-video-saved-badge')).toHaveLength(overrides.items ? 0 : 1)
    view.unmount()
  }
  show({ canEdit: true, canViewVideo: undefined })
  const camera = screen.getByRole('button', { name: 'Manage video for Squat' })
  expect(camera).toBeEnabled()
  expect(camera).toHaveAccessibleDescription('Video saved')
  expect(camera.querySelector('.exercise-video-saved-badge')).toHaveTextContent('✓')
})

it('shows a stored-video loading failure without enabling edits and still lets the user close the dialog', async () => {
  const { props } = show({ onLoadVideo: vi.fn().mockRejectedValue(new Error('This recording has expired.')) })
  fireEvent.click(screen.getByRole('button', { name: 'View video for Squat' }))
  expect(await screen.findByText('Waiting for content…')).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
  const dialog = screen.getByRole('dialog', { name: 'Squat' })
  expect(dialog.querySelector('video')).toBeNull()
  expect(within(dialog).queryByLabelText(/Record new video|Attach video/)).toBeNull()
  expect(within(dialog).queryByRole('button', { name: /Save Video|Remove/ })).toBeNull()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(URL.createObjectURL).not.toHaveBeenCalled()
  expect(props.onSaveVideo).not.toHaveBeenCalled()
  expect(props.onRemoveVideo).not.toHaveBeenCalled()
})

it('shows every line of an original detail during edits and preserves it when only reps change', async () => {
  const detail = { id: 'legacy', value: 'Brace\tfirst\nthen lift' }
  const item = { ...exercise, customDetails: [detail] }
  const { props } = show({ canEdit: true, editing: true, items: [item] })
  expect(screen.getByLabelText('Exercise 1 details 1')).toHaveValue(detail.value)
  fireEvent.change(screen.getByLabelText('Exercise 1 reps'), { target: { value: '12' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  const dialog = await screen.findByRole('dialog', { name: 'Save exercise plan?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(props.onSave).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ reps: '12', customDetails: [detail] })]))
})
