import { canManageTrainerGrants } from '../app/permissions.js'
import { ApiError } from './apiClient.js'
import { reconciledCommand } from './apiCommand.js'

const fields = ['availability', 'sessionTime', 'trainerReassignment', 'fixedWeeklySchedule', 'addClient', 'managePackages', 'healthFormExchange']
export function trainerApprovalCommands(http, actionSession, committed) {
  const save = reconciledCommand(http, actionSession, {
    scopeFor: input => input.id,
    committed, allowed: canManageTrainerGrants, label: 'Trainer permissions', path: input => `/api/trainers/${input.id}/approvals`, receiptPath: '/api/trainer-approval-saves',
    bodyFor: ({ expectedVersion, approvalNeeded }) => ({ expectedVersion, approvalNeeded }),
    validate(value, input) {
      if (value?.id !== input.id || value.version !== input.expectedVersion + 1 || Object.keys(value).some(key => !['id', 'version', 'approvalNeeded'].includes(key)) || Object.keys(value.approvalNeeded ?? {}).length !== fields.length || fields.some(field => typeof value.approvalNeeded[field] !== 'boolean' || value.approvalNeeded[field] !== input.approvalNeeded[field])) throw new ApiError('API_RESPONSE', 'The Trainer permission changes could not be verified.')
      return value
    },
  })
  const command = (input, generation, options) => {
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(input.id) || !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1 || Object.keys(input.approvalNeeded ?? {}).length !== fields.length || fields.some(field => typeof input.approvalNeeded[field] !== 'boolean')) throw new ApiError('INVALID_REQUEST', 'Reload the Trainer and review all permissions before saving.')
    return save(input, generation, options)
  }
  command.recovery = save
  return command
}
