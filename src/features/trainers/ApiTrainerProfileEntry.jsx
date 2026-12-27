import useProfileReaderKey from '../../hooks/useProfileReaderKey.js'
import { useMemo, useState } from 'react'
import useReturnAfterCoverLoss from '../../hooks/useReturnAfterCoverLoss.js'
import usePortalData, { PortalData } from '../../hooks/usePortalData.js'
import useResourcePage from '../../hooks/useResourcePage.js'
import { directoryQuery, directoryPageKey } from '../../services/apiPortalDirectory.js'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import { ConfirmationCheckScope } from '../../components/ConfirmDialog.jsx'
import TrainerProfileRoute from './TrainerProfileRoute.jsx'
import { portalResourcePolicy } from '../../services/portalResourcePolicy.js'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'

/** Prove the selected profile directly; unrelated directory-page membership is not authority. */
export default function ApiTrainerProfileEntry({ subject, ownerMode, navigate, openClient }) {
  const portal = usePortalData()
  const { snapshot, services } = portal
  const { activeEdit } = useEditGuard()
  const ownProfile = snapshot.accountReads?.trainerProfile
  const self = snapshot.user.role === 'trainer' && snapshot.user.trainerId === subject
  const initial = snapshot.user.role === 'trainer' && snapshot.user.trainerId === subject && ownProfile?.scope?.authority === snapshot.user.selfProfileAuthority && ownProfile?.items?.[0]?.id === subject && Date.now() - ownProfile.validatedAt < portalResourcePolicy.ownProfile.freshFor ? ownProfile : null
  const revision = self ? `${snapshot.serverAt}/${snapshot.user.selfProfileAuthority ?? 'unproven'}` : snapshot.serverAt
  const remote = useResourcePage({ resource: 'trainers', subject }, subject, services.readDirectoryPage, revision, directoryQuery, directoryPageKey, 0, true, initial, 'pagination', Boolean(activeEdit))
  const [receipt, setReceipt] = useState(null)
  const record = remote.items[0]
  const scopeKey = JSON.stringify([snapshot.sessionGeneration, snapshot.user.id, snapshot.user.role, subject, remote.scope?.authority])
  const saved = receipt?.scopeKey === scopeKey && receipt.result.id === record?.id && receipt.result.version > record.version ? receipt.result : null
  const selected = useMemo(() => saved ? { ...record, ...saved } : record, [record, saved])
  const empty = useMemo(() => ({ id: subject, rates: {}, approvalNeeded: {}, availability: {} }), [subject])
  const scope = remote.scope
  const context = useMemo(() => ({ ...portal, snapshot: {
    ...snapshot,
    data: { ...snapshot.data, trainers: selected ? [...snapshot.data.trainers.filter(row => row.id !== subject), selected] : snapshot.data.trainers },
    capabilities: scope ? { ...snapshot.capabilities,
      trainerPersonalWrites: snapshot.capabilities.trainerPersonalWrites && scope.personalWrite,
      trainerRateWrites: snapshot.capabilities.trainerRateWrites && scope.rates,
      trainerAvailabilityWrites: snapshot.capabilities.trainerAvailabilityWrites && scope.ownAvailability,
    } : snapshot.capabilities,
  } }), [portal, snapshot, selected, subject, scope])
  const reader = useProfileReaderKey(snapshot, subject, selected?.status)
  const denied = useReturnAfterCoverLoss(subject, false, remote.error, navigate, selected && ownerMode && 'trainers')
  if (denied) return <p>This trainer is unavailable for your account.</p>
  return <PortalData value={context}>
    {remote.error && <FailureFeedback error={remote.error} onRecover={remote.retry} reading retained />}
    {/* A receipt can seed the next edit immediately, but cannot validate its confirmation. */}
    <ConfirmationCheckScope pending={remote.authorityPending}>
      <TrainerProfileRoute revalidate={remote.revalidateProfile} key={reader} trainer={selected ?? empty} loading={!selected}
        onPermissionsSaved={result => setReceipt({ scopeKey, result })}
        authorityPending={remote.authorityPending && !saved} ownerMode={ownerMode} navigate={navigate} openClient={openClient} />
    </ConfirmationCheckScope>
  </PortalData>
}
