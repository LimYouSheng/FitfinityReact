/** Wrap text without splitting Unicode surrogate pairs. */
export function wrapText(value, limit) {
  const width = text => Array.from(text).reduce((sum, letter) => sum + (/[^\u0000-\u024f]/u.test(letter) ? 2 : /[MW@]/.test(letter) ? 1.5 : 1), 0)
  const lines = []
  let line = ''
  for (const word of String(value).split(/\s+/)) {
    if (line && width(`${line} ${word}`) > limit) { lines.push(line); line = '' }
    if (line) line += ' '
    for (const letter of Array.from(word)) {
      if (line && width(line + letter) > limit) { lines.push(line); line = '' }
      line += letter
    }
  }
  if (line) lines.push(line)
  return lines.length ? lines : ['']
}

/** Preserve acronyms and brand spelling while formatting exercise titles for clients. */
export function exerciseTitle(name) {
  return name.replace(/[A-Za-z0-9]+/g, (word, index) => {
    if (/\d/.test(word)) return word
    if (/^(db|kb|dl|rdl|lpd|trx)$/i.test(word)) return word.toUpperCase()
    if (/^vipr$/i.test(word)) return 'ViPR'
    if (index && /^(and|or|to|with|a|an|of|on|the|for|in)$/i.test(word)) return word.toLowerCase()
    return word.charAt(0).toUpperCase() + word.slice(1)
  })
}
