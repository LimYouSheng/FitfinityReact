import ApprovalSetting from '../../components/ApprovalSetting.jsx'
import { TRAINER_PERMISSIONS, isTrainerGrant } from '../../app/constants.js'

export default function TrainerPermissions({ value, canGrant, disabled, loading, onChange }) {
  return <>
    <div className="approval-grid">
      {TRAINER_PERMISSIONS.map(([field, label, keys = [field]]) => {
        const grant = isTrainerGrant(field)
        const direct = keys.filter(key => value[key] === false).length
        return <ApprovalSetting key={field} label={label} loading={loading}
          checked={grant ? value[field] === true : direct === keys.length}
          disabled={disabled || !canGrant}
          onChange={allowed => onChange(Object.fromEntries(keys.map(key => [key, grant ? allowed : !allowed])))} />
      })}
    </div>
  </>
}
