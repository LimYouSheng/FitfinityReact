// Invoke share/open synchronously to retain browser user activation.
export function reportFilename(name, suffix) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
  return `${slug || 'client'}-${suffix}.pdf`
}

function downloadReport(file) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  try {
    link.href = url
    link.download = file.name
    document.body.append(link)
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}

export function openReport(file) {
  const url = URL.createObjectURL(file)
  let opened
  try {
    opened = window.open(url, '_blank')
    if (!opened) throw new Error('The PDF window was blocked. Allow pop-ups and try again.')
    opened.opener = null
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}

export function reportShareError(error, kind = 'progress') {
  if (kind === 'session' || kind === 'progress') {
    const messages = {
      NotAllowedError: 'Your browser blocked file sharing.',
      DataError: 'The browser could not transfer the PDF.',
      InvalidStateError: 'Close the other share menu and try again.',
      TypeError: 'This browser cannot share this PDF.',
    }
    const message = messages[error.name] ?? error.message ?? 'The PDF could not be shared.'
    return kind === 'progress' ? message + ' Open the PDF to save a copy.' : message
  }
  if (kind === 'files') {
    const failures = {
      NotAllowedError: 'Your browser blocked sharing the selected files.',
      DataError: 'The browser could not transfer the selected files.',
      InvalidStateError: 'Close the other share menu and try again.',
      TypeError: 'This device cannot share the selected files together.',
    }
    return failures[error.name] ?? error.message ?? 'The selected files could not be shared.'
  }
  const messages = {
    NotAllowedError: 'Your browser blocked file sharing. Try Open PDF or Download PDF.',
    DataError: 'The browser could not transfer the PDF. Try Open PDF or Download PDF.',
    InvalidStateError: 'Close the other share menu, then try Share PDF again.',
    TypeError: 'This browser cannot share this PDF. Use Open PDF or Download PDF.',
  }
  return messages[error.name] ?? error.message ?? 'The PDF could not be shared. Use Download PDF.'
}

function canShareReport(file) {
  try { return Boolean(file && navigator.share && navigator.canShare?.({ files: [file] })) }
  catch { return false }
}

export const browserReportService = {
  async progressFile({ client, timeZone, at }) {
    const { progressReportPdf } = await import('../features/clients/progressReportPdf.jsx')
    const blob = await progressReportPdf(client, { timeZone, ...(at ? { at } : {}) })
    return new File([blob], reportFilename(client.name, 'progress-report'), { type: 'application/pdf' })
  },
  async sessionFile(input) {
    const { sessionSummaryPdf } = await import('../features/sessions/sessionExport.jsx')
    const blob = await sessionSummaryPdf(input)
    return new File([blob], reportFilename(input.client.name, `session-${input.session.sessionNumber}-summary`), { type: 'application/pdf' })
  },
  canShare: canShareReport,
  shareFiles(files) {
    if (!navigator.share || !navigator.canShare?.({ files })) throw new Error('This device cannot share the selected files together.')
    return navigator.share({ files })
  },
  share(file) {
    if (!canShareReport(file)) throw new Error('PDF sharing is unavailable in this browser.')
    return navigator.share({ files: [file] })
  },
  download: downloadReport,
  open: openReport,
}
