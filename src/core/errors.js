/**
 * Failure vocabulary for RAW conversion. Codes are stable: callers may switch
 * on them, while messages name the failing file and the remedy.
 * @module dsh-raw2img/core/errors
 */

/**
 * Stable failure codes.
 * @typedef {'RAW_ARGS_INVALID' | 'RAW_NOT_FOUND' | 'RAW_TOO_LARGE' | 'RAW_UNSUPPORTED_FORMAT' | 'RAW_NO_PREVIEW' | 'RAW_PREVIEW_INVALID' | 'RAW_DECODE_FAILED' | 'RAW_IMAGE_UNSUPPORTED_MODEL' | 'RAW_ATTACHMENT_UNAVAILABLE' | 'RAW_ATTACHMENT_REJECTED' | 'RAW_DEPLOYMENT_UNSUPPORTED' | 'RAW_EXTERNAL_BACKEND_FAILED'} Raw2ImgErrorCode
 */

/** Every code the bundle may attach to a thrown error. */
export const RAW2IMG_ERROR_CODES = Object.freeze(
  /** @type {const} */ ([
    'RAW_ARGS_INVALID',
    'RAW_NOT_FOUND',
    'RAW_TOO_LARGE',
    'RAW_UNSUPPORTED_FORMAT',
    'RAW_NO_PREVIEW',
    'RAW_PREVIEW_INVALID',
    'RAW_DECODE_FAILED',
    'RAW_IMAGE_UNSUPPORTED_MODEL',
    'RAW_ATTACHMENT_UNAVAILABLE',
    'RAW_ATTACHMENT_REJECTED',
    'RAW_DEPLOYMENT_UNSUPPORTED',
    'RAW_EXTERNAL_BACKEND_FAILED',
  ]),
)

/**
 * A RAW conversion failure with a stable machine-readable code. The tool
 * pipeline renders a thrown error to the model as `Error: <message>`, so the
 * message carries the remedy; the code stays available to programmatic callers.
 */
export class Raw2ImgError extends Error {
  /**
   * @param {string} message - model-facing explanation naming the file and remedy.
   * @param {Raw2ImgErrorCode} code - stable failure code.
   * @param {{ cause?: unknown }} [options] - optional underlying failure.
   */
  constructor(message, code, options) {
    super(message, options)
    this.name = 'Raw2ImgError'
    /** @type {Raw2ImgErrorCode} */
    this.code = code
  }
}

/**
 * True when a value is a Raw2ImgError carrying one of the declared codes.
 * @param {unknown} value - value to inspect.
 * @returns {value is Raw2ImgError} whether the value is a typed failure.
 */
export function isRaw2ImgError(value) {
  return value instanceof Raw2ImgError
}
