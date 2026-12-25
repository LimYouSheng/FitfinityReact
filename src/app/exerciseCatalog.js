import { validText } from '../utils/validation.js'
import { CUSTOM_EXERCISE } from './exerciseLibrary.js'

export const EXERCISE_EDIT_LABEL = 'Exercise library entry'

export const exerciseCatalog = db => db.exerciseLibrary ?? []
const normalizedName = name => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

export function exerciseDraftErrors(draft, catalog, id, categories = [...new Set(catalog.map(item => item.category))]) {
  const errors = {}
  if (typeof draft.name !== 'string' || !draft.name.trim()) errors.name = 'Enter the exercise name.'
  else if (!validText(draft.name, 180, { required: true })) errors.name = 'Enter an exercise name of up to 180 characters.'
  else if (['custom exercise', CUSTOM_EXERCISE].includes(normalizedName(draft.name)) || catalog.some(item => item.id !== id && normalizedName(item.name) === normalizedName(draft.name))) errors.name = 'This exercise name is already in use.'
  if (!draft.category || (categories && !categories.includes(draft.category))) errors.category = 'Choose a category.'
  if (!validText(draft.description ?? '', 2000, { multiline: true })) errors.description = 'Use 2,000 characters or fewer.'
  if (!['active', 'inactive'].includes(draft.status)) errors.status = 'Choose an active or inactive status.'
  return errors
}

export function filterExerciseCatalog(catalog, { query = '', category = '', status = 'active' } = {}) {
  const search = query.trim().toLowerCase()
  return catalog.filter(item => (!status || item.status === status) && (!category || item.category === category) && (!search || `${item.name} ${item.description}`.toLowerCase().includes(search)))
    .sort((a, b) => (a.status === 'inactive') - (b.status === 'inactive') || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
}

export function groupedActiveExercises(catalog = []) {
  return [...new Set(catalog.map(item => item.category))].map(category => [category, catalog.filter(item => item.status === 'active' && item.category === category).map(item => item.name)])
    .filter(([, names]) => names.length)
}

export const EXERCISE_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']
export function exerciseMediaError(file) {
  if (!file || !EXERCISE_MEDIA_TYPES.includes(file.type)) return 'Choose a JPG, PNG, WebP, MP4, WebM or MOV file.'
  if (file.name && !validText(file.name, 255, { required: true })) return 'Choose a file with a name of up to 255 characters.'
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > 50 * 1024 * 1024) return 'Choose a non-empty file up to 50 MB.'
  return ''
}
