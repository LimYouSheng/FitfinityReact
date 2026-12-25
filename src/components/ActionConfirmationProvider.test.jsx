import { StrictMode, useLayoutEffect, useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ActionConfirmationProvider, useActionConfirmation } from './ActionConfirmationProvider.jsx'
import ConfirmDialog from './ConfirmDialog.jsx'
import SavingLabel from './SavingLabel.jsx'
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


function Caller({ capture, reviewKey, paused }) {
  const confirm = useActionConfirmation(reviewKey, paused)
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
