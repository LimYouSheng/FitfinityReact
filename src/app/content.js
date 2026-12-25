import { validText } from '../utils/validation.js'

export function contentErrors(draft) {
  const errors = {}
  if (!validText(draft.title, 180, { required: true })) errors.title = 'Enter a title of up to 180 characters.'
  if (typeof draft.key !== 'string' || !/^[a-z0-9]+(?:[-/][a-z0-9]+)*$/.test(draft.key) || draft.key.length > 120) errors.key = 'Use up to 120 lowercase letters or digits separated by single hyphens or slashes.'
  if (!validText(draft.body, 20000, { required: true, multiline: true })) errors.body = 'Enter content of up to 20,000 characters.'
  if (!['draft', 'ready', 'archived'].includes(draft.status)) errors.status = 'Choose a content status.'
  return errors
}
