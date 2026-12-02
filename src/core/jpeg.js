/**
 * JPEG structure scanning: locate a complete JPEG stream inside a RAW file,
 * read its dimensions, and read its EXIF orientation. Entropy decoding lives in
 * `jpeg-js`; this module only validates markers so a random APPn-like byte
 * sequence in sensor data cannot masquerade as a preview.
 * @module dsh-raw2img/core/jpeg
 */

import { parseTiff, tiffOrientation } from './tiff.js'

/** JPEG start-of-image marker. */
const SOI = Buffer.from([0xff, 0xd8, 0xff])

/** Start-of-frame markers that carry image dimensions. */
const SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])

/**
 * Frame types `jpeg-js` can decode: baseline, extended sequential, and
 * progressive Huffman. CR2 sensor data is a lossless (SOF3) JPEG stream, so a
 * preview search must not mistake the largest SOF3 frame for a decodable image.
 */
const DECODABLE_SOF = new Set([0xc0, 0xc1, 0xc2])

/**
 * Test whether a marker carries frame dimensions.
 * @param {number} marker - JPEG marker byte.
 * @returns {boolean} whether the marker is a start-of-frame marker.
 */
function isStartOfFrame(marker) {
  return SOF_MARKERS.has(marker)
}

/**
 * Test whether a frame type is decodable by the JPEG decoder.
 * @param {number} marker - JPEG marker byte.
 * @returns {boolean} whether the frame is baseline, extended, or progressive.
 */
function isDecodableFrame(marker) {
  return DECODABLE_SOF.has(marker)
}

/**
 * Test whether ASCII text occurs at an offset.
 * @param {Uint8Array} bytes - bytes to inspect.
 * @param {number} offset - 0-based byte offset.
 * @param {string} text - expected ASCII text.
 * @returns {boolean} whether the offset holds the text.
 */
function hasAsciiAt(bytes, offset, text) {
  if (offset < 0 || offset + text.length > bytes.length) return false
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false
  }
  return true
}

/**
 * Advance past entropy-coded data to the next marker.
 * @param {Uint8Array} bytes - file bytes.
 * @param {number} from - first byte after a scan header.
 * @returns {number} offset of the next marker, or -1 when the data ends first.
 */
function skipEntropyData(bytes, from) {
  let index = from
  while (index + 1 < bytes.length) {
    if (bytes[index] !== 0xff) {
      index += 1
      continue
    }
    const next = bytes[index + 1]
    if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
      index += 2
      continue
    }
    return index
  }
  return -1
}

/**
 * @typedef {{ offset: number, length: number, width: number, height: number }} EmbeddedJpeg
 */

/**
 * Validate one complete JPEG stream starting at an offset.
 * @param {Uint8Array} bytes - file bytes.
 * @param {number} start - offset of the 0xFF 0xD8 pair.
 * @returns {{ width: number, height: number, components: number, end: number } | undefined} frame facts, or undefined when the stream is malformed.
 */
export function scanJpeg(bytes, start) {
  if (start < 0 || start + 4 > bytes.length) return undefined
  if (bytes[start] !== 0xff || bytes[start + 1] !== 0xd8) return undefined
  let index = start + 2
  let width = 0
  let height = 0
  let components = 0
  let guard = 0
  while (index < bytes.length) {
    guard += 1
    if (guard > 200000) return undefined
    if (bytes[index] !== 0xff) return undefined
    let markerAt = index + 1
    while (markerAt < bytes.length && bytes[markerAt] === 0xff) markerAt += 1
    if (markerAt >= bytes.length) return undefined
    const marker = bytes[markerAt]
    if (marker === 0xd9) {
      if (width < 1 || height < 1) return undefined
      return { width, height, components, end: markerAt + 1 }
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      index = markerAt + 1
      continue
    }
    if (markerAt + 2 >= bytes.length) return undefined
    const segmentLength = (bytes[markerAt + 1] << 8) | bytes[markerAt + 2]
    if (segmentLength < 2) return undefined
    const segmentStart = markerAt + 3
    const segmentEnd = markerAt + 1 + segmentLength
    if (segmentEnd > bytes.length) return undefined
    if (isStartOfFrame(marker)) {
      // Lossless and arithmetic frames are camera sensor data (CR2 uses SOF3),
      // not a displayable preview; stop the walk instead of reporting its size.
      if (!isDecodableFrame(marker)) return undefined
      if (segmentStart + 5 > segmentEnd) return undefined
      height = (bytes[segmentStart + 1] << 8) | bytes[segmentStart + 2]
      width = (bytes[segmentStart + 3] << 8) | bytes[segmentStart + 4]
      components = bytes[segmentStart + 5]
    }
    if (marker === 0xda) {
      const nextMarker = skipEntropyData(bytes, segmentEnd)
      if (nextMarker < 0) return undefined
      index = nextMarker
      continue
    }
    index = segmentEnd
  }
  return undefined
}

/**
 * Find the largest complete JPEG stream in a buffer.
 * @param {Uint8Array} bytes - file bytes.
 * @param {{ minLength?: number, maxCandidates?: number }} [options] - minimum stream length and scan budget.
 * @returns {EmbeddedJpeg | undefined} the best stream and its pixel dimensions.
 */
export function findBestJpeg(bytes, options) {
  const minLength = options?.minLength ?? 2048
  const maxCandidates = options?.maxCandidates ?? 4096
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  /** @type {EmbeddedJpeg | undefined} */
  let best
  let cursor = 0
  let scanned = 0
  while (cursor < buffer.length && scanned < maxCandidates) {
    const at = buffer.indexOf(SOI, cursor)
    if (at < 0) break
    scanned += 1
    const stream = scanJpeg(bytes, at)
    if (stream === undefined || stream.end - at < minLength) {
      cursor = at + 3
      continue
    }
    const length = stream.end - at
    const area = stream.width * stream.height
    if (best === undefined || area > best.width * best.height
      || (area === best.width * best.height && length > best.length)) {
      best = { offset: at, length, width: stream.width, height: stream.height }
    }
    cursor = stream.end
  }
  return best
}

/**
 * Read the EXIF orientation declared by a JPEG stream's APP1 segment.
 * @param {Uint8Array} bytes - complete JPEG bytes.
 * @returns {number} orientation 1-8, or 1 when the stream declares none.
 */
export function orientationFromJpeg(bytes) {
  let index = 2
  while (index + 4 <= bytes.length) {
    if (bytes[index] !== 0xff) return 1
    let markerAt = index + 1
    while (markerAt < bytes.length && bytes[markerAt] === 0xff) markerAt += 1
    if (markerAt >= bytes.length) return 1
    const marker = bytes[markerAt]
    if (marker === 0xd9 || marker === 0xda) return 1
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      index = markerAt + 1
      continue
    }
    if (markerAt + 2 >= bytes.length) return 1
    const segmentLength = (bytes[markerAt + 1] << 8) | bytes[markerAt + 2]
    if (segmentLength < 2) return 1
    const segmentStart = markerAt + 3
    const segmentEnd = markerAt + 1 + segmentLength
    if (segmentEnd > bytes.length) return 1
    if (marker === 0xe1 && hasAsciiAt(bytes, segmentStart, 'Exif\0\0')) {
      const document = parseTiff(bytes.subarray(segmentStart + 6, segmentEnd))
      return document === undefined ? 1 : tiffOrientation(document)
    }
    index = segmentEnd
  }
  return 1
}
