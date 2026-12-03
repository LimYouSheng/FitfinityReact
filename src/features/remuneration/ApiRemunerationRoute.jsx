import FailureFeedback from '../../components/FailureFeedback.jsx'
import { useEffect, useState } from 'react'
import usePortalData from '../../hooks/usePortalData.js'
import usePortalActions from '../../hooks/usePortalActions.js'
import RemunerationPage from './RemunerationPage.jsx'

/** Load financial records only on the pay route; scope and totals come from verified API responses. */
export default function ApiRemunerationRoute({ cycleKey, trainerId, onNavigate, onOpenSession }) {
  const { snapshot, services } = usePortalData()
  const { runAction, reload } = usePortalActions()
  const { user, sessionGeneration, serverAt, policy } = snapshot
  const selected = user.role === 'owner' ? trainerId : user.trainerId
  const scope = `${user.id}/${sessionGeneration}/${cycleKey ?? ''}/${selected ?? ''}`
  const [state, setState] = useState(null), [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    const load = async () => {
      if (cycleKey && selected) {
        const row = await services.remunerationService.detail({ cycle: cycleKey, trainerId: selected })
        return [{ key: row.cycle.key, cycle: row.cycle, isCurrent: !row.closed, trainers: [row] }]
      }
      return services.remunerationService.list({})
    }
    load().then(views => { if (active) setState({ scope, views }) }).catch(error => { if (active) setState(previous => ({ scope, error, views: ![401, 403, 404].includes(error.status) && !['SESSION_CHANGED', 'SESSION_EXPIRED', 'forbidden', 'unauthorized', 'not_found'].includes(error.code) && previous?.scope === scope ? previous.views : undefined })) })
    return () => { active = false }
  }, [scope, cycleKey, selected, serverAt, services, attempt])
  const current = state?.scope === scope ? state : null
  return <>
    {current?.error && <FailureFeedback error={current.error} onRecover={() => setAttempt(value => value + 1)} reading retained />}
    <RemunerationPage loading={!current?.views} user={user} views={current?.views ?? []} policy={{ ...policy, currency: 'SGD', locale: 'en-SG' }} cycleKey={cycleKey} trainerId={trainerId} onNavigate={onNavigate} onOpenSession={onOpenSession} apiApprovalRecovery onApprove={async (cycle, trainer, revision) => {
    await runAction(() => services.remunerationService.approve({ cycle, trainerId: trainer, revision }), { message: 'Remuneration approved.' })
    setAttempt(value => value + 1)
    await reload()
  }} />
  </>
}
