/** Keep original ASCII filenames inside a store-only ZIP; no third-party document parsing. */
export function formFiles(encoded) {
  return encoded.map(file => {
    const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(file.content) : decodeBase64(file.content)
    return new File([bytes], file.filename, { type: 'application/pdf' })
  })
}

function decodeBase64(content) {
  const text = atob(content)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  return crc
})

export async function formArchive(files) {
  const local = [], central = []
  let offset = 0, centralSize = 0
  for (const file of files) {
    const name = new TextEncoder().encode(file.name)
    if (offset + file.size + name.length + 30 >= 0xffffffff) throw new Error('The ZIP is too large. Select fewer videos.')
    let crc = 0xffffffff
    // Avoid holding a second copy of an entire recording in memory on phones.
    for (let start = 0; start < file.size; start += 512 * 1024) {
      const chunk = new Uint8Array(await file.slice(start, start + 512 * 1024).arrayBuffer())
      for (const byte of chunk) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8)
    }
    crc = (crc ^ 0xffffffff) >>> 0
    const header = new Uint8Array(30 + name.length)
    const view = new DataView(header.buffer)
    view.setUint32(0, 0x04034b50, true)
    view.setUint16(4, 20, true)
    view.setUint16(6, 0x800, true)
    view.setUint16(12, 0x21, true)
    view.setUint32(14, crc, true)
    view.setUint32(18, file.size, true)
    view.setUint32(22, file.size, true)
    view.setUint16(26, name.length, true)
    header.set(name, 30)
    local.push(header, file)
    const entry = new Uint8Array(46 + name.length)
    const index = new DataView(entry.buffer)
    index.setUint32(0, 0x02014b50, true)
    index.setUint16(4, 20, true)
    index.setUint16(6, 20, true)
    index.setUint16(8, 0x800, true)
    index.setUint16(14, 0x21, true)
    index.setUint32(16, crc, true)
    index.setUint32(20, file.size, true)
    index.setUint32(24, file.size, true)
    index.setUint16(28, name.length, true)
    index.setUint32(42, offset, true)
    entry.set(name, 46)
    central.push(entry)
    centralSize += entry.length
    offset += header.length + file.size
  }
  const end = new Uint8Array(22), view = new DataView(end.buffer)
  view.setUint32(0, 0x06054b50, true)
  view.setUint16(8, files.length, true)
  view.setUint16(10, files.length, true)
  view.setUint32(12, centralSize, true)
  view.setUint32(16, offset, true)
  return new File([...local, ...central, end], 'OneFitfinity-health-forms.zip', { type: 'application/zip' })
}

// Multiple of three keeps Base64 padding confined to the final slice of each file.
const sliceSize = 48 * 1024

function base64(bytes) {
  if (bytes.toBase64) return bytes.toBase64()
  let text = ''
  for (let offset = 0; offset < bytes.length; offset += 8192) text += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  return btoa(text)
}

// Validate the decoded byte count and header without copying the entire selected file.
export function validPdfContent(content) {
  if (typeof content !== 'string' || content.length < 8 || content.length > 2796204 || content.length % 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) return false
  const padding = content.endsWith('==') ? 2 : content.endsWith('=') ? 1 : 0
  return content.length / 4 * 3 - padding <= 2 * 1024 * 1024 && atob(content.slice(0, 8)).startsWith('%PDF-')
}

export async function encodeFormFiles(files) {
  if (!files.length || files.length > 11 || files.some(file => file.size > 2 * 1024 * 1024 || !file.size)) throw new Error('Choose up to 11 PDF forms, no larger than 2 MB each.')
  // The API limits the combined encoded length, including padding for each PDF.
  if (files.reduce((total, file) => total + 4 * Math.ceil(file.size / 3), 0) > 4 * 1024 * 1024) throw new Error('Choose fewer files at a time. This selection is too large.')
  const encoded = []
  for (const file of files) {
    const chunks = []
    for (let start = 0; start < file.size; start += sliceSize) {
      const end = Math.min(file.size, start + sliceSize)
      const buffer = await file.slice(start, end).arrayBuffer()
      if (buffer.byteLength !== end - start) throw new Error('Could not read a complete PDF. Select the file again.')
      chunks.push(base64(new Uint8Array(buffer)))
    }
    encoded.push({ filename: file.name, content: chunks.join('') })
  }
  return encoded
}
