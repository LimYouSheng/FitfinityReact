import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { PortalData } from '../../hooks/usePortalData.js'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import ClientEditableText from './ClientEditableText.jsx'

afterEach(cleanup)

it('restores the original draft and reviewed version after remount, and clears only on confirmed save', async () => {
  const drafts = new Map()
  const recovery = { get: key => drafts.get(key), set: (key, value) => drafts.set(key, value), remove: key => drafts.delete(key) }
  const onSave = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({})
  function Editor() {
    const [editing, setEditing] = useState(false)
    return <ClientEditableText title="Remarks" value="Stored" editable multiline version={3} recoveryKey="client/one/remarks" editing={editing} onBeginEdit={() => setEditing(true)} onEndEdit={() => setEditing(false)} onSave={onSave} />
  }
  const show = () => render(<PortalData.Provider value={{ draftRecovery: recovery }}><ActionConfirmationProvider><Editor /></ActionConfirmationProvider></PortalData.Provider>)
  const first = show()
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Remarks' }), { target: { value: 'Unsaved private draft' } })
  first.unmount()
  show()
  expect(screen.getByRole('status')).toHaveTextContent('unsaved draft')
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }))
  expect(screen.getByRole('textbox', { name: 'Remarks' })).toHaveValue('Unsaved private draft')
  for (let attempt = 0; attempt < 2; attempt++) {
    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Confirm', description: 'Save Changes', exact: true })) })
    if (!attempt) expect(screen.getByRole('textbox', { name: 'Remarks' })).toHaveValue('Unsaved private draft')
  }
  await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument())
  expect(onSave).toHaveBeenLastCalledWith('Unsaved private draft', { expectedVersion: 3 })
  expect(drafts.size).toBe(0)
})

it('opens the original unconfirmed note on Edit without reusing a newer version or sending on open', async () => {
  const onSave = vi.fn().mockResolvedValue({})
  const pendingNote = () => ({ draft: 'Original remarks', expectedVersion: 2 })
  function Editor() {
    const [editing, setEditing] = useState(false)
    return <ClientEditableText title="Remarks" value="Stored" editable multiline version={3} pendingNote={pendingNote} editing={editing}
      onBeginEdit={() => setEditing(true)} onEndEdit={() => setEditing(false)} onSave={onSave} />
  }
  render(<ActionConfirmationProvider><Editor /></ActionConfirmationProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.getByRole('textbox')).toHaveValue('Original remarks')
  expect(screen.getByRole('textbox')).toBeDisabled()
  expect(onSave).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith('Original remarks', { expectedVersion: 2, retryOnly: true }))
})

it('retains overlong pasted remarks for correction and permits the exact Unicode limit or a cleared note', () => {
  const onSave = vi.fn()
  render(<ActionConfirmationProvider><ClientEditableText title="Remarks" value="Existing note" editable multiline editing onSave={onSave} /></ActionConfirmationProvider>)
  const field = screen.getByRole('textbox', { name: 'Remarks' })
  const save = screen.getByRole('button', { name: 'Save' })
  const limit = '🙂'.repeat(10000)
  fireEvent.change(field, { target: { value: limit + 'x' } })
  expect(field).toHaveValue(limit + 'x')
  expect(field).toHaveAccessibleDescription(/10,000/)
  expect(save).toBeDisabled()
  fireEvent.click(save)
  expect(onSave).not.toHaveBeenCalled()
  for (const value of [limit, '']) {
    fireEvent.change(field, { target: { value } })
    expect(save).toBeEnabled()
    expect(screen.queryByRole('alert')).toBeNull()
  }
})
