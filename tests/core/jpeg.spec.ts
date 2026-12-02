import { describe, expect, it } from 'vitest'
import { findBestJpeg, orientationFromJpeg, scanJpeg } from '../../src/core/jpeg.js'
import { makeJpeg, withExifOrientation } from '../helpers/fixtures.ts'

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

describe('scanJpeg', () => {
  it('walks a complete baseline stream to its EOI', () => {
    const jpeg = makeJpeg(64, 48)
    const stream = scanJpeg(jpeg, 0)
    expect(stream).toBeDefined()
    expect(stream?.width).toBe(64)
    expect(stream?.height).toBe(48)
    expect(stream?.components).toBe(3)
    expect(stream?.end).toBe(jpeg.length)
  })

  it('rejects a truncated stream', () => {
    const jpeg = makeJpeg(64, 48)
    expect(scanJpeg(jpeg.subarray(0, jpeg.length - 5), 0)).toBeUndefined()
  })

  it('rejects bytes that do not start with SOI', () => {
    expect(scanJpeg(Uint8Array.from([0x00, 0x00, 0x00, 0x00]), 0)).toBeUndefined()
  })
})

describe('findBestJpeg', () => {
  it('finds a stream between arbitrary bytes', () => {
    const jpeg = makeJpeg(64, 48)
    const buffer = concat(new Uint8Array(1000), jpeg, new Uint8Array(1000))
    const best = findBestJpeg(buffer)
    expect(best).toEqual({ offset: 1000, length: jpeg.length, width: 64, height: 48 })
  })

  it('prefers the larger stream', () => {
    const small = makeJpeg(16, 16)
    const large = makeJpeg(80, 60)
    const buffer = concat(small, new Uint8Array(32), large)
    const best = findBestJpeg(buffer, { minLength: 64 })
    expect(best?.width).toBe(80)
    expect(best?.height).toBe(60)
  })

  it('returns undefined when no complete stream exists', () => {
    expect(findBestJpeg(new Uint8Array(4096))).toBeUndefined()
  })
})

describe('orientationFromJpeg', () => {
  it('defaults to 1 without an EXIF segment', () => {
    expect(orientationFromJpeg(makeJpeg(16, 16))).toBe(1)
  })

  it('reads the EXIF orientation tag', () => {
    expect(orientationFromJpeg(withExifOrientation(makeJpeg(16, 16), 6))).toBe(6)
    expect(orientationFromJpeg(withExifOrientation(makeJpeg(16, 16), 8))).toBe(8)
  })

  it('keeps the stream scannable after inserting EXIF', () => {
    const jpeg = withExifOrientation(makeJpeg(32, 24), 3)
    expect(scanJpeg(jpeg, 0)?.width).toBe(32)
  })

  it('defaults to orientation 1 for malformed or truncated headers', () => {
    expect(orientationFromJpeg(Uint8Array.from([0xff, 0xd8]))).toBe(1)
    const app1 = Uint8Array.from([
      0xff, 0xd8,
      0xff, 0xe1, 0x00, 0x12,
      0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      0xff, 0xd9,
    ])
    expect(orientationFromJpeg(app1)).toBe(1)
  })
})

describe('scanJpeg malformed segments', () => {
  it('rejects a zero-length segment', () => {
    expect(scanJpeg(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x00]), 0)).toBeUndefined()
  })

  it('rejects a stream without a frame header', () => {
    expect(scanJpeg(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]), 0)).toBeUndefined()
  })

  it('honours the candidate budget', () => {
    const jpeg = makeJpeg(32, 24)
    expect(findBestJpeg(jpeg, { maxCandidates: 0 })).toBeUndefined()
  })
})

describe('lossless sensor frames', () => {
  /** A structurally valid SOF3 (lossless) frame carrying a large declared size. */
  const lossless = Uint8Array.from([
    0xff, 0xd8,
    0xff, 0xc3, 0x00, 0x11, 0x08, 0x0f, 0xa0, 0x17, 0x70, 0x03,
    0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    0xff, 0xd9,
  ])

  it('refuses to treat a lossless frame as a preview', () => {
    expect(scanJpeg(lossless, 0)).toBeUndefined()
    expect(findBestJpeg(lossless, { minLength: 8 })).toBeUndefined()
  })

  it('prefers a decodable preview over a larger lossless frame', () => {
    const preview = makeJpeg(64, 48)
    const best = findBestJpeg(concat(lossless, preview), { minLength: 16 })
    expect(best?.width).toBe(64)
    expect(best?.height).toBe(48)
  })
})
