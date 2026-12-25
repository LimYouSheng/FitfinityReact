import { render } from '../test/renderWithNotifications.jsx'
import { useState } from 'react'
import { clientNoteCommands } from '../services/apiClientNotes.js'
import { confirmReceipt } from '../services/confirmReceipt.js'
import { profileRecoveryCommands } from '../services/apiProfileRecovery.js'
import { directoryId } from '../test/directory.js'
import ClientEditableText from '../features/clients/ClientEditableText.jsx'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ActionConfirmationProvider } from './ActionConfirmationProvider.jsx'
import { ProfileSaveRecoveryPanel } from './ProfileSaveRecovery.jsx'

afterEach(cleanup)
const view = props => <ActionConfirmationProvider><ProfileSaveRecoveryPanel {...props} /></ActionConfirmationProvider>

it('checks on navigation without writing or showing a second action', async () => {
  const services = { recoverProfileSaves: vi.fn().mockResolvedValue({ pending: [{ kind: 'notes', label: 'Notes' }], recovered: false }), resumeProfileSave: vi.fn().mockResolvedValue({}) }
  const onRecovered = vi.fn()
  render(view({ services, generation: 1, onRecovered }))
  window.dispatchEvent(new CustomEvent('fitfinity:navigation', { detail: { path: location.hash } }))
  await waitFor(() => expect(services.recoverProfileSaves).toHaveBeenCalledTimes(2))
  expect(services.resumeProfileSave).not.toHaveBeenCalled()
  expect(screen.queryByRole('button')).toBeNull()
  services.recoverProfileSaves.mockResolvedValue({ pending: [], recovered: true })
  window.dispatchEvent(new CustomEvent('fitfinity:navigation'))
  await waitFor(() => expect(onRecovered).toHaveBeenCalledTimes(1))
  expect(services.resumeProfileSave).not.toHaveBeenCalled()
  expect(screen.queryByRole('button')).toBeNull()
})

it('ignores late recovery results from an old login', async () => {
  let resolve
  const services = { recoverProfileSaves: vi.fn().mockReturnValueOnce(new Promise(done => { resolve = done })).mockResolvedValue({ pending: [], recovered: false }) }
  const onRecovered = vi.fn()
  const { rerender } = render(view({ services, generation: 1, onRecovered }))
  rerender(view({ services, generation: 2, onRecovered }))
  resolve({ pending: [{ kind: 'notes', label: 'Notes' }], recovered: true })
  await waitFor(() => expect(services.recoverProfileSaves).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole('button', { name: 'Save Notes' })).toBeNull()
  expect(onRecovered).not.toHaveBeenCalled()
})

it('renders nothing for demo services without a login generation or recovery capability', () => {
  const { container } = render(view({ services: {}, onRecovered: vi.fn() }))
  expect(container).toBeEmptyDOMElement()
})

it('leaves receipt ownership with an active editor until Cancel releases it', async () => {
  const services = { recoverProfileSaves: vi.fn().mockResolvedValue({ pending: [{ kind: 'packages', label: 'Package Setup' }], recovered: false }) }
  const onRecovered = vi.fn()
  const { rerender } = render(view({ services, generation: 1, onRecovered, editing: true }))
  expect(services.recoverProfileSaves).not.toHaveBeenCalled()
  rerender(view({ services, generation: 1, onRecovered, editing: false }))
  await waitFor(() => expect(services.recoverProfileSaves).toHaveBeenCalledTimes(1))
  expect(onRecovered).not.toHaveBeenCalled()
})

it.each(['before', 'during'])('accepts a note receipt arriving %s a reopened editor confirms without posting again', async timing => {
  const id = directoryId(7)
  const receipt = Promise.withResolvers()
  const http = { get: vi.fn(() => receipt.promise), post: vi.fn().mockRejectedValue(new Error('Offline')), confirmReceipt }
  const notes = clientNoteCommands(http, async () => ({ user: { role: 'owner' }, sessionGeneration: 1 }))
  const save = vi.fn((remarks, reviewed) => notes({ id, patch: { remarks }, reviewed }, 1))
  await expect(notes({ id, patch: { remarks: 'Retained' }, reviewed: { expectedVersion: 1 } }, 1)).rejects.toMatchObject({ commandPending: true })
  const recovery = profileRecoveryCommands({ notes: { label: 'Notes', command: notes.recovery } })
  const recovered = vi.fn()
  const services = { recoverProfileSaves: () => recovery.read(1) }
  const submit = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  }
  function Profile() {
    const [editing, setEditing] = useState(false)
    const pendingNote = () => {
      const draft = notes.recovery.pendingInput(1)
      return draft ? { draft: draft.patch.remarks, expectedVersion: draft.expectedVersion } : null
    }
    return <ActionConfirmationProvider>
      <ProfileSaveRecoveryPanel generation={1} services={services} editing={editing} onRecovered={recovered} />
      <ClientEditableText value="Stored" multiline title="Remarks" editable editing={editing} onBeginEdit={() => setEditing(true)}
        onEndEdit={() => setEditing(false)} pendingNote={pendingNote} onSave={save} />
    </ActionConfirmationProvider>
  }
  render(<Profile />)
  await waitFor(() => expect(http.get).toHaveBeenCalledOnce())
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.getByLabelText('Remarks')).toHaveValue('Retained')
  expect(screen.getByLabelText('Remarks')).toBeDisabled()
  if (timing === 'during') {
    submit()
    await waitFor(() => expect(save).toHaveBeenCalledOnce())
  }
  await act(async () => receipt.resolve({ id, version: 2 }))
  expect(notes.recovery.hasPending(1)).toBe(false)
  if (timing === 'before') submit()
  await waitFor(() => expect(save).toHaveBeenCalledOnce())
  await expect(save.mock.results[0].value).resolves.toEqual({ id, version: 2 })
  expect(http.get).toHaveBeenCalledOnce()
  expect(http.post).toHaveBeenCalledOnce()
  expect(recovered).not.toHaveBeenCalled()
  expect(await screen.findByRole('button', { name: 'Edit' })).toBeEnabled()
})
