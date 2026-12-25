import { useState } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import ProfileEmailEditor from './ProfileEmailEditor.jsx'

export default function PersonalEmailEditor({ role, auth, version, currentEmail, onCompleted, onStaleProfile = onCompleted, cachedChange, canCorrect }) {
  const [editing, setEditing] = useState(false)
  const { setActiveEdit } = useEditGuard()
  const label = `${role} login email`
  const request = role === 'Admin' ? auth.requestAdminEmailChange : auth.requestOwnerEmailChange
  return <ProfileEmailEditor accountRole={role} self auth={auth} trainer={{ email: currentEmail, version }} editing={editing} cachedChange={cachedChange} canCorrect={canCorrect}
    onEdit={() => { setActiveEdit(label); setEditing(true) }}
    onClose={() => { setActiveEdit(value => value === label ? null : value); setEditing(false) }}
    onRequest={(patch, expectedVersion, retryOnly) => request({ ...patch, expectedVersion, ...(retryOnly && { retryOnly }) })} onStaleProfile={onStaleProfile} onCompleted={onCompleted} />
}
