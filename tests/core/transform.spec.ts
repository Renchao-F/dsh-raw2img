import { describe, expect, it } from 'vitest'
import { applyOrientation, fitWithin, resizeRgba } from '../../src/core/transform.js'

describe('fitWithin', () => {
  it('limits the long edge', () => {
    expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 })
    expect(fitWithin(3000, 4000, 2000)).toEqual({ width: 1500, height: 2000 })
  })

  it('never scales up', () => {
    expect(fitWithin(100, 50, 2000)).toEqual({ width: 100, height: 50 })
  })
})

describe('resizeRgba', () => {
  it('averages each source block', () => {
    const width = 4
    const height = 4
    const data = new Uint8Array(width * height * 4)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4
        data[index] = y * 4 + x
        data[index + 3] = 255
      }
    }
    const resized = resizeRgba({ data, width, height }, 2, 2)
    expect(resized.width).toBe(2)
    expect(resized.height).toBe(2)
    expect(Array.from(resized.data.filter((_value, index) => index % 4 === 0))).toEqual([3, 5, 11, 13])
    expect(resized.data[3]).toBe(255)
  })

  it('returns the input when the size is unchanged', () => {
    const image = { data: new Uint8Array(16), width: 2, height: 2 }
    expect(resizeRgba(image, 2, 2)).toBe(image)
  })
})

describe('applyOrientation', () => {
  it('returns the input for orientation 1 and unknown values', () => {
    const image = { data: new Uint8Array(8), width: 2, height: 1 }
    expect(applyOrientation(image, 1)).toBe(image)
    expect(applyOrientation(image, 9)).toBe(image)
  })

  it('rotates 90 degrees clockwise for orientation 6', () => {
    const data = Uint8Array.from([10, 0, 0, 255, 20, 0, 0, 255])
    const rotated = applyOrientation({ data, width: 2, height: 1 }, 6)
    expect(rotated.width).toBe(1)
    expect(rotated.height).toBe(2)
    expect(Array.from(rotated.data.filter((_value, index) => index % 4 === 0))).toEqual([10, 20])
  })

  it('mirrors horizontally for orientation 2', () => {
    const data = Uint8Array.from([10, 0, 0, 255, 20, 0, 0, 255])
    const mirrored = applyOrientation({ data, width: 2, height: 1 }, 2)
    expect(Array.from(mirrored.data.filter((_value, index) => index % 4 === 0))).toEqual([20, 10])
  })

  it('rotates 180 degrees for orientation 3', () => {
    const data = Uint8Array.from([10, 0, 0, 255, 20, 0, 0, 255])
    const rotated = applyOrientation({ data, width: 2, height: 1 }, 3)
    expect(Array.from(rotated.data.filter((_value, index) => index % 4 === 0))).toEqual([20, 10])
  })

  it('maps transpose and transverse orientations', () => {
    const data = Uint8Array.from([
      10, 0, 0, 255, 20, 0, 0, 255,
      30, 0, 0, 255, 40, 0, 0, 255,
    ])
    const transpose = applyOrientation({ data, width: 2, height: 2 }, 5)
    expect(Array.from(transpose.data.filter((_value, index) => index % 4 === 0))).toEqual([10, 30, 20, 40])
    const transverse = applyOrientation({ data, width: 2, height: 2 }, 7)
    expect(Array.from(transverse.data.filter((_value, index) => index % 4 === 0))).toEqual([40, 20, 30, 10])
  })

  it('mirrors vertically for orientation 4', () => {
    const data = Uint8Array.from([
      10, 0, 0, 255, 20, 0, 0, 255,
      30, 0, 0, 255, 40, 0, 0, 255,
    ])
    const mirrored = applyOrientation({ data, width: 2, height: 2 }, 4)
    expect(Array.from(mirrored.data.filter((_value, index) => index % 4 === 0))).toEqual([30, 40, 10, 20])
  })
})
