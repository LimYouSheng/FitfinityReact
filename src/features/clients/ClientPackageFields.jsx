import PaginationControls from '../../components/PaginationControls.jsx'
import FailureFeedback from '../../components/FailureFeedback.jsx'
import DateField from '../../components/DateField.jsx'
import SelectField from '../../components/SelectField.jsx'
import { weeklyFrequencyLabel, freeGymEligible } from '../../app/packages.js'
import { GENDER_PREFERENCES } from '../../app/contact.js'
import Field from '../../components/OnboardingField.jsx'

export default function ClientPackageFields({ loading = false, packages, packageChoices, packagePending = false, policy, draft, errors = {}, onChange: update }) {
  return (
    <div className="onboarding-grid">
      <div className="onboarding-package-fields">
        <Field loading={loading || packagePending} label="PT Package" required error={errors.packageId}><SelectField aria-label="PT Package" value={draft.packageId} menuControls={packageChoices && <div className="select-field-menu-controls stack-gap">
          <input aria-label="Search packages" type="search" value={packageChoices.search} onChange={event => packageChoices.setSearch(event.target.value)} />
          {packageChoices.error && <FailureFeedback error={packageChoices.error.message} />}
          <PaginationControls currentPage={packageChoices.currentPage ?? packageChoices.requestedPage} pageCount={packageChoices.pageCount ?? Math.max(1, packageChoices.requestedPage)} pending={packageChoices.pending} onPage={packageChoices.setPage} />
        </div>} onChange={event => {
          const item = packages.find(item => item.id === event.target.value)
          if (item) update({ packageId: item.id })
        }}><option value="" disabled>Choose package</option>{packages.map(item => <option value={item.id} key={item.id} disabled={item.status !== 'active'}>{item.name} · {item.validityDays} days</option>)}</SelectField></Field>
        <Field loading={loading} label="Start date" required error={errors.startDate}>
          <DateField aria-label="Start date"  min={draft.minimumStartDate} value={draft.startDate} onChange={event => update({ startDate: event.target.value })} />
        </Field>
        <Field loading={loading} label="Weekly frequency" required error={errors.sessionsPerWeek}>
          <SelectField aria-label="Weekly frequency" value={draft.sessionsPerWeek} onChange={event => {
            update({ sessionsPerWeek: Number(event.target.value) })
          }}>
            {policy.weeklyFrequencies.map(frequency => <option key={frequency} value={frequency}>{weeklyFrequencyLabel(frequency)}</option>)}
          </SelectField>
        </Field>
        <Field loading={loading} label="Gym membership">
          <input autoComplete="off" aria-label="Gym membership" readOnly value={freeGymEligible(draft.sessionsPerWeek, policy.freeGymMinimumFrequency) ? 'Included' : 'Not included'} />
        </Field>
      </div>
      <Field loading={loading} label="Trainer preference">
        <SelectField aria-label="Trainer preference" value={draft.genderPreference} onChange={event => update({ genderPreference: event.target.value })}>
          {GENDER_PREFERENCES.map(preference => <option key={preference}>{preference}</option>)}
        </SelectField>
      </Field>
    </div>
  )
}
