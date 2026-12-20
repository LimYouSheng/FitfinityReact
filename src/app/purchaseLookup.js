export function clientPackages(client) {
  return [client.package, ...(client.additionalPackages ?? []), ...(client.packageHistory ?? [])].filter(Boolean)
}

export function packageForRecord(client, record) {
  if (!client) return null
  const packages = clientPackages(client)
  if (Object.hasOwn(record, 'packageId')) return packages.find(item => item.id === record.packageId) ?? null
  const candidates = packages.filter(item => record.date >= item.startDate && record.date <= item.endDate)
  return candidates.length === 1 ? candidates[0] : null
}
