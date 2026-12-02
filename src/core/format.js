/**
 * Container sniffing and filename classification for camera RAW files.
 * @module dsh-raw2img/core/format
 */

import { extname } from 'node:path'

/**
 * RAW-like extensions grouped by the container the bytes should use. The
 * extension only hints; the byte signature stays authoritative.
 */
export const RAW_EXTENSIONS = Object.freeze({
  '.cr2': 'tiff',
  '.cr3': 'cr3',
  '.nef': 'tiff',
  '.nrw': 'tiff',
  '.arw': 'tiff',
  '.srf': 'tiff',
  '.sr2': 'tiff',
  '.dng': 'tiff',
  '.orf': 'tiff',
  '.rw2': 'tiff',
  '.pef': 'tiff',
  '.srw': 'tiff',
  '.raf': 'raf',
  '.x3f': 'x3f',
  '.3fr': 'tiff',
  '.erf': 'tiff',
  '.kdc': 'tiff',
  '.mrw': 'tiff',
  '.mos': 'tiff',
  '.raw': 'unknown',
})

/**
 * @typedef {{ container: 'tiff', littleEndian: boolean }
 *   | { container: 'cr3' }
 *   | { container: 'raf' }
 *   | { container: 'x3f' }
 *   | { container: 'unknown' }} RawContainer
 */

/**
 * Test whether the bytes begin with a signature.
 * @param {Uint8Array} bytes - file bytes.
 * @param {readonly number[]} signature - expected byte values.
 * @returns {boolean} whether the prefix matches.
 */
function hasSignature(bytes, signature) {
  if (bytes.length < signature.length) return false
  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[index] !== signature[index]) return false
  }
  return true
}

/**
 * Test whether ASCII text occurs at an offset.
 * @param {Uint8Array} bytes - file bytes.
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
 * Identify the RAW container from its byte signature.
 * @param {Uint8Array} bytes - the first bytes of the file.
 * @returns {RawContainer} the detected container.
 */
export function sniffRawContainer(bytes) {
  if (hasSignature(bytes, [0x49, 0x49, 0x2a, 0x00])) return { container: 'tiff', littleEndian: true }
  if (hasSignature(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return { container: 'tiff', littleEndian: false }
  if (hasAsciiAt(bytes, 4, 'ftyp') && hasAsciiAt(bytes, 8, 'crx')) return { container: 'cr3' }
  if (hasAsciiAt(bytes, 0, 'FUJIFILMCCD-RAW')) return { container: 'raf' }
  if (hasAsciiAt(bytes, 0, 'FOVb')) return { container: 'x3f' }
  return { container: 'unknown' }
}

/**
 * The lower-cased extension of a path, including its dot.
 * @param {string} filePath - file path.
 * @returns {string} the extension, or the empty string.
 */
export function rawExtension(filePath) {
  return extname(filePath).toLowerCase()
}

/**
 * Whether a filename claims a camera RAW format this bundle recognizes.
 * @param {string} filePath - file path.
 * @returns {boolean} whether the extension is a known RAW extension.
 */
export function looksLikeRawPath(filePath) {
  return rawExtension(filePath) in RAW_EXTENSIONS
}
