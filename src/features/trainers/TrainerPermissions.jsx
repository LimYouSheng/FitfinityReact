import ApprovalSetting from '../../components/ApprovalSetting.jsx'
import { APPROVAL_FIELDS, isTrainerGrant } from '../../app/constants.js'

export default function TrainerPermissions({ value, canGrant, disabled, loading, onChange }) {
  return <>
    <div className="approval-grid">
      {APPROVAL_FIELDS.map(([field, label]) => {
        const grant = isTrainerGrant(field)
        return <ApprovalSetting key={field} label={label} loading={loading}
          checked={grant ? value[field] === true : value[field] === false}
          disabled={disabled || !canGrant}
          onChange={allowed => onChange(field, grant ? allowed : !allowed)} />
      })}
    </div>
  </>
}
