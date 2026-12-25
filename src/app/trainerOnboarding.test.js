import { mockPolicy } from '../data/mockPolicy.js'
import { describe, expect, it } from 'vitest'
import { APPROVAL_FIELDS } from './constants.js'
import { buildTrainerRecord, createTrainerDraft, nextTrainerId, trainerStepErrors, TRAINER_ONBOARDING_STEPS, validateTrainerDraft } from './trainerOnboarding.js'

function validDraft() {
  return { ...createTrainerDraft(mockPolicy), name: ' New Trainer ', email: ' NEW@Example.com ',
    gender: 'Female', trainerType: 'Personal', phone: { countryCode: '+65', number: '91234567' }, birthday: '1990-01-02',
    availabilityBlocks: [{ id: 'a1', days: ['Monday', 'Wednesday'], from: '18:00', to: '19:00' }] }
}

describe('trainer onboarding', () => {
  it('starts with +65, 80/55 rates and all four Owner controls checked', () => {
    const a = createTrainerDraft(mockPolicy), b = createTrainerDraft(mockPolicy)
    expect(a.phone.countryCode).toBe('+65')
    expect(a.rates).toEqual({ peak: '80', offPeak: '55' })
    expect(Object.keys(a.approvalNeeded)).toEqual(APPROVAL_FIELDS.map(([key]) => key))
    expect(Object.values(a.approvalNeeded)).toEqual([false, false, false, false, true, true, true])
    expect(Object.values(createTrainerDraft(mockPolicy, { includeRates: false }).approvalNeeded)).toEqual([true, true, true, true, false, false, true])
    a.approvalNeeded.availability = true
    expect(b.approvalNeeded.availability).toBe(false)
  })
  it('requires complete general information while qualifications remain optional', () => {
    expect(trainerStepErrors(validDraft(), 'general')).toEqual({})
    expect(Object.keys(trainerStepErrors(createTrainerDraft(mockPolicy), 'general'))).toEqual(['name', 'email', 'gender', 'trainerType', 'phoneNumber', 'birthday'])
    expect(trainerStepErrors(createTrainerDraft(mockPolicy), 'rates')).toEqual({})
  })
  it('rejects invalid email, phone, gender and impossible birthday', () => {
    const legacy = { ...validDraft(), email: 'trainer@old..example.test' }
    expect(trainerStepErrors(legacy, 'general').email).toBeTruthy()
    expect(trainerStepErrors(legacy, 'general', { requireComplete: false, existingEmail: legacy.email }).email).toBeUndefined()
    expect(trainerStepErrors(legacy, 'general', { requireComplete: false, existingEmail: 'other@example.test' }).email).toBeTruthy()
    expect(trainerStepErrors({ ...validDraft(), email: 'broken' }, 'general').email).toBeTruthy()
    expect(trainerStepErrors({ ...validDraft(), birthday: '2026-02-30' }, 'general').birthday).toBeTruthy()
    expect(trainerStepErrors({ ...validDraft(), phone: { countryCode: '+65', number: 'xx' } }, 'general').phoneNumber).toBeTruthy()
    expect(trainerStepErrors({ ...validDraft(), gender: '' }, 'general').gender).toBeTruthy()
  })
  it('blocks empty, negative, non-numeric and over-precision rates but accepts zero', () => {
    for (const value of ['', '-1', 'NaN', 'Infinity', '1.001']) {
      expect(trainerStepErrors({ ...validDraft(), rates: { peak: value, offPeak: 55 } }, 'rates').peak).toBeTruthy()
    }
    expect(trainerStepErrors({ ...validDraft(), rates: { peak: '0', offPeak: '55.50' } }, 'rates')).toEqual({})
  })
  it('requires non-overlapping availability and allows adjacent blocks', () => {
    const draft = validDraft()
    expect(trainerStepErrors({ ...draft, availabilityBlocks: [] }, 'availability')).toEqual({})
    draft.availabilityBlocks.push({ days: ['Monday'], from: '18:30', to: '19:30' })
    expect(trainerStepErrors(draft, 'availability').availability).toContain('overlaps')
    draft.availabilityBlocks[1] = { days: ['Monday'], from: '19:00', to: '20:00' }
    expect(trainerStepErrors(draft, 'availability')).toEqual({})
  })
  it('requires boolean controls and preserves checked versus unchecked semantics', () => {
    const draft = validDraft()
    draft.approvalNeeded.sessionTime = false
    expect(trainerStepErrors(draft, 'autonomy')).toEqual({})
    expect(buildTrainerRecord(draft, 't99').approvalNeeded.sessionTime).toBe(false)
    delete draft.approvalNeeded.availability
    expect(trainerStepErrors(draft, 'autonomy').approvalNeeded).toBeTruthy()
  })
  it('normalises the existing profile contract without invented activity or shared state', () => {
    const draft = validDraft()
    draft.phone = { countryCode: '+60', number: '123456789' }
    const record = buildTrainerRecord(draft, 't99')
    expect(record).toMatchObject({ id: 't99', status: 'active', name: 'New Trainer', email: 'new@example.com', phone: '+60 123456789', birthday: '1990-01-02', rates: { peak: 80, offPeak: 55 } })
    expect(record).not.toHaveProperty('monthlyActivity')
    expect(record.availability.Wednesday).toEqual([['18:00', '19:00']])
    draft.availabilityBlocks[0].from = '17:00'
    expect(record.availability.Monday).toEqual([['18:00', '19:00']])
  })
  it('allocates IDs without colliding with trainers or mock identities', () => {
    expect(nextTrainerId([{ id: 't2' }, { id: 't10' }], [{ id: 'u-t11' }])).toBe('t12')
  })
  it('revalidates every named step before creating any record', () => {
    expect(TRAINER_ONBOARDING_STEPS.map(item => item.title)).toEqual(['General Information', 'Training & Rates', 'Trainer Availability', 'Permissions'])
    expect(validateTrainerDraft(validDraft())).toEqual([])
    expect(validateTrainerDraft({ ...validDraft(), email: '', availabilityBlocks: [] })).toEqual(['Email is required.'])
  })
})

it('checks Trainer birthdays, Unicode lengths and blank or pasted control characters', () => {
  const check = patch => trainerStepErrors({ ...validDraft(), ...patch }, 'general', { today: '2026-01-31' })
  expect(check({ name: '🌱'.repeat(200), trainerType: 'X'.repeat(120), qualifications: 'A\n' + 'B'.repeat(9998), birthday: '2026-01-31' })).toEqual({})
  for (const [field, value] of [
    ['birthday', '2026-02-01'], ['birthday', '0000-01-01'], ['name', '\u200b'], ['name', '🌱'.repeat(201)],
    ['trainerType', 'a'.repeat(121)], ['trainerType', 'Coach\u007f'], ['email', 'a'.repeat(310) + '@example.test'],
    ['qualifications', 'x'.repeat(10001)], ['qualifications', 'A\u0000B'],
  ]) expect(check({ [field]: value })[field]).toBeTruthy()
  expect(check({ phone: { countryCode: '+65', number: '1234\t5678' } }).phoneNumber).toBeTruthy()
  expect(trainerStepErrors({ ...validDraft(), phone: { countryCode: '+65', number: '' }, birthday: '' }, 'general', { requireComplete: false })).toEqual({})
})
it('validates both rates against the exact API cent range before review', () => {
  const check = value => trainerStepErrors({ rates: { peak: value, offPeak: value } }, 'rates')
  expect(check('90071992547409.91')).toEqual({})
  expect(check(' 0.01 ')).toEqual({})
  for (const invalid of ['90071992547409.92', '1e2', '3.141', ['3'], true, '   ']) {
    expect(Object.keys(check(invalid))).toEqual(['peak', 'offPeak'])
  }
})
