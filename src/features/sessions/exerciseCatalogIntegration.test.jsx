import { PortalData } from '../../hooks/usePortalData.js'
import { createPortalReadState } from '../../services/portalReadState.js'
import { catalogueKey } from '../../services/apiPortalCatalogue.js'
import { mockPolicy } from '../../data/mockPolicy.js'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ExerciseNamePicker from './ExerciseNamePicker.jsx'
import ExercisePlanEditor from './ExercisePlanEditor.jsx'
import { ActionConfirmationProvider } from '../../components/ActionConfirmationProvider.jsx'
afterEach(cleanup)
const catalog = [{ id: 'a', name: 'New movement', status: 'active', category: 'Core' }, { id: 'b', name: 'Historical movement', status: 'inactive', category: 'Core' }]
it('offers the managed active exercises while retaining Custom Exercise first', () => {
  const choose = vi.fn()
  render(<ExerciseNamePicker catalog={catalog} index={1} name="" choice="" onChoose={choose} onCustomName={vi.fn()} />)
  fireEvent.click(screen.getByRole('combobox'))
  expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual(['Custom Exercise', 'New movement'])
  fireEvent.click(screen.getByRole('button', { name: 'New movement' })); expect(choose).toHaveBeenCalledWith('New movement')
})
it('keeps a saved inactive exercise name when editing another plan field', async () => {
  const onSave = vi.fn().mockResolvedValue(undefined)
  render(<ActionConfirmationProvider><ExercisePlanEditor defaults={mockPolicy.exerciseDefaults} catalog={catalog} items={[{ id: 'old', name: 'Historical movement', weight: '10 kg', reps: '8', rounds: '2', rest: '60 sec' }]} editing canEdit onSave={onSave} onEndEdit={vi.fn()} /></ActionConfirmationProvider>)
  expect(screen.getByRole('combobox')).toHaveTextContent('Historical movement')
  expect(screen.queryByLabelText('Exercise 1 custom name')).toBeNull()
  fireEvent.click(screen.getByRole('combobox'))
  fireEvent.click(screen.getByRole('button', { name: 'Custom Exercise' }))
  expect(screen.getByLabelText('Exercise 1 custom name')).toHaveValue('Historical movement')
  fireEvent.click(screen.getByRole('combobox'))
  expect(screen.getByRole('button', { name: 'New movement' })).toBeVisible()
  fireEvent.click(screen.getByRole('combobox'))
  fireEvent.change(screen.getByLabelText('Exercise 1 weight'), { target: { value: '12 kg' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save Plan' }))
  await waitFor(() => expect(onSave).toHaveBeenCalledWith([expect.objectContaining({ id: 'old', name: 'Historical movement', weight: '12 kg' })]))
})


it('loads bounded exercise pages on opening and reuses the shared cache on reopening', async () => {
  const reads = createPortalReadState(() => 0)
  const transport = vi.fn(async query => query.query
    ? { items: [], currentPage: 1, pageCount: 1, total: 0 }
    : { items: [{ id: `exercise-${query.page}`, name: `Page ${query.page} movement`, status: 'active', category: 'Core' }], currentPage: query.page, pageCount: 2, total: 11 })
  const readCataloguePage = query => reads.read(catalogueKey(query), 0, 0, () => transport(query), undefined, { maxAge: 900000 })
  const choose = vi.fn()
  render(<PortalData value={{ snapshot: { capabilities: { readCaching: true } }, services: { readCataloguePage } }}><ExerciseNamePicker catalog={catalog} index={1} name="Saved historical name" choice="Saved historical name" onChoose={choose} onCustomName={vi.fn()} /></PortalData>)
  expect(transport).not.toHaveBeenCalled()
  const trigger = screen.getByRole('combobox', { name: 'Exercise 1 name' })
  fireEvent.click(trigger)
  await screen.findByRole('button', { name: 'Page 1 movement' })
  fireEvent.click(screen.getByRole('button', { name: 'Next', exact: true }))
  fireEvent.click(await screen.findByRole('button', { name: 'Page 2 movement' }))
  expect(choose).toHaveBeenCalledExactlyOnceWith('Page 2 movement')
  expect(transport).toHaveBeenCalledTimes(2)
  fireEvent.click(trigger)
  await screen.findByRole('button', { name: 'Page 2 movement' })
  expect(transport).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByRole('button', { name: 'Previous', exact: true }))
  await screen.findByRole('button', { name: 'Page 1 movement' })
  expect(transport).toHaveBeenCalledTimes(2)
  expect(trigger).toHaveTextContent('Saved historical name')
  const search = screen.getByLabelText('Search exercise 1')
  fireEvent.change(search, { target: { value: 'unmatched' } })
  expect(screen.queryByText('No matching exercises.')).not.toBeInTheDocument()
  await screen.findByText('No matching exercises.')
  fireEvent.change(search, { target: { value: '' } })
  await screen.findByRole('button', { name: 'Page 1 movement' })
  expect(transport).toHaveBeenCalledTimes(3)
  expect(screen.queryByText('No matching exercises.')).not.toBeInTheDocument()
  // Removing the last active choice invalidates the previous page, including
  // its positive result. The old snapshot cannot repopulate a verified empty page.
  fireEvent.click(trigger)
  reads.invalidate(0)
  transport.mockResolvedValueOnce({ items: [], currentPage: 1, pageCount: 1, total: 0 })
  fireEvent.click(trigger)
  expect(screen.queryByText('No active exercises in the library.')).not.toBeInTheDocument()
  await screen.findByText('No active exercises in the library.')
  expect(transport).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'active', query: '', page: 1, forPlan: true }))
  expect(screen.queryByText('Page 1 movement')).not.toBeInTheDocument()
  expect(screen.queryByText('New movement')).not.toBeInTheDocument()
  fireEvent.click(trigger)
  reads.invalidate(0)
  fireEvent.click(trigger)
  await screen.findByRole('button', { name: 'Page 1 movement' })
  expect(screen.queryByText('No active exercises in the library.')).not.toBeInTheDocument()
  expect(transport).toHaveBeenCalledTimes(5)
  fireEvent.click(screen.getByRole('button', { name: 'Custom Exercise' }))
  expect(screen.getByLabelText('Exercise 1 custom name')).toHaveFocus()
})
