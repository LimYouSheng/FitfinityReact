import { useState } from 'react'
import { quantity } from '../../utils/count.js'
import PaginationControls from '../../components/PaginationControls.jsx'
import DateField from '../../components/DateField.jsx'
import SelectField from '../../components/SelectField.jsx'
import { weeklyFrequencyLabel } from '../../app/packages.js'
import Field from '../../components/OnboardingField.jsx'

export default function ClientPackageFields({ loading = false, packages, packageChoices, packagePending = false, policy, draft, errors = {}, onChange: update }) {
  // A page turn loads inside the open menu. Replacing the whole field with
  // its initial loading state would unmount the menu and discard its focus.
  const [paging, setPaging] = useState(false)
  if (paging && !packagePending) setPaging(false)
  const turnPage = page => {
    setPaging(true)
    packageChoices.setPage(page)
  }
  return (
    <div className="onboarding-grid">
      <div className="onboarding-package-fields">
        <Field loading={loading || (packagePending && !paging)} label="PT Package" required error={errors.packageId}><SelectField aria-label="PT Package" value={draft.packageId} menuControls={packageChoices && (packageChoices.pending || packageChoices.pageCount > 1) && <div className="select-field-menu-controls stack-gap">
          <PaginationControls currentPage={packageChoices.currentPage ?? packageChoices.requestedPage} pageCount={packageChoices.pageCount ?? Math.max(1, packageChoices.requestedPage)} pending={packageChoices.pending} onPage={turnPage} />
        </div>} onChange={event => {
          const item = packages.find(item => item.id === event.target.value)
          if (item) update({ packageId: item.id })
        }}>{!draft.packageId && <option value="" disabled hidden>{packages.length ? '' : 'No active packages'}</option>}{packages.map(item => <option value={item.id} key={item.id} disabled={item.status !== 'active'}>{item.name} · {quantity(item.validityDays, 'day')}</option>)}</SelectField></Field>
        <Field loading={loading} label="Available from" required error={errors.startDate}>
          <DateField aria-label="Available from" min={draft.minimumStartDate} value={draft.startDate} onChange={event => update({ startDate: event.target.value })} />
        </Field>
        <Field loading={loading} label="Weekly frequency" required error={errors.sessionsPerWeek}>
          <SelectField aria-label="Weekly frequency" value={draft.sessionsPerWeek} onChange={event => {
            update({ sessionsPerWeek: Number(event.target.value) })
          }}>
            {policy.weeklyFrequencies.map(frequency => <option key={frequency} value={frequency}>{weeklyFrequencyLabel(frequency)}</option>)}
          </SelectField>
        </Field>
      </div>
    </div>
  )
}
