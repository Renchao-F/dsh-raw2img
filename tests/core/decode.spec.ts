import { describe, expect, it } from 'vitest'
import { decodeExternalOutput, decodeJpegToImage, decodeRawPreview } from '../../src/core/decode.js'
import { Raw2ImgError } from '../../src/core/errors.js'
import { makeJpeg, makePpm, makeTiffWithPreview } from '../helpers/fixtures.ts'

/**
 * Concatenate byte arrays.
 * @param parts - arrays to join.
 * @returns one joined array.
 */
function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const output = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    output.set(part, offset)
    offset += part.length
  }
  return output
}

/**
 * Build a structurally valid JPEG header with no scan data.
 * @returns SOI + SOF0 + EOI bytes.
 */
function headerOnlyJpeg(): Uint8Array {
  return Uint8Array.from([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x30, 0x00, 0x40, 0x03,
    0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xd9,
  ])
}

/**
 * Capture the error a callback throws.
 * @param callback - synchronous callback.
 * @returns the thrown value.
 */
function capture(callback: () => unknown): unknown {
  try {
    callback()
  } catch (error) {
    return error
  }
  return undefined
}

describe('decodeRawPreview', () => {
  it('decodes the embedded preview and limits the long edge', () => {
    const tiff = makeTiffWithPreview(makeJpeg(64, 48))
    const decoded = decodeRawPreview(tiff, { maxEdge: 32 })
    expect(decoded.source).toBe('embedded')
    expect(decoded.sourceWidth).toBe(64)
    expect(decoded.sourceHeight).toBe(48)
    expect(decoded.image.width).toBe(32)
    expect(decoded.image.height).toBe(24)
  })

  it('keeps the source size under a generous cap', () => {
    const tiff = makeTiffWithPreview(makeJpeg(64, 48))
    const decoded = decodeRawPreview(tiff, { maxEdge: 2048 })
    expect(decoded.image.width).toBe(64)
  })

  it('reports a TIFF RAW without a preview', () => {
    const tiff = makeTiffWithPreview(new Uint8Array(4096))
    const error = capture(() => decodeRawPreview(tiff, { maxEdge: 2048 }))
    expect(error).toBeInstanceOf(Raw2ImgError)
    expect((error as Raw2ImgError).code).toBe('RAW_NO_PREVIEW')
  })

  it('reports CR3 and RAF files without a JPEG preview', () => {
    const cr3 = concat(Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x63, 0x72, 0x78, 0x20]), new Uint8Array(4096))
    const cr3Error = capture(() => decodeRawPreview(cr3, { maxEdge: 2048 }))
    expect((cr3Error as Raw2ImgError).code).toBe('RAW_NO_PREVIEW')
    expect((cr3Error as Raw2ImgError).message).toContain('HEVC')
    const raf = concat(new TextEncoder().encode('FUJIFILMCCD-RAW'), new Uint8Array(4096))
    const rafError = capture(() => decodeRawPreview(raf, { maxEdge: 2048 }))
    expect(rafError).toBeInstanceOf(Raw2ImgError)
    expect((rafError as Raw2ImgError).code).toBe('RAW_NO_PREVIEW')
  })

  it('skips a lossless sensor frame and uses the real preview', () => {
    const lossless = concat(Uint8Array.from([
      0xff, 0xd8,
      0xff, 0xc3, 0x00, 0x11, 0x08, 0x0f, 0xa0, 0x17, 0x70, 0x03,
      0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
      0xff, 0xd9,
    ]), new Uint8Array(2048))
    const tiff = makeTiffWithPreview(lossless)
    const file = concat(tiff, makeJpeg(64, 48))
    const decoded = decodeRawPreview(file, { maxEdge: 2048 })
    expect(decoded.source).toBe('embedded')
    expect(decoded.sourceWidth).toBe(64)
  })

  it('reports bytes that are not a RAW container', () => {
    const error = capture(() => decodeRawPreview(new Uint8Array(4096), { maxEdge: 2048 }))
    expect(error).toBeInstanceOf(Raw2ImgError)
    expect((error as Raw2ImgError).code).toBe('RAW_UNSUPPORTED_FORMAT')
  })

  it('reports a preview that declares a frame but cannot be decoded', () => {
    const padded = concat(headerOnlyJpeg(), new Uint8Array(2048))
    const tiff = makeTiffWithPreview(padded)
    const error = capture(() => decodeRawPreview(tiff, { maxEdge: 2048 }))
    expect(error).toBeInstanceOf(Raw2ImgError)
    expect((error as Raw2ImgError).code).toBe('RAW_PREVIEW_INVALID')
  })
})

describe('decodeJpegToImage', () => {
  it('decodes a JPEG and reports its source dimensions', () => {
    const decoded = decodeJpegToImage(makeJpeg(64, 48), { maxEdge: 2048 })
    expect(decoded.image.width).toBe(64)
    expect(decoded.image.height).toBe(48)
    expect(decoded.sourceWidth).toBe(64)
  })
})

describe('decodeExternalOutput', () => {
  it('decodes PPM output', () => {
    const decoded = decodeExternalOutput(makePpm(), { maxEdge: 2048 })
    expect(decoded.sourceWidth).toBe(2)
    expect(decoded.image.width).toBe(2)
  })

  it('decodes JPEG output', () => {
    const decoded = decodeExternalOutput(makeJpeg(32, 24), { maxEdge: 16 })
    expect(decoded.image.width).toBe(16)
  })

  it('rejects unknown output', () => {
    const error = capture(() => decodeExternalOutput(new Uint8Array(64), { maxEdge: 2048 }))
    expect(error).toBeInstanceOf(Raw2ImgError)
    expect((error as Raw2ImgError).code).toBe('RAW_EXTERNAL_BACKEND_FAILED')
  })

  it('rejects a malformed PPM raster', () => {
    const error = capture(() => decodeExternalOutput(new TextEncoder().encode('P6\nbroken'), { maxEdge: 2048 }))
    expect(error).toBeInstanceOf(Raw2ImgError)
    expect((error as Raw2ImgError).code).toBe('RAW_EXTERNAL_BACKEND_FAILED')
  })
})
