import DateField from '../../components/DateField.jsx'
import SelectField from '../../components/SelectField.jsx'
import Field from '../../components/OnboardingField.jsx'
import { COUNTRY_CODES, RELATIONSHIPS, GENDERS } from '../../app/contact.js'

export default function ClientPersonFields({ person, labelPrefix, errors = {}, requireComplete = false, showLegacyNotes = false, onChange }) {
  const patch = next => onChange({ ...person, ...next })

  return (
    <div className="onboarding-grid">
      <Field label={`${labelPrefix} name`} required error={errors.name} className="onboarding-span-2">
        <input autoComplete="off" aria-label={`${labelPrefix} name`} placeholder="Full name" value={person.name} onChange={event => patch({ name: event.target.value })} />
      </Field>

      <Field label="Phone" required={requireComplete} group error={errors.phoneCountryCode || errors.phoneNumber}>
        <div className="onboarding-phone-grid">
          <SelectField
            aria-label={`${labelPrefix} phone country code`}
            required={requireComplete} aria-required={requireComplete || undefined} aria-invalid={Boolean(errors.phoneCountryCode)}
            value={person.phone.countryCode}
            onChange={event => patch({ phone: { ...person.phone, countryCode: event.target.value } })}
          >
            {COUNTRY_CODES.map(code => <option key={code}>{code}</option>)}
          </SelectField>
          <input autoComplete="off"
            aria-label={`${labelPrefix} phone number`} placeholder="Phone number"
            required={requireComplete} aria-required={requireComplete || undefined} aria-invalid={Boolean(errors.phoneNumber)}
            inputMode="tel"
            value={person.phone.number}
            onChange={event => patch({ phone: { ...person.phone, number: event.target.value } })}
          />
        </div>
      </Field>

      <Field label="Email" error={errors.email}>
        <input autoComplete="off" aria-label={`${labelPrefix} email`} placeholder="Email address" type="email" value={person.email} onChange={event => patch({ email: event.target.value })} />
      </Field>

      <Field label="Birthday" required={requireComplete} error={errors.birthday}>
        <DateField aria-label={`${labelPrefix} birthday`}  value={person.birthday} onChange={event => patch({ birthday: event.target.value })} />
      </Field>

      <Field label="Gender" required={requireComplete} error={errors.gender}>
        <SelectField aria-label={`${labelPrefix} gender`} value={person.gender} onChange={event => patch({ gender: event.target.value })}>
          <option value="">Select</option>
          {GENDERS.map(gender => <option key={gender}>{gender}</option>)}
        </SelectField>
      </Field>

      <Field label="Emergency contact" required={requireComplete} group error={errors.emergencyName || errors.emergencyRelationship || errors.emergencyCountryCode || errors.emergencyNumber} className="onboarding-span-2">
        <div className="onboarding-emergency-grid">
          <input autoComplete="off"
            aria-label={`${labelPrefix} emergency contact name`}
            required={requireComplete} aria-required={requireComplete || undefined} aria-invalid={Boolean(errors.emergencyName)}
            placeholder="Full name"
            value={person.emergencyContact.name}
            onChange={event => patch({ emergencyContact: { ...person.emergencyContact, name: event.target.value } })}
          />
          <div className="onboarding-phone-grid">
          <SelectField
            aria-label={`${labelPrefix} emergency contact country code`}
            required={requireComplete} aria-required={requireComplete || undefined} aria-invalid={Boolean(errors.emergencyCountryCode)}
            value={person.emergencyContact.countryCode}
            onChange={event => patch({ emergencyContact: { ...person.emergencyContact, countryCode: event.target.value } })}
          >
            {COUNTRY_CODES.map(code => <option key={code}>{code}</option>)}
          </SelectField>
          <input autoComplete="off"
            aria-label={`${labelPrefix} emergency contact phone number`}
            required={requireComplete} aria-required={requireComplete || undefined} aria-invalid={Boolean(errors.emergencyNumber)}
            inputMode="tel"
            placeholder="Phone number"
            value={person.emergencyContact.number}
            onChange={event => patch({ emergencyContact: { ...person.emergencyContact, number: event.target.value } })}
          />
          </div>
          <SelectField
            aria-label={`${labelPrefix} emergency contact relationship`}
            required={requireComplete} aria-required={requireComplete || undefined} aria-invalid={Boolean(errors.emergencyRelationship)}
            value={person.emergencyContact.relationship}
            onChange={event => patch({ emergencyContact: { ...person.emergencyContact, relationship: event.target.value } })}
          >
            {!requireComplete && <option value="">Select</option>}
            {RELATIONSHIPS.map(relationship => <option key={relationship}>{relationship}</option>)}
          </SelectField>
        </div>
      </Field>

      {showLegacyNotes && <Field label="Health / Limitation Notes" error={errors.healthNotes} className="onboarding-span-2">
        <textarea autoComplete="off"
          aria-label={`${labelPrefix} health or limitation notes`}
          value={person.healthNotes}
          onChange={event => patch({ healthNotes: event.target.value })}
          placeholder="Optional"
        />
      </Field>}
    </div>
  )
}
