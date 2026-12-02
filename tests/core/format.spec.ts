import { describe, expect, it } from 'vitest'
import { looksLikeRawPath, rawExtension, sniffRawContainer } from '../../src/core/format.js'

describe('sniffRawContainer', () => {
  it('recognizes both TIFF byte orders', () => {
    expect(sniffRawContainer(Uint8Array.from([0x49, 0x49, 0x2a, 0x00]))).toEqual({ container: 'tiff', littleEndian: true })
    expect(sniffRawContainer(Uint8Array.from([0x4d, 0x4d, 0x00, 0x2a]))).toEqual({ container: 'tiff', littleEndian: false })
  })

  it('recognizes a CR3 ISO-BMFF brand', () => {
    const bytes = Uint8Array.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x63, 0x72, 0x78, 0x20])
    expect(sniffRawContainer(bytes)).toEqual({ container: 'cr3' })
  })

  it('recognizes RAF and X3F signatures', () => {
    expect(sniffRawContainer(new TextEncoder().encode('FUJIFILMCCD-RAW'))).toEqual({ container: 'raf' })
    expect(sniffRawContainer(new TextEncoder().encode('FOVb'))).toEqual({ container: 'x3f' })
  })

  it('returns unknown for other bytes', () => {
    expect(sniffRawContainer(new TextEncoder().encode('not a raw file'))).toEqual({ container: 'unknown' })
  })
})

describe('filename classification', () => {
  it('reports the lower-cased extension', () => {
    expect(rawExtension('C:\\photos\\IMG_0001.CR2')).toBe('.cr2')
    expect(rawExtension('no-extension')).toBe('')
  })

  it('recognizes RAW extensions case-insensitively', () => {
    expect(looksLikeRawPath('a.NEF')).toBe(true)
    expect(looksLikeRawPath('a.dng')).toBe(true)
    expect(looksLikeRawPath('a.png')).toBe(false)
  })
})
