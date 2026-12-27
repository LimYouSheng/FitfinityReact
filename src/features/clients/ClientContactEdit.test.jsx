import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { render } from '../../test/renderWithNotifications.jsx'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
import { seed } from '../../data/seed.js'
import { clientProfileDraft } from '../../app/clientOnboarding.js'
import ClientGeneralInformation from './ClientGeneralInformation.jsx'

afterEach(cleanup)
const original = { ...seed.clients[0], version: 1, notesAvailable: true,
  emergencyContact: { name: '', relationship: '', countryCode: '+65', number: '' } }
const person = { ...clientProfileDraft(original, seed.settings).people[0], version: 1, id: 'one' }

function edit(client = { ...original, people: [person] }) {
  const onUpdate = vi.fn().mockResolvedValue({})
  function Profile() {
    const [activeEditor, setActiveEditor] = useState(null)
    const [activePerson, setActivePerson] = useState(0)
    return <ActionConfirmationProvider><ClientGeneralInformation client={client} policy={seed.settings} ownerEditable
      activeEditor={activeEditor} setActiveEditor={setActiveEditor} activePerson={activePerson} setActivePerson={setActivePerson}
      onUpdate={onUpdate} /></ActionConfirmationProvider>
  }
  render(<Profile />)
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  return onUpdate
}
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }))
const confirm = async () => fireEvent.click(within(await screen.findByRole('dialog', { name: 'Save client information?' })).getByRole('button', { name: 'Confirm' }))

it('shows and saves a blank optional emergency relationship without choosing a relative', async () => {
  const update = edit()
  const relationship = screen.getByLabelText('Client emergency contact relationship')
  expect(relationship).toHaveValue('')
  fireEvent.change(relationship, { target: { value: 'Parent' } })
  fireEvent.change(relationship, { target: { value: '' } })
  expect(relationship).toHaveValue('')
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  save()
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.change(screen.getByLabelText('Client name'), { target: { value: 'New client name' } })
  save()
  await confirm()
  await waitFor(() => expect(update).toHaveBeenCalledOnce())
  expect(update.mock.calls[0][0].people[0].emergencyContact.relationship).toBe('')
})

it.each(['Client phone number', 'Client emergency contact phone number'])('highlights raw whitespace errors on %s before confirmation', label => {
  const update = edit()
  const field = screen.getByLabelText(label)
  for (const value of ['\t', ' '.repeat(33)]) {
    fireEvent.change(field, { target: { value } })
    save()
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(update).not.toHaveBeenCalled()
  }
})

it('keeps the reviewed partner’s legacy note editable while it is empty, including after switching people', async () => {
  const update = edit({ ...original, type: 'Couple', healthNotes: 'Independent shared note',
    people: [{ ...person, healthNotes: 'Original note' }, { ...person, id: 'two', name: 'Second', healthNotes: 'Other note' }] })
  const field = () => screen.getByLabelText('Client 1 health or limitation notes')
  fireEvent.change(field(), { target: { value: '' } })
  expect(field()).toHaveValue('')
  const switchTo = value => fireEvent.change(screen.getByLabelText('Select client'), { target: { value } })
  switchTo('1')
  expect(screen.getByLabelText('Client 2 health or limitation notes')).toHaveValue('Other note')
  switchTo('0')
  fireEvent.change(field(), { target: { value: 'Revised note' } })
  save()
  await confirm()
  await waitFor(() => expect(update).toHaveBeenCalledOnce())
  expect(update.mock.calls[0][0].people.map(row => row.healthNotes)).toEqual(['Revised note', 'Other note'])
})

it.each(['0001', '0090', '0100', '1990'])('saves the birthday as typed and shows the same picker year %s', async year => {
  const update = edit()
  const date = screen.getByLabelText('Client birthday')
  fireEvent.change(date, { target: { value: '02/01/' + year } })
  fireEvent.keyDown(date, { key: 'ArrowDown' })
  expect(screen.getByLabelText('Calendar picker year')).toHaveValue(year)
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
  fireEvent.click(screen.getByRole('button', { name: '02/02/' + year }))
  expect(date).toHaveValue('02/02/' + year)
  save()
  await confirm()
  await waitFor(() => expect(update).toHaveBeenCalledOnce())
  expect(update.mock.calls[0][0].people[0].birthday).toBe(year + '-02-02')
})
