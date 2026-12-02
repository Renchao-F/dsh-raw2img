/**
 * Conversion pipeline shared by the tool today and by any future UI action:
 * resolve the path through `ctx.fs`, decode, encode within the attachment
 * store's limits, and commit the PNG as a durable image attachment.
 * @module dsh-raw2img/raw2img
 */

import { basename } from 'node:path'
import { decodeExternalOutput, decodeRawPreview } from './core/decode.js'
import { Raw2ImgError, isRaw2ImgError } from './core/errors.js'
import { runExternalDecoder } from './core/external.js'
import { encodeWithinBudget } from './core/png.js'

/**
 * @typedef {import('../types/plugin.js').AttachmentStore} AttachmentStore
 * @typedef {import('../types/plugin.js').PluginContext} PluginContext
 * @typedef {import('../types/plugin.js').Raw2ImgConfig} Raw2ImgConfig
 * @typedef {import('../types/plugin.js').RawToPngValue} RawToPngValue
 * @typedef {import('../types/plugin.js').ToolExecution} ToolExecution
 * @typedef {{ image: { data: Uint8Array, width: number, height: number }, sourceWidth: number, sourceHeight: number, source: 'embedded' | 'external' }} Decoded
 */

/**
 * Convert one RAW file into a PNG attachment.
 * @param {PluginContext} ctx - plugin context with `fs` and `attachments`.
 * @param {ToolExecution} execution - caller signal and agent facts.
 * @param {{ filePath: string, maxEdge?: number }} request - source path and optional long-edge override.
 * @param {Raw2ImgConfig} config - resolved plugin configuration.
 * @returns {Promise<RawToPngValue>} the path, attachment reference, and preview facts.
 */
export async function renderRawToPng(ctx, execution, request, config) {
  const signal = execution.signal
  const target = await ctx.fs.resolve(request.filePath, { signal })
  const info = await ctx.fs.stat(target, signal)
  if (info === undefined) {
    throw new Raw2ImgError(`RAW file "${request.filePath}" was not found or is not a regular file`, 'RAW_NOT_FOUND')
  }
  const displayPath = ctx.fs.processPath(target)
  const attachments = /** @type {AttachmentStore | undefined} */ (ctx.get('attachments'))
  if (attachments === undefined) {
    throw new Raw2ImgError('no attachment store is mounted, so the PNG preview cannot be durably returned', 'RAW_ATTACHMENT_UNAVAILABLE')
  }
  if (!attachments.imageLimits.mediaTypes.includes('image/png')) {
    throw new Raw2ImgError('this deployment does not accept PNG images, so a RAW preview cannot be returned', 'RAW_DEPLOYMENT_UNSUPPORTED')
  }
  const maxEdge = Math.max(64, Math.min(request.maxEdge ?? config.maxEdge, config.maxEdge, attachments.imageLimits.maxImageDimension))
  const externalCommand = config.externalCommand.trim()

  /** @type {Decoded | undefined} */
  let decoded
  if (info.size <= config.maxRawBytes) {
    const bytes = await ctx.fs.readBytes(target, signal, config.maxRawBytes)
    try {
      decoded = decodeRawPreview(bytes, { maxEdge, signal })
    } catch (error) {
      const recoverable = isRaw2ImgError(error) && error.code === 'RAW_NO_PREVIEW' && externalCommand !== ''
      if (!recoverable) throw error
    }
  } else if (externalCommand === '') {
    throw new Raw2ImgError(
      `RAW file "${displayPath}" is ${info.size} bytes, above maxRawBytes ${config.maxRawBytes}; raise maxRawBytes or configure externalCommand, which decodes the file without loading it into the Harness process`,
      'RAW_TOO_LARGE',
    )
  }

  if (decoded === undefined) {
    const output = await runExternalDecoder({
      command: externalCommand,
      args: config.externalArgs,
      filePath: displayPath,
      timeoutMs: config.externalTimeoutMs,
      signal,
    })
    decoded = { ...decodeExternalOutput(output, { maxEdge, signal }), source: 'external' }
  }

  const encoded = encodeWithinBudget(decoded.image, attachments.imageLimits.maxImageBytes)
  /** @type {import('../types/plugin.js').ImageRef} */
  let reference
  try {
    reference = await attachments.saveImage({
      data: encoded.png,
      mediaType: 'image/png',
      name: `${basename(displayPath)}.png`,
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Raw2ImgError(
      `the PNG preview of "${displayPath}" could not be stored as an attachment: ${detail}`,
      'RAW_ATTACHMENT_REJECTED',
      { cause: error },
    )
  }
  return {
    path: displayPath,
    image: {
      attachmentId: reference.attachmentId,
      mediaType: reference.mediaType,
      bytes: reference.bytes,
      width: reference.width,
      height: reference.height,
    },
    preview: {
      source: decoded.source,
      width: decoded.sourceWidth,
      height: decoded.sourceHeight,
    },
  }
}
