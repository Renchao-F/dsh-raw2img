import { describe, expect, it } from 'vitest'
import { parsePpm } from '../../src/core/ppm.js'
import { makePpm } from '../helpers/fixtures.ts'

/**
 * Concatenate a header string and pixel bytes.
 * @param header - ASCII header.
 * @param pixels - pixel bytes.
 * @returns the complete stream.
 */
function stream(header: string, pixels: number[]): Uint8Array {
  const head = new TextEncoder().encode(header)
  const body = Uint8Array.from(pixels)
  const output = new Uint8Array(head.length + body.length)
  output.set(head)
  output.set(body, head.length)
  return output
}

describe('parsePpm', () => {
  it('decodes a P6 raster into RGBA', () => {
    const image = parsePpm(makePpm())
    expect(image.width).toBe(2)
    expect(image.height).toBe(2)
    expect(Array.from(image.data)).toEqual([
      255, 0, 0, 255,
      0, 255, 0, 255,
      0, 0, 255, 255,
      255, 255, 255, 255,
    ])
  })

  it('decodes P5 grayscale', () => {
    const image = parsePpm(stream('P5\n2 1\n255\n', [0, 255]))
    expect(Array.from(image.data)).toEqual([0, 0, 0, 255, 255, 255, 255, 255])
  })

  it('scales 16-bit samples', () => {
    const image = parsePpm(stream('P6\n1 1\n65535\n', [0xff, 0xff, 0x00, 0x00, 0x00, 0x00]))
    expect(Array.from(image.data)).toEqual([255, 0, 0, 255])
  })

  it('skips comments in the header', () => {
    const image = parsePpm(stream('P6\n# a comment\n2 2\n255\n', [
      255, 0, 0,
      0, 255, 0,
      0, 0, 255,
      255, 255, 255,
    ]))
    expect(image.width).toBe(2)
  })

  it('rejects malformed headers and truncated data', () => {
    expect(() => parsePpm(stream('P3\n1 1\n255\n', [0, 0, 0]))).toThrow(RangeError)
    expect(() => parsePpm(stream('P6\n0 1\n255\n', []))).toThrow(RangeError)
    expect(() => parsePpm(stream('P6\n1 1\n0\n', [0, 0, 0]))).toThrow(RangeError)
    expect(() => parsePpm(stream('P6\n2 2\n255\n', [1, 2, 3]))).toThrow(RangeError)
  })
})
