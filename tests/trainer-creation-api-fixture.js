import { directoryData, directoryId } from '../src/test/directory.js'
import { personalNotice } from '../src/test/messageApi.js'

export function setTrainerCreationDirectory(state) {
  const { role } = state.user
  state.directory = { ...directoryData(), viewerId: state.user.id, trainerCreation: true, personalMessages: true,
    trainerProfilePolicy: { defaultCountryCode: '+65', trainerTypes: ['Strength & Conditioning', 'Personal Trainer'] },
    trainerOnboardingPolicy: { availability: { from: '18:00', to: '19:00' }, approvalDefaults: {
      availability: role !== 'owner', sessionTime: role !== 'owner', trainerReassignment: role !== 'owner',
      fixedWeeklySchedule: role !== 'owner', healthFormExchange: true, addClient: role === 'owner', managePackages: role === 'owner',
    }, ...(role === 'owner' ? { trainerRates: { peak: 80, offPeak: 55 } } : {}) } }
  state.messageRecords = []
  if (role === 'admin') { delete state.directory.trainers[0].peak_rate_cents; delete state.directory.trainers[0].off_peak_rate_cents }
  if (role === 'trainer') state.directory.packages = []
}

// Supply both inbox responses for the Owner and invited Trainer on macOS.
// The real API suite independently checks persistence and recipient selection.
function ownerInvitation(state, trainer) {
  const notice = { kind: 'trainer_created', trainerId: trainer.id, actorId: state.user.id, actorName: state.user.name }
  const confirmation = personalNotice({ ...notice, title: 'New trainer created: ' + trainer.name })
  const welcome = personalNotice({ ...notice, id: directoryId(91), title: 'Welcome to OneFitfinity' })
  state.invitedTrainer = { id: directoryId(80), name: trainer.name, email: trainer.email, trainerId: trainer.id, role: 'trainer' }
  state.messageRecords.push({ value: confirmation, recipients: ['owner'] }, { value: welcome, recipients: ['trainer'] })
  state.messageReaderStates ??= new Map()
  state.messageReaderStates.set(state.user.id + '/' + confirmation.id, {
    id: confirmation.id, version: 1, read: true, readAt: confirmation.createdAt,
  })
}

export function trainerCreationApiFixture({ state, path, request, body, json, error }) {
  const receipt = /^\/api\/staff\/trainer-creations\/([^/]+)$/.exec(path)
  if (path !== '/api/staff/trainers' && !receipt) return false
  if (!['owner', 'admin'].includes(state.user.role)) { error('forbidden', 403); return true }
  state.trainerCreationReceipts ??= new Map()
  const key = `${state.user.id}/${receipt?.[1] ?? request.headers['idempotency-key']}`
  const saved = state.trainerCreationReceipts.get(key)
  if (receipt) { if (saved) json(saved); else error('not_found', 404); return true }
  state.trainerCreationAttempts ??= []
  state.trainerCreationAttempts.push({ key, body: structuredClone(body) })
  if (saved && ['sent', 'unknown'].includes(saved.invitation)) { json(saved); return true }
  if (state.directory.trainers.some(row => row.email.toLowerCase() === body.email.toLowerCase())) {
    error('STAFF_EMAIL_EXISTS', 409, 'This email already belongs to a staff account or trainer.')
    return true
  }
  if (state.trainerCreationPending) {
    state.trainerCreationPending = false
    state.trainerCreationReceipts.set(key, { id: directoryId(41), invitation: 'pending' })
    error('INVITATION_RETRY', 503); return true
  }
  const result = { id: directoryId(41), invitation: state.trainerInvitationUnknown ? 'unknown' : 'sent' }
  const trainer = { ...state.directory.trainers[0], id: result.id, version: 1, status: 'active', name: body.name, email: body.email, phone_country_code: body.phone_country_code, phone_number: body.phone_number, birthday: body.birthday, gender: body.gender, trainer_type: body.trainerType, qualifications: body.qualifications, public_profile: body.publicProfile === 'Visible', availability: body.slots.map((slot, index) => ({ id: directoryId(50 + index), weekday: slot.weekday, starts_at: slot.startsAt, ends_at: slot.endsAt })), approve_availability: body.approvalNeeded.availability, approve_session_time: body.approvalNeeded.sessionTime, approve_session_trainer: body.approvalNeeded.trainerReassignment, approve_weekly_schedule: body.approvalNeeded.fixedWeeklySchedule, can_add_client: body.approvalNeeded.addClient, can_manage_packages: body.approvalNeeded.managePackages, can_exchange_health_forms: body.approvalNeeded.healthFormExchange }
  if (state.user.role === 'owner') { trainer.peak_rate_cents = body.rates.peak; trainer.off_peak_rate_cents = body.rates.offPeak }
  trainer.awaiting_first_sign_in = true
  if (state.user.role === 'owner' && result.invitation === 'sent') ownerInvitation(state, trainer)
  state.directory.trainers.push(trainer)
  state.trainerCreationReceipts.set(key, result)
  if (state.trainerCreationUnknown) { state.trainerCreationUnknown = false; error('service_unavailable', 503); return true }
  if (state.trainerCreationRefreshFailure) state.unavailable = true
  json(result); return true
}
