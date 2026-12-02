/**
 * Image-route gate. A text-only route cannot inspect the preview, so the tool
 * refuses before filesystem or attachment work instead of letting the provider
 * reject an image content block later.
 * @module dsh-raw2img/route
 */

import { Raw2ImgError } from './core/errors.js'

/**
 * @typedef {import('../types/plugin.js').LlmService} LlmService
 * @typedef {import('../types/plugin.js').PluginContext} PluginContext
 * @typedef {import('../types/plugin.js').ToolExecution} ToolExecution
 */

/**
 * Require the exact calling route to declare image input.
 * @param {PluginContext} ctx - plugin context with optional `llm` service.
 * @param {ToolExecution} execution - calling agent facts.
 * @param {string} displayPath - path named in a refusal message.
 * @returns {Promise<void>} resolves when the route accepts images.
 * @throws {Raw2ImgError} `RAW_IMAGE_UNSUPPORTED_MODEL` when the route is unknown or text-only.
 */
export async function assertImageCapableRoute(ctx, execution, displayPath) {
  const routed = execution.agent?.session?.requestHeader?.()?.config
  const provider = routed?.provider ?? execution.agent?.options?.provider
  const model = routed?.model ?? execution.agent?.options?.model
  const llm = /** @type {LlmService | undefined} */ (ctx.get('llm'))
  if (provider === undefined || model === undefined || llm === undefined) {
    throw new Raw2ImgError(
      `cannot return "${displayPath}" as an image: the calling model route could not be resolved; call this tool from a model session with an image-capable model`,
      'RAW_IMAGE_UNSUPPORTED_MODEL',
    )
  }
  const info = await llm.resolveModelInfo(provider, model, execution.signal)
  if (info.inputModalities === undefined || !info.inputModalities.includes('image')) {
    throw new Raw2ImgError(
      `cannot return "${displayPath}" as an image: model "${model}" does not declare image input; switch to an image-capable model`,
      'RAW_IMAGE_UNSUPPORTED_MODEL',
    )
  }
}
