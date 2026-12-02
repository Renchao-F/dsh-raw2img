import { describe, expect, it } from 'vitest'
import { encodePng, encodeWithinBudget, pngDimensions } from '../../src/core/png.js'

/**
 * Build a small deterministic RGBA image.
 * @param width - image width.
 * @param height - image height.
 * @returns RGBA pixels.
 */
function image(width: number, height: number): { data: Uint8Array; width: number; height: number } {
  const data = new Uint8Array(width * height * 4)
  for (let index = 0; index < data.length; index += 1) data[index] = (index * 37) % 256
  return { data, width, height }
}

describe('encodePng', () => {
  it('writes a PNG signature and IHDR dimensions', () => {
    const png = encodePng(image(2, 2))
    expect(png.slice(0, 8)).toEqual(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    expect(pngDimensions(png)).toEqual({ width: 2, height: 2 })
  })

  it('returns undefined for non-PNG bytes', () => {
    expect(pngDimensions(new Uint8Array(32))).toBeUndefined()
  })
})

describe('encodeWithinBudget', () => {
  it('keeps the size when the budget is generous', () => {
    const encoded = encodeWithinBudget(image(32, 24), 10 * 1024 * 1024)
    expect(encoded.width).toBe(32)
    expect(encoded.height).toBe(24)
  })

  it('shrinks the long edge under a tight budget', () => {
    const encoded = encodeWithinBudget(image(512, 384), 2000)
    expect(encoded.width).toBeLessThan(512)
    expect(encoded.height).toBeLessThan(384)
    expect(pngDimensions(encoded.png)).toEqual({ width: encoded.width, height: encoded.height })
  })
})
