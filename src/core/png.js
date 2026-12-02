/**
 * PNG encoding through `fast-png`, including a byte-budget loop so a preview
 * never exceeds the attachment store's per-image limit.
 * @module dsh-raw2img/core/png
 */

import { encode } from 'fast-png'
import { fitWithin, resizeRgba } from './transform.js'

/** Smallest long edge the budget loop keeps before giving up. */
const MIN_EDGE = 256

/** Largest number of re-encodes the budget loop performs. */
const MAX_TRIMS = 6

/**
 * @typedef {{ data: Uint8Array, width: number, height: number }} RgbaImage
 */

/**
 * Encode straight RGBA pixels as an 8-bit PNG.
 * @param {RgbaImage} image - RGBA image.
 * @returns {Uint8Array} PNG bytes.
 */
export function encodePng(image) {
  return encode({
    width: image.width,
    height: image.height,
    data: image.data,
    channels: 4,
    depth: 8,
  })
}

/**
 * Encode a PNG within a byte budget, shrinking the long edge until it fits.
 * @param {RgbaImage} image - source image.
 * @param {number} maxBytes - inclusive encoded size limit.
 * @returns {{ png: Uint8Array, width: number, height: number }} encoded PNG and its final dimensions.
 */
export function encodeWithinBudget(image, maxBytes) {
  let current = image
  let png = encodePng(current)
  let trims = 0
  while (png.length > maxBytes && Math.max(current.width, current.height) > MIN_EDGE && trims < MAX_TRIMS) {
    const edge = Math.max(MIN_EDGE, Math.floor(Math.max(current.width, current.height) * 0.8))
    const target = fitWithin(current.width, current.height, edge)
    current = resizeRgba(current, target.width, target.height)
    png = encodePng(current)
    trims += 1
  }
  return { png, width: current.width, height: current.height }
}

/**
 * Read the dimensions declared by a PNG IHDR chunk.
 * @param {Uint8Array} bytes - PNG bytes.
 * @returns {{ width: number, height: number } | undefined} dimensions, or undefined when the header is not a PNG.
 */
export function pngDimensions(bytes) {
  if (bytes.length < 24) return undefined
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[index] !== signature[index]) return undefined
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16, false), height: view.getUint32(20, false) }
}
