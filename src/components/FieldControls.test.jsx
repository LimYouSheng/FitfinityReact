import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useEffect, useState } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import SelectField from './SelectField.jsx'
import Field from './OnboardingField.jsx'
import DateField from './DateField.jsx'
import DateFilterField from './DateFilterField.jsx'
import { clearReturnDiagnostics, enableReturnDiagnostics, readReturnDiagnostics } from '../app/returnDiagnostics.js'
import DeviceOrientationLock from './DeviceOrientationLock.jsx'
import SuggestionField from './SuggestionField.jsx'
import AppShell from './AppShell.jsx'
import { ActionConfirmationProvider } from './ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from './EditGuardProvider.jsx'
import ModalPortal from './ModalPortal.jsx'
import { seed } from '../data/seed.js'
import userEvent from '@testing-library/user-event'
import ClientsPage from '../features/clients/ClientsPage.jsx'
import TrainersPage from '../features/trainers/TrainersPage.jsx'

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  window.scrollTo = vi.fn()
})

function EditingShell({ children, modal = false, onOutside = () => {} }) {
  const { setActiveEdit } = useEditGuard()
  useEffect(() => { setActiveEdit('Information'); return () => setActiveEdit(null) }, [setActiveEdit])
  const owner = seed.users.find(user => user.role === 'owner')
  return <AppShell user={owner} userId={owner.id} users={seed.users} messages={seed.messages} route="dashboard" onRoute={() => {}}>
    {modal ? <ModalPortal><div className="modal-backdrop"><section role="dialog" aria-label="Edit information">{children}</section></div></ModalPortal>
      : <section className="editing-section">{children}</section>}
    <button onClick={onOutside}>Blocked outside edit</button>
  </AppShell>
}

const renderFields = (children, props) => render(<ActionConfirmationProvider><EditGuardProvider><EditingShell {...props}>{children}</EditingShell></EditGuardProvider></ActionConfirmationProvider>)

afterEach(() => { cleanup(); clearReturnDiagnostics(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('opens the app option menu, cancels the native picker, chooses with pointer/keyboard and closes outside', async () => {
  function Form({ initial = 'one' }) {
    const [value, setValue] = useState(initial)
    return <><SelectField aria-label="Filter" value={value} onChange={event => setValue(event.target.value)}>
      <option hidden value="retired">Retired</option><option value="one">One</option><option value="two">Two</option><option value="disabled" disabled>Unavailable</option>
    </SelectField><button>Outside</button></>
  }
  const outside = vi.fn()
  renderFields(<Form />, { onOutside: outside })
  const user = userEvent.setup()
  const control = screen.getByRole('combobox', { name: 'Filter' })
  expect(fireEvent.pointerDown(control)).toBe(false)
  expect(screen.queryByRole('listbox')).toBeNull()
  await user.click(control)
  const menu = screen.getByRole('listbox', { name: 'Filter' })
  expect(within(menu).queryByRole('option', { name: 'Retired' })).toBeNull()
  await user.click(within(menu).getByRole('option', { name: 'Two' }))
  expect(control).toHaveValue('two')
  expect(screen.queryByRole('listbox')).toBeNull()
  fireEvent.keyDown(control, { key: 'ArrowUp' })
  fireEvent.keyDown(control, { key: 'Home' })
  fireEvent.keyDown(control, { key: 'Enter' })
  expect(control).toHaveValue('one')
  await user.click(control)
  fireEvent.pointerDown(screen.getByText('Outside'))
  expect(screen.queryByRole('listbox')).toBeNull()
  await user.click(control)
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(control).toHaveFocus()
  await user.click(screen.getByText('Blocked outside edit'))
  expect(outside).not.toHaveBeenCalled()
  cleanup()
  renderFields(<Form initial="retired" />)
  const period = screen.getByRole('combobox', { name: 'Filter' })
  await user.click(period)
  await user.keyboard('{Enter}')
  expect(period).toHaveValue('one')
  expect(screen.queryByRole('listbox')).toBeNull()
  cleanup()
  function RequiredForm() {
    const [name, setName] = useState('')
    const [phone, setPhone] = useState('')
    const [kind, setKind] = useState('')
    return <><Field label="Required name" required><input value={name} onChange={event => setName(event.target.value)} /></Field>
      <Field label="Phone" required group><div>
        <SelectField aria-label="Country code" required value="+65" onChange={() => {}}><option>+65</option></SelectField>
        <input aria-label="Phone number" required value={phone} onChange={event => setPhone(event.target.value)} />
      </div></Field>
      <Field label="Required kind" required><SelectField value={kind} onChange={event => setKind(event.target.value)}><option value="">Choose</option><option>Coach</option></SelectField></Field>
      <Field label="Zero rate" required><input value={0} onChange={() => {}} /></Field>
      <Field label="Invalid email" required error="Invalid email"><input value="invalid" onChange={() => {}} /></Field></>
  }
  const { container } = render(<RequiredForm />)
  const markers = container.querySelectorAll('.onboarding-required')
  expect(markers).toHaveLength(5)
  for (const marker of markers) {
    expect(marker).toHaveTextContent('*')
    expect(marker).toHaveAttribute('aria-hidden', 'true')
  }
  for (const label of ['Required name', 'Phone number', 'Required kind']) {
    const input = screen.getByLabelText(new RegExp(`^${label}`))
    expect(input).toHaveAttribute('data-required-empty', 'true')
    fireEvent.change(input, { target: { value: label === 'Required kind' ? 'Coach' : 'Entered' } })
    expect(input).not.toHaveAttribute('data-required-empty')
    expect(input).toBeRequired()
    fireEvent.change(input, { target: { value: '' } })
    expect(input).toHaveAttribute('data-required-empty', 'true')
  }
  fireEvent.change(screen.getByLabelText(/^Required name/), { target: { value: '   ' } })
  expect(screen.getByLabelText(/^Required name/)).toHaveAttribute('data-required-empty', 'true')
  expect(screen.getByLabelText('Country code')).not.toHaveAttribute('data-required-empty')
  expect(screen.getByLabelText(/^Zero rate/)).not.toHaveAttribute('data-required-empty')
  expect(screen.getByLabelText(/^Invalid email/)).toHaveAttribute('aria-invalid', 'true')
})

it('uses a compact calendar with ISO values, date limits, clearing and no native date input', async () => {
  function Form() {
    const [value, setValue] = useState('2026-09-11')
    return <Field label="Start date" required><DateField aria-label="Start date" value={value} min="2026-09-10" max="2026-10-15" onChange={event => setValue(event.target.value)} /></Field>
  }
  renderFields(<Form />)
  const user = userEvent.setup()
  const checkCalendarWrap = async popup => {
    const close = within(popup).getByRole('button', { name: 'Close' })
    expect(close).toHaveFocus()
    expect(within(popup).getByRole('button', { name: 'Previous month' })).toBeDisabled()
    await user.tab()
    expect(within(popup).getByLabelText('Calendar picker month')).toHaveFocus()
    await user.tab({ shift: true })
    expect(close).toHaveFocus()
  }
  const control = screen.getByLabelText('Start date')
  expect(control).toHaveAttribute('type', 'text')
  expect(fireEvent.pointerDown(control)).toBe(false)
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(control)
  const calendar = screen.getByRole('dialog', { name: 'Start date calendar' })
  expect(within(calendar).getByRole('button', { name: '09/09/2026' })).toBeDisabled()
  await checkCalendarWrap(calendar)
  const month = within(calendar).getByLabelText('Calendar picker month')
  await user.pointer({ keys: '[TouchA]', target: month })
  expect(month).toHaveFocus()
  expect(screen.getByRole('listbox', { name: 'Calendar picker month' })).toBeVisible()
  await user.tab()
  expect(screen.queryByRole('listbox', { name: 'Calendar picker month' })).toBeNull()
  expect(within(calendar).getByLabelText('Calendar picker year')).toHaveFocus()
  await user.tab()
  const nextMonth = within(calendar).getByRole('button', { name: 'Next month' })
  expect(nextMonth).toHaveFocus()
  await user.tab()
  expect(within(calendar).getByRole('button', { name: '10/09/2026' })).toHaveFocus()
  await user.tab({ shift: true })
  expect(nextMonth).toHaveFocus()
  await user.click(within(calendar).getByRole('button', { name: '12/09/2026' }))
  expect(control).toHaveValue('12/09/2026')
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.keyDown(control, { key: 'ArrowDown' })
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
  expect(screen.getByRole('button', { name: '16/10/2026' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  expect(control).toHaveValue('')
  expect(control).toHaveAttribute('data-required-empty', 'true')
  fireEvent.change(control, { target: { value: '14102026' } })
  expect(control).toHaveValue('14/10/2026')
  fireEvent.change(control, { target: { value: '14/10/2026' } })
  expect(control).toHaveValue('14/10/2026')
  fireEvent.change(control, { target: { value: '2026-10-14' } })
  expect(control).toHaveValue('14/10/2026')
  expect(control).not.toHaveAttribute('data-required-empty')
  await user.click(control)
  await user.click(screen.getByLabelText('Calendar picker month'))
  const months = screen.getByRole('listbox', { name: 'Calendar picker month' })
  await user.click(within(months).getByRole('option', { name: 'September' }))
  expect(screen.queryByRole('listbox')).toBeNull()
  await user.click(screen.getByLabelText('Calendar picker year'))
  await user.click(within(screen.getByRole('listbox', { name: 'Calendar picker year' })).getByRole('option', { name: '2026' }))
  await user.click(screen.getByRole('button', { name: '11/09/2026' }))
  expect(control).toHaveValue('11/09/2026')
  expect(screen.queryByRole('dialog')).toBeNull()
  cleanup()
  function ModalForm() {
    const [value, setValue] = useState('')
    return <><label>Trainer type<SuggestionField aria-label="Trainer type" value={value} options={['Coach', 'Senior coach']} onChange={event => setValue(event.target.value)} /></label><Form /></>
  }
  renderFields(<ModalForm />, { modal: true })
  const modal = screen.getByRole('dialog', { name: 'Edit information' })
  await user.click(within(modal).getByLabelText('Trainer type'))
  await user.click(screen.getByRole('option', { name: 'Senior coach' }))
  expect(within(modal).getByLabelText('Trainer type')).toHaveValue('Senior coach')
  expect(screen.queryByRole('listbox')).toBeNull()
  const modalDate = within(modal).getByLabelText('Start date')
  await user.click(modalDate)
  const popup = screen.getByRole('dialog', { name: 'Start date calendar' })
  await checkCalendarWrap(popup)
  await user.keyboard('14092026')
  expect(modalDate).toHaveFocus()
  expect(modalDate).toHaveValue('14/09/2026')
  expect(screen.queryByRole('dialog', { name: 'Start date calendar' })).toBeNull()
  await user.keyboard('{Enter}')
  expect(screen.getByRole('button', { name: '14/09/2026' })).toHaveFocus()
  await user.tab()
  expect(screen.getByRole('button', { name: '15/09/2026' })).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(modalDate).toHaveFocus()
  expect(modalDate).toHaveValue('14/09/2026')
  await user.click(modalDate)
  await user.click(screen.getByRole('button', { name: '12/09/2026' }))
  expect(modalDate).toHaveValue('12/09/2026')
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
})

it('applies a pending date when the opposite filter restores a valid range', () => {
  function Range() {
    const [from, setFrom] = useState('2026-09-01')
    const [to, setTo] = useState('2026-09-02')
    return <>
      <DateFilterField label="From" ariaLabel="From date" value={from} max={to} onChange={setFrom} />
      <DateFilterField label="To" ariaLabel="To date" value={to} min={from} onChange={setTo} />
    </>
  }
  render(<Range />)
  const from = screen.getByLabelText('From date')
  const to = screen.getByLabelText('To date')
  fireEvent.change(from, { target: { value: '03092026' } })
  expect(from).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByRole('alert')).toBeVisible()
  expect(to).toHaveAttribute('min', '2026-09-01')
  fireEvent.change(to, { target: { value: '04092026' } })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(from).toHaveValue('03/09/2026')
  expect(from).toHaveAttribute('aria-invalid', 'false')
  expect(to).toHaveAttribute('min', '2026-09-03')
  fireEvent.change(to, { target: { value: '02092026' } })
  expect(to).toHaveAttribute('aria-invalid', 'true')
  expect(from).toHaveAttribute('max', '2026-09-04')
  fireEvent.change(from, { target: { value: '01092026' } })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(from).toHaveAttribute('max', '2026-09-02')
  fireEvent.change(to, { target: { value: '31092026' } })
  fireEvent.change(from, { target: { value: '01082026' } })
  expect(to).toHaveAttribute('aria-invalid', 'true')
  expect(from).toHaveAttribute('max', '2026-09-02')
})

it('keeps page dropdowns below the sticky header while preserving modal menu bounds', () => {
  vi.stubGlobal('innerHeight', 664)
  vi.stubGlobal('innerWidth', 390)
  vi.stubGlobal('visualViewport', Object.assign(new EventTarget(), { offsetTop: 0, offsetLeft: 0, height: 664, width: 390 }))
  const field = <SelectField aria-label="Country code" value="+65" onChange={() => {}}>
    {['+65', '+60', '+62', '+63', '+66', '+84', '+86', '+91', '+44', '+61'].map(code => <option key={code}>{code}</option>)}
  </SelectField>
  const anchorRect = { left: 27, right: 193.5, top: 393.5, bottom: 439.5, width: 166.5, height: 46 }
  let headerBottom = 62
  const open = modal => {
    renderFields(field, { modal })
    const control = screen.getByRole('combobox', { name: 'Country code' })
    vi.spyOn(control, 'getBoundingClientRect').mockReturnValue(anchorRect)
    vi.spyOn(screen.getByRole('banner'), 'getBoundingClientRect').mockImplementation(() =>
      ({ left: 0, right: 390, top: 0, bottom: headerBottom, width: 390, height: headerBottom }))
    fireEvent.click(control)
    return screen.getByRole('listbox', { name: 'Country code' })
  }
  const upperEdge = menu => parseFloat(menu.style.top)
  // Reproduce the native phone trace: the old 360px menu began at y=28.5,
  // placing its first option underneath the 62px sticky header.
  const menu = open(false)
  expect(upperEdge(menu)).toBeGreaterThanOrEqual(headerBottom + 12)
  expect(menu.closest('.editing-section')).not.toBeNull()
  headerBottom = 112
  fireEvent.resize(window)
  expect(upperEdge(menu)).toBeGreaterThanOrEqual(headerBottom + 12)
  window.visualViewport.offsetTop = 20
  window.visualViewport.height = 430
  act(() => window.visualViewport.dispatchEvent(new Event('resize')))
  expect(upperEdge(menu)).toBeGreaterThanOrEqual(headerBottom + 12)
  expect(upperEdge(menu) + parseFloat(menu.style.maxHeight)).toBeLessThanOrEqual(438)
  anchorRect.top = 180
  anchorRect.bottom = 226
  fireEvent.scroll(window)
  expect(parseFloat(menu.style.top)).toBeGreaterThanOrEqual(headerBottom + 12)
  expect(parseFloat(menu.style.top) + parseFloat(menu.style.maxHeight)).toBeLessThanOrEqual(438)
  cleanup()
  anchorRect.top = 393.5
  anchorRect.bottom = 439.5
  headerBottom = 62
  window.visualViewport.offsetTop = 0
  window.visualViewport.height = 664
  const modalMenu = open(true)
  expect(screen.getByRole('dialog', { name: 'Edit information' }).closest('.modal-backdrop')).toContainElement(modalMenu)
  expect(upperEdge(modalMenu)).toBeGreaterThanOrEqual(12)
  expect(upperEdge(modalMenu)).toBeLessThan(headerBottom)
})

it.each(['select', 'date', 'suggestion'])('opens a popup %s after a completed tap, leaving a scroll gesture alone', async kind => {
  const changed = vi.fn()
  const controls = {
    select: <SelectField aria-label="Choice" value="one" onChange={changed}><option value="one">One</option><option value="two">Two</option></SelectField>,
    date: <DateField aria-label="Choice" value="2026-10-02" onChange={changed} />,
    suggestion: <SuggestionField aria-label="Choice" value="" options={['One', 'Two']} onChange={changed} />,
  }
  renderFields(controls[kind], { modal: true })
  const user = userEvent.setup()
  const control = screen.getByLabelText('Choice')
  vi.spyOn(control, 'getBoundingClientRect').mockReturnValue({ left: 80, right: 280, top: 200, bottom: 260, width: 200, height: 60 })
  // jsdom has no native PointerEvent constructor. Supply the actual pointer
  // properties explicitly instead of silently dropping them from fireEvent.
  const pointer = (type, values = {}) => fireEvent(control, Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
    pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, clientX: 100, clientY: 240, ...values,
  }))
  const expanded = () => expect(control).toHaveAttribute('aria-expanded', 'false')
  pointer('pointerdown')
  // Editable suggestions can receive focus while a finger is still down.
  if (kind === 'suggestion') fireEvent.focus(control)
  expanded()
  expect(pointer('pointermove', { clientY: 100 })).toBe(true)
  pointer('pointercancel')
  pointer('pointerup')
  fireEvent.scroll(control.closest('[role="dialog"]'))
  expanded()
  expect(changed).not.toHaveBeenCalled()
  if (kind !== 'suggestion') {
    // A drag remains cancelled even if the finger returns to its starting point.
    pointer('pointerdown')
    pointer('pointermove', { clientX: 120 })
    pointer('pointermove')
    pointer('pointerup')
    fireEvent.click(control, { detail: 1 })
    expanded()
    // A release without a matching primary press must not activate the field.
    pointer('pointerdown', { isPrimary: false })
    pointer('pointerup')
    expanded()
    pointer('pointerdown')
    pointer('pointerup', { pointerId: 2 })
    expanded()
    pointer('pointercancel')
    pointer('pointerup')
    expanded()
    pointer('pointerdown')
    pointer('pointerup', { clientY: 100 })
    expanded()
    // Require release activation without relying on a following compatibility click.
    pointer('pointerdown')
    expanded()
    pointer('pointerup', { clientX: 102 })
    expect(control).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(control, { detail: 1 })
    expanded()
  }
  await user.pointer({ keys: '[TouchA>]', target: control, coords: { clientX: 100, clientY: 240 } })
  expanded()
  await user.pointer({ keys: '[/TouchA]', target: control, coords: { clientX: 100, clientY: 240 } })
  expect(control).toHaveAttribute('aria-expanded', 'true')
  expect(document.body.style.position).toBe('fixed')
  fireEvent.keyDown(document, { key: 'Escape' })
  expanded()
  expect(screen.getByRole('dialog', { name: 'Edit information' })).toBeInTheDocument()
  // A keyboard/accessibility click remains usable after a touch interaction.
  fireEvent.click(control, { detail: 0 })
  expect(control).toHaveAttribute('aria-expanded', 'true')
  const option = kind === 'date' ? screen.getByRole('button', { name: '03/10/2026' })
    : within(screen.getByRole('listbox')).getByRole('option', { name: 'Two' })
  // Menu options use native completed-click activation. Cancelling touch press
  // here suppresses the ensuing WebKit tap, so leave its default path intact.
  expect(fireEvent.pointerDown(option, { pointerType: 'touch' })).toBe(true)
  expect(changed).not.toHaveBeenCalled()
  expect(fireEvent.pointerMove(option, { pointerType: 'touch' })).toBe(true)
  fireEvent.pointerCancel(option, { pointerType: 'touch' })
  expect(changed).not.toHaveBeenCalled()
  await user.pointer({ keys: '[TouchB>]', target: option })
  expect(changed).not.toHaveBeenCalled()
  await user.pointer({ keys: '[/TouchB]', target: option })
  expect(changed).toHaveBeenCalledTimes(1)
  expanded()
})

it.each(['client', 'trainer'])('reopens %s search suggestions on click or typing, without opening on press focus', async kind => {
  const owner = seed.users.find(user => user.role === 'owner')
  const prefix = kind === 'client' ? 'Amanda' : 'Marcus'
  const fullName = prefix + ' ' + 'Alexandra '.repeat(kind === 'client' ? 30 : 12) + 'Tan'
  const withLongName = records => [{ ...records[0], name: fullName }, ...records.slice(1)]
  render(kind === 'client' ? <ClientsPage user={owner} clients={withLongName(seed.clients)} trainers={seed.trainers} />
    : <TrainersPage trainers={withLongName(seed.trainers)} />)
  const user = userEvent.setup()
  fireEvent.click(screen.getByRole('button', { name: 'List filters' }))
  const search = screen.getByLabelText(`Search ${kind}`)
  const fullQuery = '𠀀' + 'a'.repeat(kind === 'client' ? 399 : 199)
  await user.click(search)
  await user.paste(fullQuery + 'x')
  expect(search).toHaveValue(fullQuery)
  await user.clear(search)
  await user.type(search, prefix)
  const menu = screen.getByRole('listbox')
  await user.click(within(menu).getAllByRole('option')[0])
  expect(search).toHaveValue(fullName)
  expect(screen.queryByRole('listbox')).toBeNull()
  fireEvent.pointerDown(search, { pointerType: 'touch' })
  fireEvent.focus(search)
  expect(screen.queryByRole('listbox')).toBeNull()
  fireEvent.pointerCancel(search, { pointerType: 'touch' })
  await user.click(search)
  expect(screen.getByRole('listbox')).toBeVisible()
  await user.clear(search)
  await user.keyboard('a{Escape}')
  expect(screen.queryByRole('listbox')).toBeNull()
  // Opening with ArrowUp must reveal the final result after the menu mounts.
  const scroll = vi.fn()
  const original = HTMLElement.prototype.scrollIntoView
  try {
    HTMLElement.prototype.scrollIntoView = scroll
    await user.keyboard('{ArrowUp}')
    const last = within(screen.getByRole('listbox')).getAllByRole('option').at(-1)
    expect(search).toHaveFocus()
    expect(search).toHaveAttribute('aria-activedescendant', last.id)
    expect(last).toHaveAttribute('aria-selected', 'true')
    expect(scroll.mock.contexts).toContain(last)
    const name = last.querySelector('strong').textContent
    await user.keyboard('{Enter}')
    expect(search).toHaveValue(name)
    expect(screen.queryByRole('listbox')).toBeNull()
  } finally {
    if (original) HTMLElement.prototype.scrollIntoView = original
    else delete HTMLElement.prototype.scrollIntoView
  }
})

it('requests portrait on installed phones and keeps rejected locks and browser tabs usable', async () => {
  const orientation = Object.assign(new EventTarget(), { type: 'portrait-primary', lock: vi.fn().mockRejectedValue(new Error('Unsupported')) })
  vi.stubGlobal('screen', { orientation, width: 390, height: 844 })
  vi.stubGlobal('matchMedia', query => ({ matches: ['(pointer: coarse)', '(display-mode: standalone)'].includes(query) }))
  window.scrollTo = vi.fn()
  render(<><DeviceOrientationLock /><input aria-label="Draft" defaultValue="Keep my draft" /></>)
  await act(async () => {})
  expect(orientation.lock).toHaveBeenCalledWith('portrait')
  orientation.lock.mockClear()
  window.dispatchEvent(new Event('focus'))
  window.dispatchEvent(new Event('pageshow'))
  expect(orientation.lock).toHaveBeenCalledTimes(2)
  expect(orientation.lock).toHaveBeenLastCalledWith('portrait')
  const draft = screen.getByLabelText('Draft')
  fireEvent.focus(draft)
  act(() => { orientation.type = 'landscape-primary'; orientation.dispatchEvent(new Event('change')) })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(draft).toHaveValue('Keep my draft')
  expect(draft.closest('[inert]')).toBeNull()
  act(() => { orientation.type = 'portrait-primary'; orientation.dispatchEvent(new Event('change')) })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(draft).toHaveValue('Keep my draft')
  expect(draft.closest('[inert]')).toBeNull()
  await act(async () => {})
  cleanup()
  orientation.lock.mockClear()
  // A mobile UA alone must not trap a desktop keyboard context behind the portrait dialog.
  orientation.type = 'landscape-primary'
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('navigator', { userAgent: 'iPhone', platform: 'iPhone', maxTouchPoints: 0 })
  render(<DeviceOrientationLock />)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(orientation.lock).not.toHaveBeenCalled()
})

it('keeps the installed iPad draft editable in portrait after a rejected landscape lock', async () => {
  const orientation = Object.assign(new EventTarget(), { type: 'landscape-primary', lock: vi.fn().mockRejectedValue(new Error('Unsupported')) })
  vi.stubGlobal('screen', { orientation })
  vi.stubGlobal('navigator', { userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5, standalone: true })
  render(<><DeviceOrientationLock /><input aria-label="Draft" defaultValue="Unsaved" /></>)
  expect(orientation.lock).toHaveBeenCalledWith('landscape')
  const draft = screen.getByLabelText('Draft')
  draft.focus()
  act(() => window.dispatchEvent(new Event('resize')))
  expect(screen.queryByRole('dialog')).toBeNull()
  act(() => { orientation.type = 'portrait-primary'; orientation.dispatchEvent(new Event('change')) })
  expect(orientation.lock).toHaveBeenCalledTimes(2)
  await act(async () => {})
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(draft.closest('[inert]')).toBeNull()
  expect(draft).toHaveFocus()
  await userEvent.setup().type(draft, ' in portrait')
  act(() => { orientation.type = 'landscape-secondary'; window.dispatchEvent(new Event('pageshow')) })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(draft).toHaveFocus()
  expect(draft).toHaveValue('Unsaved in portrait')
})

it('keeps portrait usable on iPad launch and return without the Screen Orientation API', () => {
  const installed = Object.assign(new EventTarget(), { matches: true })
  vi.stubGlobal('matchMedia', query => query.includes('display-mode') ? installed : { matches: true })
  vi.stubGlobal('navigator', { userAgent: 'iPad', maxTouchPoints: 5 })
  vi.stubGlobal('screen', { width: 820, height: 1180 })
  vi.stubGlobal('orientation', 0)
  render(<><DeviceOrientationLock /><input aria-label="Draft" /></>)
  const draft = screen.getByLabelText('Draft')
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.change(draft, { target: { value: 'Portrait launch' } })
  act(() => { window.orientation = 90; window.dispatchEvent(new Event('orientationchange')) })
  expect(screen.queryByRole('dialog')).toBeNull()
  act(() => { window.orientation = 0; document.dispatchEvent(new Event('visibilitychange')) })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(draft.closest('[inert]')).toBeNull()
  expect(draft).toHaveValue('Portrait launch')
  act(() => { installed.matches = false; installed.dispatchEvent(new Event('change')) })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('keeps the daily unlock screen active over a private draft in either iPad orientation', () => {
  vi.stubGlobal('navigator', { userAgent: 'iPad', maxTouchPoints: 5, standalone: true })
  vi.stubGlobal('screen', { width: 820, height: 1180 })
  const view = locked => <><DeviceOrientationLock /><input aria-label="Private draft" />
    {locked && <ModalPortal blocking><section role="dialog" aria-label="Unlock"><input aria-label="Code" /></section></ModalPortal>}
  </>
  const mounted = render(view(false))
  expect(screen.queryByRole('dialog')).toBeNull()
  mounted.rerender(view(true))
  expect(screen.getByLabelText('Code')).toHaveFocus()
  expect(screen.getByLabelText('Code').closest('[inert]')).toBeNull()
  expect(screen.getByLabelText('Private draft').closest('[inert]')).not.toBeNull()
  act(() => { vi.stubGlobal('orientation', 90); window.dispatchEvent(new Event('orientationchange')) })
  expect(screen.getByLabelText('Code')).toHaveFocus()
  expect(screen.getByLabelText('Private draft').closest('[inert]')).not.toBeNull()
})

it('keeps paged search controls outside the option list and preserves selection semantics', async () => {
  function Choices() {
    const [page, setPage] = useState(1)
    const [value, setValue] = useState('one')
    return <SelectField aria-label="Packages" value={value} onChange={event => setValue(event.target.value)} menuControls={<><input aria-label="Search packages" /><button type="button" onClick={() => setPage(2)}>Next choices</button></>}>
      <option value="one">Selected package</option>
      {page === 2 && <option value="two">Later page package</option>}
    </SelectField>
  }
  renderFields(<Choices />)
  const user = userEvent.setup()
  const select = screen.getByRole('combobox', { name: 'Packages' })
  await user.click(select)
  const dialog = screen.getByRole('dialog', { name: 'Packages' })
  const listbox = within(dialog).getByRole('listbox', { name: 'Packages' })
  expect(within(listbox).queryByRole('textbox')).toBeNull()
  await user.click(within(dialog).getByRole('button', { name: 'Next choices' }))
  await user.click(within(listbox).getByRole('option', { name: 'Later page package' }))
  expect(select).toHaveValue('two')
  expect(screen.queryByRole('dialog', { name: 'Packages' })).toBeNull()
})


it('lets keyboard users enter bounded search and return to options without opening a native picker', async () => {
  renderFields(<SelectField aria-label="Bounded packages" value="one" onChange={() => {}} menuControls={<input aria-label="Search bounded packages" />}><option value="one">One</option></SelectField>)
  const select = screen.getByRole('combobox', { name: 'Bounded packages' })
  select.focus()
  fireEvent.keyDown(select, { key: 'ArrowDown' })
  fireEvent.keyDown(select, { key: 'Tab' })
  const search = screen.getByRole('textbox', { name: 'Search bounded packages' })
  expect(search).toHaveFocus()
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  expect(select).toHaveFocus()
  expect(screen.getByRole('dialog', { name: 'Bounded packages' })).toBeInTheDocument()
  fireEvent.keyDown(select, { key: 'Escape' })
  expect(screen.queryByRole('dialog', { name: 'Bounded packages' })).toBeNull()
})

function diagnosticIPad(lock) {
  const orientation = Object.assign(new EventTarget(), { type: 'landscape-primary', lock })
  vi.stubGlobal('screen', { orientation })
  vi.stubGlobal('navigator', { userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5, standalone: true })
  render(<DeviceOrientationLock />)
  return orientation
}

function rotations() {
  return readReturnDiagnostics().rows.filter(row => row.event === 'orientation').map(row => row.rotation)
}

it('captures unsupported iPad rotation on opt-in, without logging the account, URL or keyboard resizes', () => {
  const link = document.createElement('link')
  link.rel = 'manifest'
  link.href = '/private/manifest-owner-ipad.webmanifest?private=123'
  document.head.append(link)
  try {
    const orientation = diagnosticIPad()
    expect(rotations()).toEqual([])
    enableReturnDiagnostics()
    expect(rotations()).toEqual([{
      target: 'landscape', actual: 'landscape', installed: true, manifest: 'ipad-role', lock: 'unsupported',
    }])
    act(() => window.dispatchEvent(new Event('resize')))
    act(() => { orientation.type = 'portrait-primary'; orientation.dispatchEvent(new Event('change')) })
    expect(rotations().map(row => row.actual)).toEqual(['landscape', 'portrait'])
    expect(JSON.stringify(readReturnDiagnostics())).not.toMatch(/private|owner|webmanifest/)
    expect(screen.queryByRole('dialog')).toBeNull()
    clearReturnDiagnostics()
    act(() => window.dispatchEvent(new Event('focus')))
    expect(rotations()).toEqual([])
  } finally { link.remove() }
})

it('distinguishes a resolved lock followed by rotation from a rejected lock without changing request counts', async () => {
  const lock = vi.fn().mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new DOMException('private details', 'NotSupportedError'))
    .mockImplementationOnce(() => { throw new Error('private details') })
  enableReturnDiagnostics()
  const orientation = diagnosticIPad(lock)
  await act(async () => {})
  await act(async () => { orientation.type = 'portrait-primary'; orientation.dispatchEvent(new Event('change')) })
  expect(rotations().map(row => [row.actual, row.lock])).toEqual([
    ['landscape', 'available'], ['landscape', 'requested'], ['landscape', 'resolved'],
    ['portrait', 'available'], ['portrait', 'requested'], ['portrait', 'rejected'],
  ])
  expect(rotations().at(-1)).toMatchObject({ request: 2, reason: 'NotSupportedError' })
  act(() => window.dispatchEvent(new Event('focus')))
  expect(rotations().at(-1)).toMatchObject({ request: 3, lock: 'rejected', reason: 'Other' })
  expect(lock).toHaveBeenCalledTimes(3)
  expect(JSON.stringify(readReturnDiagnostics())).not.toContain('private details')
})

it('ignores a late orientation result after Stop and clear even if a new recording starts', async () => {
  let resolve
  const lock = vi.fn(() => new Promise(done => { resolve = done }))
  enableReturnDiagnostics()
  diagnosticIPad(lock)
  expect(rotations().at(-1)).toMatchObject({ lock: 'requested', request: 1 })
  clearReturnDiagnostics()
  enableReturnDiagnostics()
  await act(async () => resolve())
  expect(lock).toHaveBeenCalledTimes(1)
  expect(rotations().map(row => row.lock)).toEqual(['available'])
})
