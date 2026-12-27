import { StrictMode, useLayoutEffect, useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ActionConfirmationProvider, useActionConfirmation } from './ActionConfirmationProvider.jsx'
import ConfirmDialog, { ConfirmationCheckScope } from './ConfirmDialog.jsx'
import SavingLabel from './SavingLabel.jsx'
import { NotificationProvider } from './NotificationProvider.jsx'
import { PortalDataProvider } from './PortalDataProvider.jsx'
import { PORTAL_SESSION_ENDED } from '../hooks/usePortalData.js'

function ReviewHarness({ outcomes }) {
  const confirmAction = useActionConfirmation()
  const [open, setOpen] = useState(true)

  return (
    <ConfirmDialog
      open={open}
      title="Review change"
      confirmLabel="Review"
      onCancel={() => setOpen(false)}
      onConfirm={async () => {
        setOpen(false)
        outcomes.review = await confirmAction({ title: 'Submit change?', message: 'Confirm the API action.' })
      }}
    />
  )
}

describe('action confirmation', () => {
  it('allows a confirmation to follow a review dialog', async () => {
    const outcomes = {}
    render(
      <StrictMode><ActionConfirmationProvider>
        <ReviewHarness outcomes={outcomes} />
      </ActionConfirmationProvider></StrictMode>,
    )

    expect(document.body.style.position).toBe('fixed')
    expect(document.documentElement.style.overflow).toBe('hidden')
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    expect(screen.getByRole('dialog', { name: 'Submit change?' })).toBeVisible()
    expect(document.body.style.position).toBe('fixed')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(outcomes.review).toBe(true))
    await waitFor(() => expect(document.body.style.position).toBe(''))
    expect(document.documentElement.style.overflow).toBe('')
  })
})

afterEach(cleanup)


function Caller({ capture, reviewKey, paused, change }) {
  const confirm = useActionConfirmation(reviewKey, paused, change)
  useLayoutEffect(() => { capture.current = confirm }, [capture, confirm])
  return null
}

it('retires a private confirmation and rejects it when its calling screen unmounts', async () => {
  const caller = {}
  const app = visible => <ActionConfirmationProvider>{visible && <Caller capture={caller} />}</ActionConfirmationProvider>
  const view = render(app(true))
  let pending
  act(() => { pending = caller.current({ title: 'Save private record?', message: 'Private reviewed values' }) })
  expect(screen.getByText('Private reviewed values')).toBeVisible()
  view.rerender(app(false))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(await pending).toBe(false)
})

it('does not reopen a confirmation from a late callback belonging to a retired screen', async () => {
  const caller = {}
  const app = visible => <ActionConfirmationProvider>{visible && <Caller capture={caller} />}</ActionConfirmationProvider>
  const view = render(app(true))
  const retired = caller.current
  view.rerender(app(false))
  let pending
  act(() => { pending = retired({ title: 'Old confirmation', message: 'Old account detail' }) })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(await pending).toBe(false)
})

it('retiring an older caller cannot dismiss a newer caller confirmation', async () => {
  const first = {}, second = {}
  const app = both => <ActionConfirmationProvider>{both && <Caller capture={first} />}<Caller capture={second} /></ActionConfirmationProvider>
  const view = render(app(true))
  let original, replacement
  act(() => { original = first.current({ title: 'First', message: 'First details' }) })
  act(() => { replacement = second.current({ title: 'Second', message: 'Second details' }) })
  expect(await original).toBe(false)
  view.rerender(app(false))
  expect(screen.getByRole('dialog', { name: 'Second' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Confirm', exact: true }))
  expect(await replacement).toBe(true)
})

it('session termination retires a confirmation even when its caller remains mounted', async () => {
  const caller = {}
  render(<ActionConfirmationProvider><Caller capture={caller} /></ActionConfirmationProvider>)
  let pending
  act(() => { pending = caller.current({ title: 'Leave old edit?', message: 'Old account detail' }) })
  act(() => { window.dispatchEvent(new Event(PORTAL_SESSION_ENDED)) })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(await pending).toBe(false)
})

it('provider teardown resolves a pending decision as cancelled', async () => {
  const caller = {}, outcome = {}
  const view = render(<ActionConfirmationProvider><Caller capture={caller} /></ActionConfirmationProvider>)
  act(() => { void caller.current({ title: 'Pending decision' }).then(value => { outcome.value = value }) })
  view.unmount()
  await waitFor(() => expect(outcome.value).toBe(false))
})

it('an old abort signal cannot dismiss a replacement confirmation', async () => {
  const caller = {}, firstSignal = new AbortController(), nextSignal = new AbortController()
  render(<ActionConfirmationProvider><Caller capture={caller} /></ActionConfirmationProvider>)
  let first, next
  act(() => { first = caller.current({ title: 'First', signal: firstSignal.signal }) })
  act(() => { next = caller.current({ title: 'Next', signal: nextSignal.signal }) })
  expect(await first).toBe(false)
  act(() => firstSignal.abort())
  expect(screen.getByRole('dialog', { name: 'Next' })).toBeVisible()
  act(() => nextSignal.abort())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(await next).toBe(false)
})

it('an already retired request cannot replace a live confirmation', async () => {
  const caller = {}, retired = new AbortController()
  retired.abort()
  render(<ActionConfirmationProvider><Caller capture={caller} /></ActionConfirmationProvider>)
  let live, rejected
  act(() => { live = caller.current({ title: 'Live request' }) })
  act(() => { rejected = caller.current({ title: 'Retired request', signal: retired.signal }) })
  expect(await rejected).toBe(false)
  expect(screen.getByRole('dialog', { name: 'Live request' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Confirm', exact: true }))
  expect(await live).toBe(true)
})

it('locks Confirm, Cancel and Close with one inline spinner until the write finishes', async () => {
  const caller = {}
  const write = Promise.withResolvers()
  let calls = 0
  render(<ActionConfirmationProvider><Caller capture={caller} /></ActionConfirmationProvider>)
  act(() => { void caller.current({ title: 'Create Admin?' }, () => { calls++; return write.promise }) })
  const submit = screen.getByRole('button', { name: 'Confirm' })
  await act(async () => { fireEvent.click(submit); fireEvent.click(submit) })
  expect(submit).toBeDisabled()
  expect(submit).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Close dialog' })).toBeDisabled()
  expect(submit.querySelector('.saving-spinner')).toBeVisible()
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(calls).toBe(1)
  await act(async () => write.resolve())
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('pauses background progress while the user decides whether to leave a pending preview', async () => {
  function Preview() {
    const confirm = useActionConfirmation()
    const cancel = () => confirm({ title: 'Leave without saving?', confirmLabel: 'Leave', cancelLabel: 'Stay' })
    return <ConfirmDialog open title="Review" preparingLabel="Checking" confirmLabel="Reactivate Client" onCancel={cancel} />
  }
  render(<ActionConfirmationProvider><Preview /></ActionConfirmationProvider>)
  const preview = screen.getByRole('button', { name: 'Checking' })
  expect(preview.querySelector('.saving-spinner')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(preview).toBeDisabled()
  expect(preview).toHaveAccessibleName('Reactivate Client')
  expect(document.querySelector('.saving-spinner')).toBeNull()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stay' })))
  expect(screen.getByRole('button', { name: 'Checking' })).toBe(preview)
  expect(preview).toBeDisabled()
  expect(preview.querySelector('.saving-spinner')).toBeVisible()
})

it('preserves the original editor caption behind Confirm and shows progress only on the top action', async () => {
  const write = Promise.withResolvers()
  function Editor() {
    const confirm = useActionConfirmation()
    const [saving, setSaving] = useState(false)
    const save = () => confirm({ title: 'Save this exercise?' }, async () => {
      setSaving(true)
      await write.promise
      setSaving(false)
    })
    return <button type="button" disabled={saving} onClick={save}>
      {saving ? <SavingLabel>Save Exercise</SavingLabel> : 'Save Exercise'}
    </button>
  }
  render(<ActionConfirmationProvider><Editor /></ActionConfirmationProvider>)
  const edit = screen.getByRole('button', { name: 'Save Exercise' })
  fireEvent.click(edit)
  const decision = screen.getByRole('button', { name: 'Confirm' })
  await act(async () => fireEvent.click(decision))
  expect(edit).toBeDisabled()
  expect(edit).toHaveTextContent(/^Save Exercise$/)
  expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
  expect(decision.querySelector('.saving-spinner')).toBeVisible()
  await act(async () => write.resolve())
  expect(edit).toBeEnabled()
  expect(document.querySelector('.saving-spinner')).toBeNull()
})

it.each(['ready', 'preparing'])('withdraws a %s decision when the reviewed record changes', async stage => {
  const caller = {}
  const ready = Promise.withResolvers()
  const app = key => <ActionConfirmationProvider><Caller capture={caller} reviewKey={key} /></ActionConfirmationProvider>
  const view = render(app('one'))
  const original = caller.current
  let decision
  await act(async () => {
    decision = original({ title: 'Version one?', prepare: stage === 'ready' ? undefined : () => ready.promise }, () => {
      throw new Error('An obsolete decision must never commit')
    })
  })
  expect(screen.getByRole('dialog', { name: 'Version one?' })).toBeVisible()
  view.rerender(app('two'))
  expect(screen.queryByRole('dialog')).toBeNull()
  await expect(decision).resolves.toBe(false)
  act(() => { void caller.current({ title: 'Version two?' }) })
  await act(async () => ready.resolve(true))
  await expect(original({ title: 'Retired callback' })).resolves.toBe(false)
  expect(screen.getByRole('dialog', { name: 'Version two?' })).toBeVisible()
})

it('retains a submitted confirmation until settlement if the displayed revision changes', async () => {
  const caller = {}, write = Promise.withResolvers()
  const app = key => <ActionConfirmationProvider><Caller capture={caller} reviewKey={key} /></ActionConfirmationProvider>
  const view = render(app(1))
  act(() => { void caller.current({ title: 'Record?' }, () => write.promise) })
  const decision = screen.getByRole('button', { name: 'Confirm' })
  await act(async () => fireEvent.click(decision))
  view.rerender(app(2))
  expect(decision).toBeDisabled()
  expect(decision.querySelector('.saving-spinner')).toBeVisible()
  await act(async () => write.resolve())
  expect(screen.queryByRole('dialog')).toBeNull()
})


it('pauses only the active owner, keeps Cancel available and never revives a cancelled decision', async () => {
  const first = {}, other = {}
  const app = (paused, unrelated) => <ActionConfirmationProvider>
    <Caller capture={first} paused={paused} /><Caller capture={other} paused={unrelated} />
  </ActionConfirmationProvider>
  const view = render(app(false, false))
  let decision
  act(() => { decision = first.current({ title: 'Review original values?' }) })
  const submit = screen.getByRole('button', { name: 'Confirm' })
  view.rerender(app(false, true))
  expect(submit).toBeEnabled()
  view.rerender(app(true, false))
  expect(submit).toBeDisabled()
  expect(submit.querySelector('.saving-spinner')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await expect(decision).resolves.toBe(false)
  view.rerender(app(false, false))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('keeps a prepared decision paused until its owner is ready, then lets a single submission finish', async () => {
  const caller = {}, prepare = Promise.withResolvers(), write = Promise.withResolvers()
  const app = paused => <ActionConfirmationProvider><Caller capture={caller} paused={paused} /></ActionConfirmationProvider>
  const view = render(app(true))
  let calls = 0
  await act(async () => { void caller.current({ title: 'Original review', prepare: () => prepare.promise }, () => { calls++; return write.promise }) })
  const submit = screen.getByRole('button', { name: 'Confirm' })
  await act(async () => prepare.resolve(true))
  expect(submit).toBeDisabled()
  expect(submit.querySelector('.saving-spinner')).toBeNull()
  view.rerender(app(false))
  expect(submit).toBeEnabled()
  await act(async () => fireEvent.click(submit))
  view.rerender(app(true))
  expect(submit).toBeDisabled()
  expect(submit.querySelector('.saving-spinner')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  await act(async () => write.resolve())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(calls).toBe(1)
})

describe('returning to a confirmation', () => {
  async function openReview() {
    const snapshot = { user: { id: 'owner', role: 'owner' }, data: {}, capabilities: { realAuthentication: true } }
    const check = Promise.withResolvers(), retry = Promise.withResolvers()
    let loads = 0
    const services = { load: async () => ++loads === 1 ? snapshot : loads === 2 ? check.promise : retry.promise }
    const outcomes = {}
    await act(async () => {
      render(<ActionConfirmationProvider>
        <PortalDataProvider services={services}><ReviewHarness outcomes={outcomes} /></PortalDataProvider>
      </ActionConfirmationProvider>)
    })
    return { check, retry, snapshot, outcomes, loads: () => loads }
  }

  it.each(['Review', 'Confirm'])('keeps the original %s on screen across visibility and focus and waits for a deliberate tap', async label => {
    const { check, snapshot, outcomes, loads } = await openReview()
    if (label === 'Confirm') fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    const button = screen.getByRole('button', { name: label })
    act(() => { fireEvent(document, new Event('visibilitychange')); fireEvent.focus(window) })
    expect(loads()).toBe(2)
    expect(button).toBeDisabled()
    expect(button.querySelector('.saving-spinner')).toBeNull()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    fireEvent.click(button)
    await act(async () => check.resolve(snapshot))
    expect(outcomes.review).toBeUndefined()
    expect(screen.getByRole('button', { name: label })).toBe(button)
    expect(button).toBeEnabled()
    if (label === 'Review') fireEvent.click(button)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm' })))
    expect(outcomes.review).toBe(true)
    expect(loads()).toBe(2)
  })

  it.each(['Review', 'Confirm'])('keeps Close final when the browser restores %s and then focuses it', async label => {
    const { check, snapshot, outcomes, loads } = await openReview()
    if (label === 'Confirm') fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    const restore = Object.assign(new Event('pageshow'), { persisted: true })
    fireEvent(window, restore)
    expect(screen.getByRole('button', { name: label })).toBeDisabled()
    fireEvent.focus(window)
    expect(loads()).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await act(async () => check.resolve(snapshot))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(outcomes.review).toBe(label === 'Confirm' ? false : undefined)
    expect(loads()).toBe(2)
  })

  it('waits for the last relevant check and preserves an already submitted action', async () => {
    const caller = {}, check = Promise.withResolvers(), write = Promise.withResolvers()
    const snapshot = { user: { id: 'owner', role: 'owner' }, data: {}, capabilities: { realAuthentication: true } }
    let loads = 0, calls = 0
    const services = { load: async () => ++loads === 1 ? snapshot : check.promise }
    const view = (list, detail) => <ActionConfirmationProvider>
      <PortalDataProvider services={services}>
        <ConfirmationCheckScope pending={list}>
          <ConfirmationCheckScope pending={detail}><Caller capture={caller} /></ConfirmationCheckScope>
        </ConfirmationCheckScope>
      </PortalDataProvider>
    </ActionConfirmationProvider>
    const { rerender } = render(view(false, false))
    await act(async () => { void caller.current({ title: 'Save?' }, () => { calls++; return write.promise }) })
    const confirm = screen.getByRole('button', { name: 'Confirm' })
    fireEvent.focus(window)
    rerender(view(true, false))
    await act(async () => check.resolve(snapshot))
    expect(confirm).toBeDisabled()
    rerender(view(false, true))
    expect(confirm).toBeDisabled()
    rerender(view(false, false))
    expect(confirm).toBeEnabled()
    await act(async () => fireEvent.click(confirm))
    rerender(view(true, true))
    expect(confirm).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(document.querySelectorAll('.saving-spinner')).toHaveLength(1)
    await act(async () => write.resolve())
    rerender(view(false, false))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(calls).toBe(1)
  })

  it.each(['network', 'service', 'page'])('keeps the original Confirm paused after a failed %s check until one successful reconnect', async failure => {
    const { check, retry, snapshot, outcomes, loads } = await openReview()
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    const confirm = screen.getByRole('button', { name: 'Confirm' })
    act(() => { fireEvent(document, new Event('visibilitychange')); fireEvent.focus(window) })
    expect(loads()).toBe(2)
    await act(async () => {
      if (failure === 'page') check.resolve({ ...snapshot, resources: { calendar: { ready: true, error: 'Unavailable' } } })
      else check.reject(Object.assign(new Error('Unavailable'), { code: failure === 'network' ? 'NETWORK_ERROR' : 'UNAVAILABLE', status: 503 }))
    })
    expect(confirm).toBeDisabled()
    expect(confirm.querySelector('.saving-spinner')).toBeNull()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    fireEvent.click(confirm)
    act(() => { fireEvent(window, new Event('online')); fireEvent(window, new Event('online')) })
    expect(loads()).toBe(3)
    expect(confirm).toBeDisabled()
    await act(async () => retry.resolve(snapshot))
    expect(screen.getByRole('button', { name: 'Confirm' })).toBe(confirm)
    expect(confirm).toBeEnabled()
    expect(outcomes.review).toBeUndefined()
    await act(async () => fireEvent.click(confirm))
    expect(outcomes.review).toBe(true)
  })

  it('pauses an already open review on an offline return and waits for the connected check', async () => {
    const { check, snapshot, loads } = await openReview()
    const review = screen.getByRole('button', { name: 'Review' })
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      fireEvent(document, new Event('visibilitychange'))
      expect(review).toBeDisabled()
      expect(loads()).toBe(1)
      online.mockReturnValue(true)
      fireEvent(window, new Event('online'))
      expect(loads()).toBe(2)
      expect(review).toBeDisabled()
      await act(async () => check.resolve(snapshot))
      expect(review).toBeEnabled()
    } finally { online.mockRestore() }
  })

  it('checks the open review on return when connectivity was restored in the background', async () => {
    const { check, snapshot, loads } = await openReview()
    const review = screen.getByRole('button', { name: 'Review' })
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    try {
      fireEvent(document, new Event('visibilitychange'))
      fireEvent(window, new Event('offline'))
      fireEvent(window, new Event('online'))
      expect(loads()).toBe(1)
      hidden.mockReturnValue(false)
      fireEvent(document, new Event('visibilitychange'))
      expect(review).toBeDisabled()
      expect(loads()).toBe(2)
      await act(async () => check.resolve(snapshot))
      expect(review).toBeEnabled()
    } finally { hidden.mockRestore() }
  })

  it('retires a failed return check when a local review is cancelled', async () => {
    const { check, loads } = await openReview()
    fireEvent.focus(window)
    await act(async () => check.reject(new Error('Unavailable')))
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent(window, new Event('online'))
    expect(loads()).toBe(2)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps cancellation final when a pending return check finishes', async () => {
    const { check, snapshot, outcomes } = await openReview()
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    fireEvent.focus(window)
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await act(async () => check.resolve(snapshot))
    expect(outcomes.review).toBe(false)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})


it('explains a changed decision only for its active owner and only before submission', async () => {
  const a = {}, b = {}, write = Promise.withResolvers()
  const view = (first, second, grant = true) => <NotificationProvider><ActionConfirmationProvider>
    <Caller capture={a} reviewKey={first + '/' + grant} change={{ revision: first, message: 'First record changed.' }} />
    <Caller capture={b} reviewKey={second} change={{ revision: second, message: 'Second record changed.' }} />
  </ActionConfirmationProvider></NotificationProvider>
  const { rerender } = render(view(1, 1))
  act(() => { void a.current({ title: 'First decision' }) })
  rerender(view(1, 2))
  expect(screen.getByRole('dialog')).toBeVisible()
  rerender(view(1, 2, false))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  act(() => { void b.current({ title: 'Second decision' }) })
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  rerender(view(2, 3))
  expect(screen.queryByRole('alert')).toBeNull()
  act(() => { void a.current({ title: 'Submit first' }, () => write.promise) })
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm' })))
  rerender(view(3, 3))
  expect(screen.queryByRole('alert')).toBeNull()
  await act(async () => write.resolve())
  act(() => { void b.current({ title: 'Review second' }) })
  rerender(view(4, 4))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('Second record changed.')
})
