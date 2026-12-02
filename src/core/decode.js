/**
 * Embedded-preview decoding: find a camera JPEG preview, correct its
 * orientation, and downscale it to straight RGBA. PNG encoding and byte-budget
 * trimming stay in `png.js` so a caller can re-encode without decoding again.
 * @module dsh-raw2img/core/decode
 */

import { decode as decodeJpeg } from 'jpeg-js'
import { Raw2ImgError } from './errors.js'
import { sniffRawContainer } from './format.js'
import { findBestJpeg, orientationFromJpeg, scanJpeg } from './jpeg.js'
import { parsePpm } from './ppm.js'
import { tiffJpegCandidates } from './tiff.js'
import { applyOrientation, fitWithin, resizeRgba } from './transform.js'

/** Upper bound on decoded preview pixels; camera previews stay well below it. */
const MAX_PREVIEW_PIXELS = 200 * 1000 * 1000

/**
 * @typedef {{ data: Uint8Array, width: number, height: number }} RgbaImage
 * @typedef {{ image: RgbaImage, sourceWidth: number, sourceHeight: number, source: 'embedded' | 'external' }} DecodedPreview
 * @typedef {{ maxEdge: number, signal?: AbortSignal }} DecodeOptions
 */

/**
 * Abort the current stage when the caller cancelled.
 * @param {AbortSignal | undefined} signal - caller signal.
 * @returns {void}
 * @throws {DOMException} when the signal is aborted.
 */
function throwIfAborted(signal) {
  signal?.throwIfAborted()
}

/**
 * Turn a decoded raster into the oriented, long-edge-limited image this bundle
 * stores.
 * @param {RgbaImage} raster - decoded pixels.
 * @param {{ orientation?: number, maxEdge: number }} options - orientation and long-edge cap.
 * @returns {RgbaImage} the final image.
 */
function prepareImage(raster, options) {
  const oriented = applyOrientation(raster, options.orientation ?? 1)
  const target = fitWithin(oriented.width, oriented.height, options.maxEdge)
  return resizeRgba(oriented, target.width, target.height)
}

/**
 * Decode one complete JPEG stream and downscale it.
 * @param {Uint8Array} jpegBytes - complete JPEG bytes.
 * @param {DecodeOptions} options - long-edge cap and cancellation.
 * @returns {{ image: RgbaImage, sourceWidth: number, sourceHeight: number }} oriented image and its decoded dimensions.
 */
export function decodeJpegToImage(jpegBytes, options) {
  throwIfAborted(options.signal)
  /** @type {{ width: number, height: number, data: Uint8Array }} */
  let decoded
  try {
    decoded = decodeJpeg(jpegBytes, {
      useTArray: true,
      formatAsRGBA: true,
      tolerantDecoding: true,
      maxResolutionInMP: Math.round(MAX_PREVIEW_PIXELS / 1_000_000),
      maxMemoryUsageInMB: 1024,
    })
  } catch (error) {
    throw new Raw2ImgError(
      `the embedded preview is not a decodable JPEG: ${error instanceof Error ? error.message : String(error)}`,
      'RAW_PREVIEW_INVALID',
      { cause: error },
    )
  }
  if (decoded.width < 1 || decoded.height < 1) {
    throw new Raw2ImgError('the embedded preview declares an empty raster', 'RAW_PREVIEW_INVALID')
  }
  throwIfAborted(options.signal)
  const orientation = orientationFromJpeg(jpegBytes)
  const image = prepareImage({ data: decoded.data, width: decoded.width, height: decoded.height }, { orientation, maxEdge: options.maxEdge })
  return { image, sourceWidth: decoded.width, sourceHeight: decoded.height }
}

/**
 * Decode whatever the optional external decoder wrote to stdout: a PPM/PGM
 * raster or a JPEG stream.
 * @param {Uint8Array} bytes - decoder output.
 * @param {DecodeOptions} options - long-edge cap and cancellation.
 * @returns {{ image: RgbaImage, sourceWidth: number, sourceHeight: number }} oriented image and its decoded dimensions.
 */
export function decodeExternalOutput(bytes, options) {
  if (bytes.length > 1 && bytes[0] === 0x50 && (bytes[1] === 0x36 || bytes[1] === 0x35)) {
    throwIfAborted(options.signal)
    /** @type {RgbaImage} */
    let raster
    try {
      raster = parsePpm(bytes)
    } catch (error) {
      throw new Raw2ImgError(
        `the external decoder wrote an unreadable PPM raster: ${error instanceof Error ? error.message : String(error)}`,
        'RAW_EXTERNAL_BACKEND_FAILED',
        { cause: error },
      )
    }
    const image = prepareImage(raster, { maxEdge: options.maxEdge })
    return { image, sourceWidth: raster.width, sourceHeight: raster.height }
  }
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return decodeJpegToImage(bytes, options)
  }
  throw new Raw2ImgError(
    'the external decoder did not produce JPEG or PPM output; configure it to write PPM to stdout (dcraw: -c -w)',
    'RAW_EXTERNAL_BACKEND_FAILED',
  )
}

/**
 * Locate and decode the largest embedded JPEG preview in a RAW file.
 * @param {Uint8Array} bytes - complete RAW file bytes.
 * @param {DecodeOptions} options - long-edge cap and cancellation.
 * @returns {DecodedPreview} the oriented image, its source dimensions, and the tier that produced it.
 */
export function decodeRawPreview(bytes, options) {
  throwIfAborted(options.signal)
  const container = sniffRawContainer(bytes)
  /** @type {{ offset: number, length: number, width: number, height: number } | undefined} */
  let best
  if (container.container === 'tiff') {
    for (const candidate of tiffJpegCandidates(bytes)) {
      const stream = scanJpeg(bytes, candidate.offset)
      if (stream === undefined) continue
      const area = stream.width * stream.height
      if (best === undefined || area > best.width * best.height) {
        best = { offset: candidate.offset, length: stream.end - candidate.offset, width: stream.width, height: stream.height }
      }
    }
  }
  if (best === undefined) best = findBestJpeg(bytes)
  throwIfAborted(options.signal)

  if (best === undefined) {
    if (container.container === 'tiff') {
      throw new Raw2ImgError(
        'no embedded JPEG preview was found in this TIFF-based RAW; the file may store only sensor data. Configure externalCommand with a dcraw-compatible decoder to demosaic it.',
        'RAW_NO_PREVIEW',
      )
    }
    if (container.container === 'cr3') {
      throw new Raw2ImgError(
        'no embedded JPEG preview was found in this CR3 file; CR3 often stores an HEVC-coded preview, and some bodies store none. Configure externalCommand with a decoder that reads this model (LibRaw-based tools handle CR3; dcraw 9.28 does not).',
        'RAW_NO_PREVIEW',
      )
    }
    if (container.container === 'raf' || container.container === 'x3f') {
      throw new Raw2ImgError(
        `no embedded JPEG preview was found in this ${container.container.toUpperCase()} file; configure externalCommand with a dcraw-compatible decoder to decode it.`,
        'RAW_NO_PREVIEW',
      )
    }
    throw new Raw2ImgError(
      'the file is not a camera RAW format this bundle recognizes; expected a TIFF-based RAW (CR2, NEF, ARW, DNG, ORF, RW2, PEF, SRW), CR3, RAF, or X3F file',
      'RAW_UNSUPPORTED_FORMAT',
    )
  }

  const decoded = decodeJpegToImage(bytes.subarray(best.offset, best.offset + best.length), options)
  return { ...decoded, source: 'embedded' }
}
