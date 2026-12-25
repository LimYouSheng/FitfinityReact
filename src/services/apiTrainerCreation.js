import { trainerRateCents, validateTrainerDraft } from '../app/trainerOnboarding.js'
import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const pendingCodes = ['INVITATION_BUSY', 'STAFF_IDENTITY_CONFLICT', 'STAFF_INACTIVE']
function trainerCreationBody({ draft }) {
  return { name: draft.name, email: draft.email, phone_country_code: draft.phone.countryCode, phone_number: draft.phone.number,
    birthday: draft.birthday, gender: draft.gender, trainerType: draft.trainerType, qualifications: draft.qualifications ?? '', publicProfile: draft.publicProfile,
    ...(Object.hasOwn(draft, 'rates') ? { rates: { peak: trainerRateCents(draft.rates.peak), offPeak: trainerRateCents(draft.rates.offPeak) } } : {}),
    slots: draft.availabilityBlocks.flatMap(block => block.days.map(day => ({ weekday: days.indexOf(day), startsAt: block.from, endsAt: block.to }))),
    approvalNeeded: draft.approvalNeeded }
}
export function trainerCreationCommands(http, actionSession) {
  const save = reconciledCommand(http, actionSession, {
    label: 'Trainer creation', path: () => '/api/staff/trainers', receiptPath: '/api/staff/trainer-creations',
    keyFor: input => input.draft.requestId, bodyFor: trainerCreationBody,
    resumeProvisioning: true,
    complete: value => ['sent', 'unknown'].includes(value.invitation),
    definitiveRejection: error => error.status >= 400 && error.status < 500 && error.code !== 'DAILY_MFA_REQUIRED' && !pendingCodes.includes(error.code),
    validate(value) {
      if (!uuid(value?.id) || !['pending', 'sending', 'sent', 'unknown'].includes(value.invitation) || Object.keys(value).some(key => !['id', 'invitation'].includes(key))) throw new ApiError('API_RESPONSE', 'Trainer creation could not be verified.')
      return value
    },
  })
  return {
    async create(input, generation) {
      const draft = input?.draft
      if (draft?.receiptOnly) {
        if (uuid(draft.requestId) && save.pendingInput(generation)?.draft.requestId === draft.requestId) {
          const recovered = await save.reconcile(generation)
          if (recovered) return recovered.result
        }
        throw Object.assign(new ApiError('SAVE_UNCERTAIN', 'We couldn’t confirm the original Trainer invitation.'), { commandPending: true })
      }
      if (!uuid(draft?.requestId) || !draft.phone || !Array.isArray(draft.availabilityBlocks) || draft.availabilityBlocks.some(b => !Array.isArray(b?.days)) || !draft.approvalNeeded) throw new ApiError('INVALID_REQUEST', 'Review the complete trainer creation form.')
      const [error] = validateTrainerDraft(draft, { includeRates: Object.hasOwn(draft, 'rates') })
      if (error) throw new ApiError('INVALID_REQUEST', error)
      try { return await save(input, generation) }
      catch (error) {
        if (pendingCodes.includes(error.code) && save.pendingInput(generation)) throw new ApiError('SAVE_UNCERTAIN', error.message)
        throw error
      }
    },
  }
}
