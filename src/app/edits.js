// Compare the values captured when editing began, including ordered rows.
// Files are changes by identity, even if their names and sizes match.
export function hasChanges(initial, draft) {
  if (Object.is(initial, draft)) return false
  if (!initial || !draft || typeof initial !== 'object' || typeof draft !== 'object') return true
  if (initial instanceof Blob || draft instanceof Blob || Array.isArray(initial) !== Array.isArray(draft)) return true
  const keys = Object.keys(initial)
  return keys.length !== Object.keys(draft).length ||
    keys.some(key => !Object.hasOwn(draft, key) || hasChanges(initial[key], draft[key]))
}
