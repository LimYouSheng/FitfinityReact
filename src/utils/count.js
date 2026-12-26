// Counts can be entered as text. Keep the reviewed value, including ranges.
export function countUnit(count, unit) {
  return Number(count) === 1 ? unit : unit + 's'
}

export function quantity(count, unit) {
  return `${count} ${countUnit(count, unit)}`
}
