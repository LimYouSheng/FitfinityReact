// A page summary omits description and media. Verify every version before the
// first write, then use the existing single-intent save and approval path in order.
export async function changeExerciseSelection(rows, readPage, save, current) {
  const next = rows[0].status === 'active' ? 'inactive' : 'active'
  const records = []
  for (const row of rows) {
    if (!current()) return
    const record = readPage ? (await readPage({ resource: 'exercises', subject: row.id })).items[0] : row
    if (!record || record.id !== row.id || record.version !== row.version || record.status !== row.status ||
      record.status === next || record.name !== row.name || record.category !== row.category || (readPage && typeof record.description !== 'string')) {
      throw new Error('The exercise selection changed. Review the library before continuing.')
    }
    records.push(record)
  }
  let saved = 0, submitted = 0
  for (const { id, version, name, category, description } of records) {
    if (!current()) return
    try {
      await save({ id, expectedVersion: version, draft: { name, category, description, status: next }, mediaFile: null, removeMedia: false })
      saved++
    } catch (error) {
      if (error.code === 'APPROVAL_PENDING') { submitted++; continue }
      throw new Error(`${saved} saved, ${submitted} submitted for approval. Stopped at ${name}. ${error.message}`, { cause: error })
    }
  }
  return { saved, submitted }
}
