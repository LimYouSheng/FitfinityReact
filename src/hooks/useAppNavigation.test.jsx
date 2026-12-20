import { useEffect, useLayoutEffect, useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ActionConfirmationProvider } from '../components/ActionConfirmationProvider.jsx'
import { EditGuardProvider, useEditGuard } from '../components/EditGuardProvider.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import useAppNavigation from './useAppNavigation.js'

function Harness() {
  const { path, navigate, goBack } = useAppNavigation()
  const { setActiveEdit } = useEditGuard()
  const [draft, setDraft] = useState('')
  useEffect(() => { setActiveEdit(draft ? 'Draft' : null) }, [draft, setActiveEdit])
  return <><output>{path}</output><input aria-label="Draft" value={draft} onChange={event => setDraft(event.target.value)} />
    <button onClick={() => navigate('clients/c1')}>Client one</button><button onClick={() => navigate('clients/c2')}>Client two</button>
    <button onClick={() => goBack('clients')}>App Back</button></>
}
const output = () => screen.getByRole('status')
const dialog = () => screen.getByRole('dialog', { name: 'Leave without saving?' })
const traverse = async direction => { await act(async () => { history.go(direction) }) }
const decide = async name => {
  fireEvent.click(within(dialog()).getByRole('button', { name, exact: true }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
}
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  history.replaceState(null, '', '/#/clients')
  render(<ActionConfirmationProvider><EditGuardProvider><Harness /></EditGuardProvider></ActionConfirmationProvider>)
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('restores the current entry before native Back confirmation, retains the draft on Stay, then leaves once', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Client one' }))
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'unsaved' } })
  const accepted = vi.fn()
  window.addEventListener('fitfinity:navigation', accepted)
  fireEvent.click(screen.getByRole('button', { name: 'Client one' }))
  expect(accepted).toHaveBeenCalledTimes(1)
  expect(accepted.mock.calls[0][0].detail.path).toBe('clients/c1')
  expect(screen.getByLabelText('Draft')).toHaveValue('unsaved')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  window.removeEventListener('fitfinity:navigation', accepted)

  await traverse(-1)
  await waitFor(() => expect(dialog()).toBeInTheDocument())
  expect(location.hash).toBe('#/clients/c1')
  expect(history.state.fitfinityDepth).toBe(1)
  expect(output()).toHaveTextContent('clients/c1')
  await decide('Stay')
  expect(screen.getByLabelText('Draft')).toHaveValue('unsaved')
  await traverse(-1)
  await waitFor(() => expect(dialog()).toBeInTheDocument())
  await decide('Leave')
  await waitFor(() => expect(location.hash).toBe('#/clients'))
  expect(output()).toHaveTextContent(/^clients$/)
  expect(history.state.fitfinityDepth).toBe(0)
})

it('guards native Forward and preserves the Forward entry after cancellation', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Client one' }))
  fireEvent.click(screen.getByRole('button', { name: 'Client two' }))
  await traverse(-1)
  await waitFor(() => expect(location.hash).toBe('#/clients/c1'))
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'keep' } })
  await traverse(1)
  await waitFor(() => expect(dialog()).toBeInTheDocument())
  expect(location.hash).toBe('#/clients/c1')
  await decide('Stay')
  await traverse(1)
  await waitFor(() => expect(dialog()).toBeInTheDocument())
  await decide('Leave')
  await waitFor(() => expect(location.hash).toBe('#/clients/c2'))
  expect(output()).toHaveTextContent('clients/c2')
})

it('guards direct hash navigation and handles the duplicate hashchange event once', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Client one' }))
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'keep' } })
  await act(async () => { location.hash = '#/sessions' })
  await waitFor(() => expect(dialog()).toBeInTheDocument())
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(location.hash).toBe('#/clients/c1')
  await decide('Stay')
  expect(output()).toHaveTextContent('clients/c1')
  expect(screen.getByLabelText('Draft')).toHaveValue('keep')
})

it('does not prompt twice for App Back and supports repeating the same clean Back destination', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Client one' }))
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'edit' } })
  fireEvent.click(screen.getByRole('button', { name: 'App Back' }))
  await decide('Leave')
  await waitFor(() => expect(location.hash).toBe('#/clients'))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: 'Client one' }))
  await traverse(-1)
  await waitFor(() => expect(location.hash).toBe('#/clients'))
  expect(output()).toHaveTextContent(/^clients$/)
})


it('synchronizes a route changed during mount before history listeners are attached', () => {
  cleanup()
  function MountNavigation() {
    const { path } = useAppNavigation()
    useLayoutEffect(() => {
      history.replaceState(null, '', '/#/sessions/s1')
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    }, [])
    return <output>{path}</output>
  }
  render(<ActionConfirmationProvider><EditGuardProvider><MountNavigation /></EditGuardProvider></ActionConfirmationProvider>)
  expect(location.hash).toBe('#/sessions/s1')
  expect(output()).toHaveTextContent('sessions/s1')
})

it('retains a first-frame calendar selection before passive effects run', () => {
  cleanup()
  function ImmediateCalendarInput() {
    const { pageState } = useAppNavigation('u-owner')
    const setValue = pageState.setValue
    useLayoutEffect(() => {
      setValue('calendar', { mode: 'week', date: '2026-09-02' }, {})
    }, [setValue])
    return <output>{pageState.values.calendar?.date ?? 'unselected'}</output>
  }
  render(<ActionConfirmationProvider><EditGuardProvider><ImmediateCalendarInput /></EditGuardProvider></ActionConfirmationProvider>)
  expect(output()).toHaveTextContent('2026-09-02')
  expect(history.state.fitfinityPageState.calendar.date).toBe('2026-09-02')
})

it('starts a newly authenticated account at its dashboard even if a stale save left the old account on a detail route', () => {
  cleanup()
  history.replaceState({ fitfinity: true, fitfinityDepth: 3, fitfinityPath: 'clients/c1', fitfinityUserId: 'u-owner', fitfinityPageState: { secret: 'old account' } }, '', '/#/clients/c1')
  function NewAccount() {
    const { path, pageState } = useAppNavigation('u-marcus')
    return <output>{path}|{JSON.stringify(pageState.values)}</output>
  }
  render(<ActionConfirmationProvider><EditGuardProvider><NewAccount /></EditGuardProvider></ActionConfirmationProvider>)
  expect(location.hash).toBe('#/dashboard')
  expect(output()).toHaveTextContent('dashboard|{}')
  expect(history.state.fitfinityUserId).toBe('u-marcus')
  expect(history.state.fitfinityDepth).toBe(0)
})

it('ignores delayed navigation and page-state writes belonging to an account that has unmounted', async () => {
  cleanup()
  const callbacks = new Map()
  function Account({ id }) {
    const navigation = useAppNavigation(id)
    useLayoutEffect(() => { callbacks.set(id, navigation) }, [id, navigation])
    return <output>{navigation.path}</output>
  }
  const app = id => <ActionConfirmationProvider><EditGuardProvider><Account key={id} id={id} /></EditGuardProvider></ActionConfirmationProvider>
  const rendered = render(app('owner'))
  const oldAccount = callbacks.get('owner')
  await act(async () => { oldAccount.replacePath('dashboard') })
  rendered.rerender(app('trainer'))
  await act(async () => { callbacks.get('trainer').replacePath('dashboard') })
  const before = structuredClone(history.state), length = history.length
  await act(async () => {
    await oldAccount.navigate('clients', { replace: true })
    oldAccount.replacePath('trainers')
    oldAccount.pageState.setValue('calendar', { mode: 'month' })
    await oldAccount.goBack('sessions')
  })
  expect(history.state).toEqual(before)
  expect(history.length).toBe(length)
  expect(location.hash).toBe('#/dashboard')
  expect(output()).toHaveTextContent('dashboard')
})

it('ignores an old page state setter after navigation and keeps rapid Back clicks to one traversal', async () => {
  cleanup()
  let navigation
  function Page() {
    navigation = useAppNavigation('owner')
    return <><output>{navigation.path}</output>
      <ConfirmDialog open={navigation.path === 'trainers/t1'} explicitClose title="Reassign sessions"
        onConfirm={() => navigation.navigate('trainers', { replace: true })} />
    </>
  }
  render(<ActionConfirmationProvider><EditGuardProvider><Page /></EditGuardProvider></ActionConfirmationProvider>)
  const previous = navigation.pageState
  await act(async () => { await navigation.navigate('trainers/t1') })
  // Banner shortcuts cannot discard local choices. The explicit completion
  // must still replace this entry before the dialog unmounts.
  await act(async () => { expect(await navigation.navigate('messages', { messageId: 'receipt' })).toBe(false) })
  expect(location.hash).toBe('#/trainers/t1')
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Confirm' })) })
  expect(location.hash).toBe('#/trainers')
  expect(screen.queryByRole('dialog')).toBeNull()
  await act(async () => { previous.setValue('pagination', { page: 9 }) })
  expect(history.state.fitfinityPageState).toBeUndefined()
  await act(async () => { await navigation.navigate('sessions') })
  await act(async () => { void navigation.goBack('dashboard'); void navigation.goBack('dashboard') })
  await waitFor(() => expect(output()).toHaveTextContent(/^trainers$/))
  expect(history.state.fitfinityDepth).toBe(1)
})

it.each([false, true])('restores a saved entry unless scrolling already changed before the queued frame: %s', moved => {
  cleanup()
  const frames = new Map()
  let sequence = 0, y = 0
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { frames.set(++sequence, callback); return sequence })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y)
  history.replaceState({ fitfinity: true, fitfinityPath: 'clients', fitfinityDepth: 0, fitfinityUserId: '', fitfinityScroll: { x: 0, y: 320 } }, '', '/#/clients')
  render(<ActionConfirmationProvider><EditGuardProvider><Harness /></EditGuardProvider></ActionConfirmationProvider>)
  window.scrollTo.mockClear()
  if (moved) y = 120
  act(() => {
    const ready = [...frames.values()]; frames.clear()
    for (const callback of ready) callback()
  })
  if (moved) expect(window.scrollTo).not.toHaveBeenCalled()
  else expect(window.scrollTo).toHaveBeenCalledWith(0, 320)
})
