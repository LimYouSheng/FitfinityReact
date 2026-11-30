import { File as NodeFile } from 'node:buffer'
import { afterEach, expect, it, vi } from 'vitest'
import { encodeFormFiles, formArchive, formFiles } from './formPdfFiles.js'

afterEach(() => vi.unstubAllGlobals())

it('creates a ZIP with intact names, independent known CRC and original bytes', async () => {
  vi.stubGlobal('File', NodeFile)
  const zip = await formArchive([new NodeFile(['hello'], 'form.pdf')])
  const bytes = new Uint8Array(await zip.arrayBuffer()), view = new DataView(bytes.buffer)
  expect(view.getUint32(0, true)).toBe(0x04034b50)
  expect(view.getUint32(14, true)).toBe(0x3610a686)
  expect(new TextDecoder().decode(bytes.slice(30, 38))).toBe('form.pdf')
  expect(new TextDecoder().decode(bytes.slice(38, 43))).toBe('hello')
  expect(view.getUint32(43, true)).toBe(0x02014b50)
  expect(view.getUint32(bytes.length - 6, true)).toBe(43)
})

it('round-trips selected bytes and rejects oversized batches before reading', async () => {
  vi.stubGlobal('File', NodeFile)
  const files = [new NodeFile(['%PDF-test'], 'original.pdf')]
  const encoded = await encodeFormFiles(files)
  expect(await formFiles(encoded)[0].text()).toBe('%PDF-test')
  const read = vi.fn()
  await expect(encodeFormFiles([{ size: 2 * 1024 * 1024 + 1, arrayBuffer: read }])).rejects.toThrow('2 MB')
  expect(read).not.toHaveBeenCalled()
})
