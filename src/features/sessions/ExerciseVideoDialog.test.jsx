import { render } from '../../test/renderWithNotifications.jsx'
import { useLayoutEffect } from 'react'
import { act, cleanup, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ExerciseVideoDialog from './ExerciseVideoDialog.jsx'
import { prepareExerciseVideo, readVideoDuration } from './exerciseVideo.js'

vi.mock('./exerciseVideo.js', async original => ({
  ...await original(), prepareExerciseVideo: vi.fn(), readVideoDuration: vi.fn(),
}))
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function setupVideoEnvironment() {
  vi.stubGlobal('MediaRecorder', class {})
  vi.stubGlobal('HTMLCanvasElement', { prototype: { captureStream: vi.fn() } })
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:synthetic' }
    static revokeObjectURL() {}
  })
  readVideoDuration.mockReset().mockResolvedValue(1)
  prepareExerciseVideo.mockReset().mockImplementation(async (_file, _lines, _progress, options) => ({
    blob: new Blob(['converted'], { type: 'video/webm' }), duration: 1, audioIncluded: options.includeAudio,
  }))
}

function setup() {
  setupVideoEnvironment()
  const onSaved = vi.fn().mockResolvedValue(undefined)
  render(<ExerciseVideoDialog open sessionId="session" exercise={{ id: 'exercise', name: 'Squat' }} onLoad={vi.fn()} onSaved={onSaved} onCancel={vi.fn()} />)
  return onSaved
}
async function choose(file = new File(['original'], 'test.webm', { type: 'video/webm' })) {
  fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [file] } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save Video' })).toBeEnabled())
}

it('warns before recording or preparing video if the planned details exceed the caption limit', () => {
  setupVideoEnvironment()
  const saved = vi.fn()
  render(<ExerciseVideoDialog open sessionId="session" exercise={{ id: 'exercise', name: 'Squat', customDetails: ['x'.repeat(10000)] }} onLoad={vi.fn()} onSaved={saved} onCancel={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Record new video for Squat' }))
  expect(screen.getByRole('alert')).toHaveTextContent('10,000 characters')
  expect(screen.queryByLabelText('Camera preview')).toBeNull()
  fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [new File(['x'], 'test.webm', { type: 'video/webm' })] } })
  expect(readVideoDuration).not.toHaveBeenCalled()
  expect(saved).not.toHaveBeenCalled()
})

describe('session video audio selection', () => {
  it('defaults to silent conversion and saves the prepared audio setting', async () => {
    const saved = setup()
    expect(screen.getByRole('dialog', { name: 'Squat' })).toBeVisible()
    expect(screen.getByText('Add a video for this exercise')).toBeVisible()
    expect(screen.getByText('Maximum video length: 1 minute')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Close', exact: true })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close dialog' })).toBeEnabled()
    expect(screen.getByRole('checkbox')).not.toBeChecked()
    await choose()
    expect(screen.queryByRole('checkbox')).toBeNull()
    await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith(expect.any(Blob), expect.objectContaining({ audioIncluded: false, processingStatus: 'complete' })))
  })
  it('preserves the opted-in setting through conversion and save', async () => {
    const saved = setup()
    fireEvent.click(screen.getByRole('checkbox'))
    const source = new File([new Uint8Array(12 * 1024 * 1024)], 'camera.mp4', { type: 'video/mp4' })
    await choose(source)
    expect(prepareExerciseVideo).toHaveBeenCalledWith(source, expect.any(Array), expect.any(Function), expect.objectContaining({ includeAudio: true }))
    expect(screen.getByText('0:01 attached')).toBeVisible()
    expect(document.querySelector('.exercise-video-meta')).toBeNull()
    await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith(expect.any(Blob), expect.objectContaining({ audioIncluded: true, processingStatus: 'complete' })))
  })
  it('labels conversion failure honestly and never claims the option was applied', async () => {
    const saved = setup()
    const original = new File([new Uint8Array(10 * 1024 * 1024)], 'original.webm', { type: 'video/webm' })
    prepareExerciseVideo.mockRejectedValue(new Error('Unsupported codec'))
    fireEvent.click(screen.getByRole('checkbox'))
    await choose(original)
    expect(screen.getByText(/with any audio and no added captions/)).toBeVisible()
    expect(screen.getByText(/Conversion failed/)).toHaveTextContent('Save Video will upload the original')
    expect(screen.getByText(/with any audio/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Prepare Video' })).toBeNull()
    expect(saved).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Save Video' }))
    await waitFor(() => expect(saved).toHaveBeenCalledWith(original, expect.objectContaining({ audioIncluded: null, processingStatus: 'deferred' })))
    expect(saved.mock.calls[0][0]).toBe(original)
  })
  it('reprocesses an oversized clip with Save Video and never uploads the oversized original', async () => {
    const saved = setup()
    prepareExerciseVideo.mockRejectedValue(new Error('Unsupported codec'))
    const file = new File([new Uint8Array(12 * 1024 * 1024)], 'camera.mp4', { type: 'video/mp4' })
    fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [file] } })
    expect(await screen.findByRole('alert')).toHaveTextContent('Video must be 10 MB or smaller.')
    expect(screen.queryByRole('button', { name: 'Prepare Video' })).toBeNull()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save Video' })))
    expect(prepareExerciseVideo).toHaveBeenCalledTimes(2)
    expect(prepareExerciseVideo).toHaveBeenLastCalledWith(file, expect.any(Array), expect.any(Function), expect.objectContaining({ includeAudio: false }))
    expect(screen.getByRole('alert')).toHaveTextContent('Video must be 10 MB or smaller.')
    expect(saved).not.toHaveBeenCalled()
  })
  it('rejects a native camera recording longer than one minute before conversion', async () => {
    const saved = setup()
    readVideoDuration.mockResolvedValue(61)
    const callsBefore = prepareExerciseVideo.mock.calls.length
    fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [new File(['x'], 'camera.mp4', { type: 'video/mp4' })] } })
    expect(await screen.findByRole('alert')).toHaveTextContent(/1 minute/)
    expect(prepareExerciseVideo.mock.calls).toHaveLength(callsBefore)
    expect(screen.queryByRole('button', { name: 'Save Video' })).not.toBeInTheDocument()
    expect(saved).not.toHaveBeenCalled()
  })
  it('cancels preparation without presenting a late result for saving', async () => {
    setup()
    let finish
    prepareExerciseVideo.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [new File(['x'], 'test.webm', { type: 'video/webm' })] } })
    await waitFor(() => expect(finish).toBeTypeOf('function'))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    finish({ blob: new Blob(['late']), duration: 1, audioIncluded: false })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save Video' })).not.toBeInTheDocument())
  })
})

it('requires explicit consent for the original and allows conversion after cancelling and reselecting', async () => {
  setupVideoEnvironment()
  const saved = vi.fn(), cancel = vi.fn()
  const props = { sessionId: 'session', exercise: { id: 'exercise', name: 'Squat' }, onSaved: saved, onCancel: cancel }
  const view = render(<ExerciseVideoDialog open {...props} />)
  const original = new File(['camera-original'], 'camera.mp4', { type: 'video/mp4' })
  prepareExerciseVideo.mockRejectedValueOnce(new Error('Encoder interrupted'))
  await choose(original)
  expect(screen.getByText(/with any audio/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Prepare Video' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(cancel).toHaveBeenCalledOnce()
  expect(saved).not.toHaveBeenCalled()
  view.rerender(<ExerciseVideoDialog open={false} {...props} />)
  view.rerender(<ExerciseVideoDialog open {...props} />)
  let finish
  prepareExerciseVideo.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [original] } })
  await waitFor(() => expect(finish).toBeTypeOf('function'))
  expect(screen.queryByRole('button', { name: 'Save Video' })).not.toBeInTheDocument()
  expect(saved).not.toHaveBeenCalled()
  expect(prepareExerciseVideo).toHaveBeenLastCalledWith(original, expect.any(Array), expect.any(Function), expect.objectContaining({ includeAudio: false }))
  const converted = new Blob(['converted'], { type: 'video/webm' })
  await act(async () => finish({ blob: converted, duration: 1, audioIncluded: false }))
  expect(screen.queryByText(/Conversion failed/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Prepare Video' })).not.toBeInTheDocument()
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith(converted, expect.objectContaining({ processingStatus: 'complete', audioIncluded: false })))
})


it.each(['missing', 'failed'])('keeps removal and navigation recovery available after a %s saved preview', async outcome => {
  history.replaceState(null, '', '/#/sessions/session')
  let finish
  const onLoad = vi.fn(() => new Promise((resolve, reject) => { finish = outcome === 'failed' ? reject : resolve }))
  const onRemoved = vi.fn().mockResolvedValue(undefined)
  const onSaved = vi.fn()
  render(<ExerciseVideoDialog open sessionId="session" exercise={{ id: 'exercise', name: 'Squat', videoAttached: true }}
    onLoad={onLoad} onSaved={onSaved} onRemoved={onRemoved} onCancel={vi.fn()} />)
  expect(screen.getByText(/Loading saved video…/)).toBeVisible()
  finish(outcome === 'failed' ? new Error('Preview download failed') : null)
  expect(await screen.findByText('Waiting for content…')).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  fireEvent(window, new CustomEvent('fitfinity:navigation', { detail: { path: 'clients' } }))
  expect(onLoad).toHaveBeenCalledTimes(1)
  fireEvent(window, new CustomEvent('fitfinity:navigation', { detail: { path: 'sessions/session' } }))
  await waitFor(() => expect(onLoad).toHaveBeenCalledTimes(2))
  fireEvent.click(screen.getByRole('button', { name: 'Remove saved video' }))
  expect(onRemoved).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Remove Video', exact: true }))
  await waitFor(() => expect(onRemoved).toHaveBeenCalledTimes(1))
  expect(onSaved).not.toHaveBeenCalled()
})

it.each(['loaded', 'missing', 'failed'])('blocks replacement until removal after a late %s saved-video load', async outcome => {
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:stored'), revokeObjectURL: vi.fn() })
  let finish
  const onLoad = vi.fn(() => new Promise((resolve, reject) => { finish = outcome === 'failed' ? reject : resolve }))
  const onSaved = vi.fn(), onRemoved = vi.fn()
  render(<ExerciseVideoDialog open sessionId="session" exercise={{ id: 'exercise', name: 'Squat', videoAttached: true }}
    onLoad={onLoad} onSaved={onSaved} onRemoved={onRemoved} onCancel={vi.fn()} />)
  expect(screen.getByText(/Loading saved video/)).toBeVisible()
  expect(screen.queryByLabelText('Attach video for Squat')).toBeNull()
  await act(async () => { finish(outcome === 'failed' ? new Error('Late saved download failed') : outcome === 'missing' ? null : new Blob(['stored'])) })
  if (outcome === 'loaded') expect(document.querySelector('video')).toHaveAttribute('src', 'blob:stored')
  else expect(screen.getByText('Waiting for content…')).toBeVisible()
  expect(screen.queryByLabelText('Attach video for Squat')).toBeNull()
  expect(screen.queryByRole('checkbox')).toBeNull()
  expect(screen.getByRole('button', { name: 'Remove saved video' })).toBeEnabled()
  expect(onSaved).not.toHaveBeenCalled()
  expect(onRemoved).not.toHaveBeenCalled()
})

it.each(['cancel', 'failure'])('preserves the saved clip when removal ends in %s', async outcome => {
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:stored'), revokeObjectURL: vi.fn() })
  const onRemoved = vi.fn().mockRejectedValue(new Error('Removal failed.'))
  render(<ExerciseVideoDialog open sessionId="session" exercise={{ id: 'exercise', name: 'Squat', videoAttached: true }}
    onLoad={vi.fn().mockResolvedValue(new Blob(['stored']))} onSaved={vi.fn()} onRemoved={onRemoved} onCancel={vi.fn()} />)
  await screen.findByRole('button', { name: 'Play video' })
  fireEvent.click(screen.getByRole('button', { name: 'Remove saved video' }))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: outcome === 'cancel' ? 'Cancel' : 'Remove Video', exact: true })))
  if (outcome === 'failure') expect(await screen.findByRole('alert')).toHaveTextContent('Removal failed.')
  expect(onRemoved).toHaveBeenCalledTimes(outcome === 'failure' ? 1 : 0)
  expect(screen.queryByLabelText('Attach video for Squat')).toBeNull()
  expect(document.querySelector('video')).toHaveAttribute('src', 'blob:stored')
})

it('retains a file selected as the dialog opens before passive effects flush', async () => {
  setupVideoEnvironment()
  vi.stubGlobal('MediaRecorder', undefined)
  const saved = vi.fn().mockResolvedValue(undefined)
  const file = new File(['original'], 'immediate.webm', { type: 'video/webm' })
  function SelectOnOpen() {
    useLayoutEffect(() => {
      // Dispatch inside the mounting act, before passive effects can register.
      const input = screen.getByLabelText('Attach video for Squat')
      input.dispatchEvent(createEvent.change(input, { target: { files: [file] } }))
    }, [])
    return <ExerciseVideoDialog open sessionId="session" exercise={{ id: 'exercise', name: 'Squat' }} onLoad={vi.fn()} onSaved={saved} onCancel={vi.fn()} />
  }
  await act(async () => { render(<SelectOnOpen />) })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save Video' })).toBeEnabled())
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save Video' })) })
  await waitFor(() => expect(saved).toHaveBeenCalledWith(file, expect.objectContaining({ name: 'immediate.webm', processingStatus: 'deferred', audioIncluded: null })))
})

it('explains unsupported in-app recording and still accepts an attachment', async () => {
  const saved = setup()
  vi.stubGlobal('MediaRecorder', undefined)
  fireEvent.click(screen.getByLabelText('Record new video for Squat'))
  expect(screen.getByRole('alert')).toHaveTextContent('This browser cannot record in OneFitfinity — use Attach to choose a saved video.')
  expect(screen.queryByRole('button', { name: 'Save Video' })).not.toBeInTheDocument()
  expect(saved).not.toHaveBeenCalled()
  const file = new File(['camera-original'], 'camera.mp4', { type: 'video/mp4' })
  prepareExerciseVideo.mockRejectedValue(new Error('Encoder unavailable'))
  fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [file] } })
  expect(await screen.findByText('0:01 attached')).toBeVisible()
  expect(screen.queryByText(/cannot record in OneFitfinity/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Save Video' }))
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith(file, expect.objectContaining({
    processingStatus: 'deferred', audioIncluded: null, source: 'attached',
  })))
})

it.each([[0, 'positive duration'], [61, '1 minute']])('rejects a recording of %i seconds without an encoder and accepts a valid replacement', async (seconds, message) => {
  const saved = setup()
  vi.stubGlobal('MediaRecorder', undefined)
  readVideoDuration.mockResolvedValueOnce(seconds).mockResolvedValueOnce(60)
  const camera = screen.getByLabelText('Attach video for Squat')
  await act(async () => fireEvent.change(camera, { target: { files: [new File(['long'], 'long.mp4', { type: 'video/mp4' })] } }))
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(screen.queryByRole('button', { name: 'Save Video' })).not.toBeInTheDocument()
  expect(saved).not.toHaveBeenCalled()
  const original = new File(['valid'], 'valid.mp4', { type: 'video/mp4' })
  fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [original] } })
  fireEvent.click(await screen.findByRole('button', { name: 'Save Video' }))
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith(original, expect.objectContaining({
    duration: 60, audioIncluded: null, processingStatus: 'deferred', source: 'attached',
  })))
})

it('keeps the retained clip and only the normal action when an upload is uncertain', async () => {
  setupVideoEnvironment()
  const candidate = { blob: new Blob(['recording']), duration: 1, processed: true }
  const first = { id: 'first', name: 'Squat', candidate }, second = { id: 'second', name: 'Row', remove: true }
  const pending = Promise.withResolvers()
  const props = { sessionId: 'session', uncertain: true, onRecover: vi.fn(() => pending.promise), onSaved: vi.fn() }
  const dialog = render(<ExerciseVideoDialog {...props} open exercise={first} />)
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('alert')).toHaveTextContent('Save not confirmed')
  expect(within(screen.getByRole('dialog')).queryByText(/Save not confirmed/)).not.toBeInTheDocument()
  expect(document.querySelector('video')).toHaveAttribute('src', 'blob:synthetic')
  expect(screen.queryByRole('button', { name: /check original|resume|retry/i })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Save Video' }))
  expect(screen.getByRole('button', { name: 'Saving' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Saving' }))
  await act(async () => pending.resolve(null))
  expect(screen.getByRole('button', { name: 'Save Video' })).toBeEnabled()
  expect(props.onRecover).toHaveBeenCalledOnce()
  expect(props.onSaved).not.toHaveBeenCalled()
  dialog.rerender(<ExerciseVideoDialog {...props} open={false} exercise={null} />)
  dialog.rerender(<ExerciseVideoDialog {...props} open exercise={second} />)
  expect(screen.queryByRole('button', { name: 'Save Video' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Remove Video' })).toBeEnabled()
  expect(document.querySelector('video')).toBeNull()
  expect(props.onRecover).toHaveBeenCalledOnce()
})

it('retains slow metadata past the old cutoff and retries the same recording after a read failure', async () => {
  const saved = setup()
  vi.useFakeTimers()
  let rejectMetadata
  readVideoDuration.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectMetadata = reject }))
  const before = prepareExerciseVideo.mock.calls.length
  const file = new File([new Uint8Array(11 * 1024 * 1024)], 'private-camera.mp4', { type: 'video/mp4' })
  await act(async () => {
    fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [file] } })
    await vi.advanceTimersByTimeAsync(1501)
  })
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByText('Reading video details…')).toBeVisible()
  expect(prepareExerciseVideo.mock.calls).toHaveLength(before)
  await act(async () => rejectMetadata(new Error('Metadata read failed')))
  expect(screen.getByRole('alert')).toHaveTextContent('retry reading this unsaved recording')
  expect(saved).not.toHaveBeenCalled()
  readVideoDuration.mockResolvedValueOnce(1)
  expect(screen.queryByRole('button', { name: 'Prepare Video' })).toBeNull()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save Video' })))
  expect(prepareExerciseVideo).toHaveBeenLastCalledWith(file, expect.any(Array), expect.any(Function), expect.any(Object))
  expect(screen.getByRole('button', { name: 'Save Video' })).toBeEnabled()
  expect(saved).toHaveBeenCalledTimes(1)
  expect(saved.mock.calls[0][1]).toMatchObject({ processingStatus: 'complete', source: 'attached' })
})


it('automatically saves one prepared clip and blocks duplicate actions while awaiting confirmation', async () => {
  const saved = setup()
  let confirm
  saved.mockImplementation(() => new Promise(resolve => { confirm = resolve }))
  fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [new File(['source'], 'clip.webm', { type: 'video/webm' })] } })
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
  expect(screen.getByRole('button', { name: 'Saving' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Close dialog' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Saving' }).querySelector('.saving-spinner')).toHaveAttribute('aria-hidden', 'true')
  fireEvent.click(screen.getByRole('button', { name: 'Saving' }))
  expect(saved).toHaveBeenCalledTimes(1)
  await act(async () => confirm())
  expect(saved).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('button', { name: /trace/i })).not.toBeInTheDocument()
})

it('retains prepared bytes when automatic save fails without falling back to the original', async () => {
  const saved = setup()
  saved.mockRejectedValue(new Error('Save not confirmed for this recording.'))
  fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [new File(['source'], 'clip.webm', { type: 'video/webm' })] } })
  expect(await screen.findByRole('alert')).toHaveTextContent('Save not confirmed')
  expect(saved).toHaveBeenCalledTimes(1)
  expect(saved.mock.calls[0][1].processingStatus).toBe('complete')
  expect(screen.queryByText(/with any audio and no added captions/)).not.toBeInTheDocument()
  expect(document.querySelector('video')).toHaveAttribute('src', 'blob:synthetic')
})

it('does not automatically save a late prepared result after editing authority is removed', async () => {
  setupVideoEnvironment()
  let finish
  prepareExerciseVideo.mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const props = { open: true, sessionId: 'session', exercise: { id: 'exercise', name: 'Squat' }, onSaved: vi.fn(), onCancel: vi.fn() }
  const view = render(<ExerciseVideoDialog {...props} />)
  fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [new File(['source'], 'clip.webm', { type: 'video/webm' })] } })
  await waitFor(() => expect(finish).toBeTypeOf('function'))
  view.rerender(<ExerciseVideoDialog {...props} editable={false} />)
  await act(async () => finish({ blob: new Blob(['prepared']), duration: 1, audioIncluded: false }))
  expect(props.onSaved).not.toHaveBeenCalled()
})

it.each([250, 251])('keeps the converted WebM filename within 255 characters for a %i-character stem', async length => {
  const save = setup()
  const source = new File(['source'], '🏋'.repeat(length) + '.mp4', { type: 'video/mp4' })
  fireEvent.change(screen.getByLabelText('Attach video for Squat'), { target: { files: [source] } })
  await waitFor(() => expect(save.mock.calls.length || screen.queryByRole('alert')).toBeTruthy())
  expect(save).toHaveBeenCalledOnce()
  expect(save.mock.calls[0][1].name).toBe('🏋'.repeat(250) + '.webm')
})
