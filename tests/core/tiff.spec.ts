import { describe, expect, it } from 'vitest'
import { parseTiff, tiffDimensions, tiffJpegCandidates, tiffOrientation } from '../../src/core/tiff.js'
import { makeJpeg, makeTiffWithPreview } from '../helpers/fixtures.ts'

describe('parseTiff', () => {
  it('reads IFD entries from a little-endian TIFF header', () => {
    const jpeg = makeJpeg(32, 24)
    const tiff = makeTiffWithPreview(jpeg)
    const document = parseTiff(tiff)
    expect(document).toBeDefined()
    expect(document?.littleEndian).toBe(true)
    expect(document?.ifds).toHaveLength(1)
    const offsetEntry = document?.ifds[0].entries.get(0x0201)
    const lengthEntry = document?.ifds[0].entries.get(0x0202)
    expect(offsetEntry?.values[0]).toBe(tiff.length - jpeg.length)
    expect(lengthEntry?.values[0]).toBe(jpeg.length)
  })

  it('returns undefined for non-TIFF bytes', () => {
    expect(parseTiff(new TextEncoder().encode('not a tiff'))).toBeUndefined()
    expect(parseTiff(Uint8Array.from([0x49, 0x49, 0x2a]))).toBeUndefined()
  })

  it('rejects a bogus IFD offset instead of throwing', () => {
    const bytes = Uint8Array.from([0x49, 0x49, 0x2a, 0x00, 0xff, 0xff, 0xff, 0xff])
    expect(parseTiff(bytes)?.ifds).toEqual([])
  })
})

describe('tiffJpegCandidates', () => {
  it('finds the JPEGInterchange preview', () => {
    const jpeg = makeJpeg(32, 24)
    const tiff = makeTiffWithPreview(jpeg)
    const candidates = tiffJpegCandidates(tiff)
    expect(candidates).toHaveLength(1)
    expect(candidates[0].source).toBe('jpeg-interchange')
    expect(tiff.subarray(candidates[0].offset, candidates[0].offset + 2)).toEqual(Uint8Array.from([0xff, 0xd8]))
  })

  it('drops a declared preview whose bytes are not a JPEG', () => {
    const jpeg = makeJpeg(32, 24)
    const tiff = makeTiffWithPreview(jpeg)
    tiff.fill(0, tiff.length - jpeg.length)
    expect(tiffJpegCandidates(tiff)).toEqual([])
  })

  it('returns nothing for a TIFF without preview tags', () => {
    expect(tiffJpegCandidates(Uint8Array.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00]))).toEqual([])
  })
})

describe('tiffOrientation and tiffDimensions', () => {
  it('defaults to orientation 1 and no dimensions when tags are absent', () => {
    const document = parseTiff(makeTiffWithPreview(makeJpeg(16, 16)))
    expect(document).toBeDefined()
    expect(tiffOrientation(document!)).toBe(1)
    expect(tiffDimensions(document!)).toBeUndefined()
  })

  it('reads a big-endian orientation tag', () => {
    const bytes = new Uint8Array(26)
    const view = new DataView(bytes.buffer)
    bytes[0] = 0x4d
    bytes[1] = 0x4d
    view.setUint16(2, 42, false)
    view.setUint32(4, 8, false)
    view.setUint16(8, 1, false)
    view.setUint16(10, 0x0112, false)
    view.setUint16(12, 3, false)
    view.setUint32(14, 1, false)
    view.setUint16(18, 4, false)
    view.setUint32(22, 0, false)
    const document = parseTiff(bytes)
    expect(document?.littleEndian).toBe(false)
    expect(tiffOrientation(document!)).toBe(4)
  })

  it('ignores an out-of-range orientation', () => {
    const bytes = new Uint8Array(26)
    const view = new DataView(bytes.buffer)
    bytes[0] = 0x49
    bytes[1] = 0x49
    view.setUint16(2, 42, true)
    view.setUint32(4, 8, true)
    view.setUint16(8, 1, true)
    view.setUint16(10, 0x0112, true)
    view.setUint16(12, 3, true)
    view.setUint32(14, 1, true)
    view.setUint16(18, 9, true)
    view.setUint32(22, 0, true)
    expect(tiffOrientation(parseTiff(bytes)!)).toBe(1)
  })
})
