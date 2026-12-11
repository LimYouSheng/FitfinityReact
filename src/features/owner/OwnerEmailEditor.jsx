import { useState } from 'react'
import { useEditGuard } from '../../components/EditGuardProvider.jsx'
import ProfileEmailEditor from '../account/ProfileEmailEditor.jsx'

export default function OwnerEmailEditor({ auth, version, currentEmail, onCompleted, cachedChange, canCorrect }) {
  const [editing, setEditing] = useState(false)
  const { setActiveEdit } = useEditGuard()
  return <ProfileEmailEditor owner self auth={auth} trainer={{ email: currentEmail, version }} editing={editing} cachedChange={cachedChange} canCorrect={canCorrect}
    onEdit={() => { setActiveEdit('Owner login email'); setEditing(true) }}
    onClose={() => { setActiveEdit(value => value === 'Owner login email' ? null : value); setEditing(false) }}
    onRequest={(patch, expectedVersion) => auth.requestOwnerEmailChange({ ...patch, expectedVersion })} onCompleted={onCompleted} />
}
