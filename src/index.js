/**
 * Bundle entry. Registers `raw_to_png` only while an attachment store is
 * mounted, because the PNG must be committed before the model can receive it.
 * @module dsh-raw2img
 */

import { Config, resolveConfig } from './config.js'
import { registerRawToPngTool } from './tool.js'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'raw2img'

/** Services required before the tool can register. */
export const inject = ['tools', 'fs']

export { Config }

/**
 * Register the RAW-to-PNG tool for every agent scope that can store images.
 * @param {import('../types/plugin.js').PluginContext} ctx - plugin context.
 * @param {import('../types/plugin.js').Raw2ImgConfigInput | undefined} config - validated row config.
 * @returns {void}
 */
export function apply(ctx, config) {
  const resolved = resolveConfig(config)
  ctx.inject(['attachments'], (scoped) => {
    registerRawToPngTool(scoped, resolved)
  })
}
