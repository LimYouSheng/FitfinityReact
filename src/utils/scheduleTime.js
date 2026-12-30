// Native time fields and the API use 00:00. Only an interval end sorts after 23:59.
export const endBoundary = to => to === '00:00' ? '24:00' : to

export const isClockTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)

export function validInterval(from, to) {
  return isClockTime(from) && isClockTime(to) && from !== to && from < endBoundary(to)
}

export function clockMinutes(value) {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
}

export function intervalsOverlap(from, to, otherFrom, otherTo) {
  return from < endBoundary(otherTo) && otherFrom < endBoundary(to)
}
