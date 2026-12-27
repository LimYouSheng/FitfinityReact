import { useState } from 'react'

// Keep taps on the loading profile attached to its first authorised render.
// After that first read, retire the old subtree on a change of reader, subject
// or access boundary, including a withdrawal followed by another read.
export default function useProfileReaderKey(snapshot, subject, boundary) {
  const reader = JSON.stringify([snapshot.sessionGeneration, snapshot.user.id, snapshot.user.role, subject])
  const access = boundary == null ? null : JSON.stringify(boundary)
  const [last, setLast] = useState({ reader, access, revision: 0 })
  if (reader !== last.reader || access !== last.access) {
    const firstRead = reader === last.reader && last.access === null
    setLast({ reader, access, revision: firstRead ? last.revision : last.revision + 1 })
  }
  return last.revision
}
