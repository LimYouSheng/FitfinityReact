import { ConfirmationCheckScope } from '../../components/ConfirmDialog.jsx'
import { batchApprovalNotice } from '../../app/actionNotifications.js'
import { canManageRemuneration } from '../../app/permissions.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useState } from 'react'
import usePortalData from '../../hooks/usePortalData.js'
import usePortalActions from '../../hooks/usePortalActions.js'
import RemunerationPage from './RemunerationPage.jsx'
import usePageState from '../../hooks/usePageState.js'
import { matchesCycle } from '../../app/remuneration.js'
import useResourcePage from '../../hooks/useResourcePage.js'
import { pageRecovery } from '../../hooks/pageRecovery.js'
import { payPageQuery, payPageKey, payDetailQuery, payDetailKey } from '../../services/apiPortalPay.js'
import { portalResourcePolicy } from '../../services/portalResourcePolicy.js'
import { businessClock } from '../../app/clock.js'

/** Reuse an already warmed self summary without fetching history or inventing line records. */
function useWarmedPaySummary(cycleKey) {
  const { snapshot, services } = usePortalData()
  const observeRead = services.observeRead
  const [state, setState] = useState(null)
  const self = snapshot.user.role === 'trainer' ? snapshot.user.trainerId : null
  const binding = `${snapshot.user.id}/${snapshot.sessionGeneration}/${self}/${cycleKey}`
  useEffect(() => {
    if (!self || !observeRead) return
    let active = true, unsubscribe
    Promise.resolve(observeRead({ key: payPageKey({ cycle: cycleKey }), onChange: event => {
      if (!active) return
      const retained = event?.retained
      setState(retained ? { ...retained, binding, serverTime: event.serverTime, receivedAt: Date.now() } : null)
    } })).then(dispose => { if (active) unsubscribe = dispose; else dispose?.() }, () => { if (active) setState(null) })
    return () => { active = false; unsubscribe?.() }
  }, [binding, self, cycleKey, observeRead])
  const today = Number.isFinite(state?.serverTime) ? businessClock(new Date(state.serverTime + Date.now() - state.receivedAt)).date : null
  return state?.binding === binding && Date.now() - state.validatedAt < portalResourcePolicy.remuneration.freshFor && state.value.businessDate === today && state.value.cycle?.key === cycleKey && state.value.items.length === 1 && state.value.items[0].trainerId === self ? state.value.totals : null
}

function CycleOverview({ cycleKey, onNavigate, onOpenSession }) {
  const { snapshot, services } = usePortalData()
  const { runAction, reload } = usePortalActions()
  // Keep this login's mounted rows while a foreground identity check advances
  // serverAt. Resource denial, invalidation with withholding and scope changes
  // still retire the data in useResourcePage.
  const historyFilters = usePageState('remuneration.filters', {})
  const [filters] = historyFilters
  const initial = useResourcePage(cycleKey ? { cycle: cycleKey } : { history: true, ...filters }, cycleKey ?? JSON.stringify(filters), services.readPayPage, snapshot.serverAt, payPageQuery, payPageKey, 0, true)
  // A warmed first page cannot stand in for a whole-cycle approval.
  const partial = cycleKey && initial.pageCount > 1
  const complete = useResourcePage({ cycle: cycleKey, complete: true }, cycleKey, partial ? services.readPayPage : null, snapshot.serverAt, payPageQuery, payPageKey, 0, true, null, 'payComplete')
  const page = partial ? complete : initial
  const recovery = pageRecovery(initial, complete)
  // The current month is prepared. The user's historical months are still read on demand.
  const month = snapshot.currentPayCycle
  const prepared = !cycleKey && month && matchesCycle({ key: month, isCurrent: true }, filters) && page.pending && !page.error && page.requestedPage === 1
    ? services.peekRead?.({ key: payPageKey({ cycle: month }) }) : null
  const summary = prepared?.value
  const remote = summary?.isCurrent && summary.cycle.key === month && summary.businessDate === snapshot.businessDate
    && Date.now() - prepared.validatedAt < portalResourcePolicy.remuneration.freshFor
    ? { ...page, pending: false, items: [{ key: month, cycle: summary.cycle, totals: summary.totals, isCurrent: true }] } : page
  const views = !cycleKey ? remote.items : remote.cycle ? [{ key: remote.cycle.key, cycle: remote.cycle, isCurrent: remote.isCurrent, trainers: remote.items, totals: remote.totals }] : []
  const retained = Boolean(cycleKey ? remote.cycle : remote.currentPage)
  const unavailable = remote.error?.resourceDenied || remote.error?.status === 403
  const loading = remote.pending || Boolean(remote.error && !retained && !unavailable)
  return <ConfirmationCheckScope pending={remote.authorityPending || initial.authorityPending}>
    {recovery && <FailureFeedback error={recovery.error} onRecover={recovery.retry} reading retained />}
    <RemunerationPage recovery={services.peekRecovery?.({ resource: 'remuneration', id: cycleKey })} user={snapshot.user} views={views} policy={{ ...snapshot.policy, currency: 'SGD', locale: 'en-SG' }} cycleKey={cycleKey} onNavigate={onNavigate} onOpenSession={onOpenSession} loading={loading} remote={{ ...remote, historyFilters }}
      readDetail={services.remunerationService?.detail} onApproveAll={async intent => {
        try { await runAction(() => services.remunerationService.approveAll(intent), batchApprovalNotice(intent)) }
        finally { remote.retry() }
        await reload()
      }} />
  </ConfirmationCheckScope>
}

function CachedPayRecord({ cycleKey, trainerId, onNavigate, onOpenSession }) {
  const { snapshot, services } = usePortalData()
  const { runAction, reload } = usePortalActions()
  const selected = canManageRemuneration(snapshot.user) ? trainerId : snapshot.user.trainerId
  const remote = useResourcePage({ cycle: cycleKey, trainerId: selected }, `${cycleKey}/${selected}`, services.readPayDetail, snapshot.serverAt, payDetailQuery, payDetailKey, 0, true)
  const record = remote.items[0]
  const denied = remote.error?.resourceDenied || remote.error?.status === 403
  const warmTotals = useWarmedPaySummary(cycleKey)
  return <ConfirmationCheckScope pending={remote.authorityPending}>
    {remote.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
    <RemunerationPage recovery={services.peekRecovery?.({ resource: 'remuneration', id: `${cycleKey}/${selected}` })} user={snapshot.user} policy={{ ...snapshot.policy, currency: 'SGD', locale: 'en-SG' }} views={record ? [{ key: record.cycle.key, cycle: record.cycle, isCurrent: !record.closed, trainers: [record] }] : []} cycleKey={cycleKey} trainerId={trainerId} onNavigate={onNavigate} onOpenSession={onOpenSession} loading={!record && !denied} loadingTotals={denied ? null : warmTotals} apiApprovalRecovery onApprove={async (cycle, trainer, revision, retryOnly) => {
      try { await runAction(() => services.remunerationService.approve({ cycle, trainerId: trainer, revision, ...(retryOnly && { retryOnly }) }), { message: 'Remuneration approved.' }) }
      catch (error) {
        if (error.code === 'state_conflict' && error.status === 409 && !error.commandPending) {
          // The rejection has settled the request. Let the confirmation close
          // while the rejected revision remains disabled during this read.
          void remote.revalidatePage().catch(failure => {
            if (![401, 403, 404].includes(failure.status)) remote.retry()
          })
        }
        throw error
      }
      remote.retry()
      await reload()
    }} />
  </ConfirmationCheckScope>
}

/** Load financial records only on the pay route; scope and totals come from verified API responses. */
export default function ApiRemunerationRoute({ cycleKey, trainerId, onNavigate, onOpenSession }) {
  const { snapshot, services } = usePortalData()
  if (snapshot.capabilities?.readCaching && services.readPayPage && !trainerId && (!cycleKey || canManageRemuneration(snapshot.user))) return <CycleOverview cycleKey={cycleKey} onNavigate={onNavigate} onOpenSession={onOpenSession} />
  if (snapshot.capabilities?.readCaching && services.readPayDetail && cycleKey) return <CachedPayRecord cycleKey={cycleKey} trainerId={trainerId} onNavigate={onNavigate} onOpenSession={onOpenSession} />
  return <PayRecords cycleKey={cycleKey} trainerId={trainerId} onNavigate={onNavigate} onOpenSession={onOpenSession} />
}

function PayRecords({ cycleKey, trainerId, onNavigate, onOpenSession }) {
  const { snapshot, services } = usePortalData()
  const { runAction, reload } = usePortalActions()
  const { user, sessionGeneration, serverAt, policy } = snapshot
  const selected = canManageRemuneration(user) ? trainerId : user.trainerId
  const scope = `${user.id}/${sessionGeneration}/${cycleKey ?? ''}/${selected ?? ''}`
  const [state, setState] = useState(null), [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    const load = async () => {
      if (cycleKey && selected) {
        const row = await services.remunerationService.detail({ cycle: cycleKey, trainerId: selected, ...(attempt > 0 && { fresh: true }) })
        return [{ key: row.cycle.key, cycle: row.cycle, isCurrent: !row.closed, trainers: [row] }]
      }
      return services.remunerationService.list({})
    }
    load().then(views => { if (active) setState({ scope, views, serverAt }) }).catch(error => { if (active) setState(previous => ({ scope, serverAt: previous?.serverAt, error, views: ![401, 403, 404].includes(error.status) && !['SESSION_CHANGED', 'SESSION_EXPIRED', 'forbidden', 'unauthorized', 'not_found'].includes(error.code) && previous?.scope === scope ? previous.views : undefined })) })
    return () => { active = false }
  }, [scope, cycleKey, selected, serverAt, services, attempt])
  const current = state?.scope === scope ? state : null
  return <ConfirmationCheckScope pending={current?.serverAt !== serverAt}>
    {current?.error && <FailureFeedback error={current.error} onRecover={() => setAttempt(value => value + 1)} reading retained />}
    <RemunerationPage onStale={() => setAttempt(value => value + 1)} recovery={services.peekRecovery?.({ resource: 'remuneration', id: selected ? `${cycleKey}/${selected}` : cycleKey })} loading={!current?.views} user={user} views={current?.views ?? []} policy={{ ...policy, currency: 'SGD', locale: 'en-SG' }} cycleKey={cycleKey} trainerId={trainerId} onNavigate={onNavigate} onOpenSession={onOpenSession} apiApprovalRecovery readDetail={services.remunerationService.detail} onApproveAll={async intent => {
    try { await runAction(() => services.remunerationService.approveAll(intent), batchApprovalNotice(intent)) }
    finally { setAttempt(value => value + 1) }
    await reload()
  }} onApprove={async (cycle, trainer, revision, retryOnly) => {
    try { await runAction(() => services.remunerationService.approve({ cycle, trainerId: trainer, revision, ...(retryOnly && { retryOnly }) }), { message: 'Remuneration approved.' }) }
    catch (error) {
      if (error.code === 'state_conflict' && error.status === 409 && !error.commandPending) setAttempt(value => value + 1)
      throw error
    }
    setAttempt(value => value + 1)
    await reload()
  }} />
  </ConfirmationCheckScope>
}
