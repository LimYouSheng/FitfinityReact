// A locate read uses the normal list scope and ordering. Inaccessible or
// missing records produce the ordinary first page, never a direct record.
export function validListPage(query, value) {
  if (!query.locate) return value.page === Math.min(query.page ?? 1, value.pageCount)
  return Number.isSafeInteger(value.page) && value.page >= 1 && value.page <= value.pageCount
}
