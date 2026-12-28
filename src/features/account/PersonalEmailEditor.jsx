import { useCallback, useState } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import ProfileEmailEditor from './ProfileEmailEditor.jsx'

export default function PersonalEmailEditor({ onEditingChange, role, auth, version, currentEmail, onCompleted, onStaleProfile = onCompleted, cachedChange, canCorrect, saveDisabled }) {
  const [editing, setEditing] = useState(false)
  const { setActiveEdit } = useEditGuard()
  const label = `${role} login email`
  const onDirtyChange = useCallback(dirty => {
    setActiveEdit(value => dirty ? label : value === label ? null : value)
  }, [label, setActiveEdit])
  const request = role === 'Admin' ? auth.requestAdminEmailChange : auth.requestOwnerEmailChange
  return <ProfileEmailEditor accountRole={role} self auth={auth} saveDisabled={saveDisabled} trainer={{ email: currentEmail, version }} editing={editing} cachedChange={cachedChange} canCorrect={canCorrect}
    onDirtyChange={onDirtyChange} onEdit={() => { setEditing(true); onEditingChange?.(true) }}
    onClose={() => { setActiveEdit(value => value === label ? null : value); setEditing(false); onEditingChange?.(false) }}
    onRequest={(patch, expectedVersion, retryOnly) => request({ ...patch, expectedVersion, ...(retryOnly && { retryOnly }) })} onStaleProfile={onStaleProfile} onCompleted={onCompleted} />
}
