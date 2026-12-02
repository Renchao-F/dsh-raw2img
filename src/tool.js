/**
 * The model-facing `raw_to_png` tool. The definition is a plain object validated
 * by the tool registry at registration; keeping it free of a `defineTool` import
 * means the bundle needs no build step and no shipped-package types at runtime.
 * @module dsh-raw2img/tool
 */

import { Raw2ImgError } from './core/errors.js'
import { renderRawToPng } from './raw2img.js'
import { assertImageCapableRoute } from './route.js'

/**
 * @typedef {import('../types/plugin.js').PluginContext} PluginContext
 * @typedef {import('../types/plugin.js').Raw2ImgConfig} Raw2ImgConfig
 * @typedef {import('../types/plugin.js').RawToPngArguments} RawToPngArguments
 * @typedef {import('../types/plugin.js').RawToPngValue} RawToPngValue
 * @typedef {import('../types/plugin.js').ToolDefinition} ToolDefinition
 */

/**
 * Format the result as the text envelope that precedes the image block.
 * @param {RawToPngValue} value - canonical conversion value.
 * @returns {string} model-facing envelope text.
 */
export function formatEnvelope(value) {
  return `<path>${value.path}</path>
<type>image</type>
<content>
${value.image.mediaType} RAW preview, ${value.image.width}x${value.image.height} px, ${value.image.bytes} bytes (source: ${value.preview.source} ${value.preview.width}x${value.preview.height} px)
</content>`
}

/**
 * Build the `raw_to_png` definition bound to one plugin instance.
 * @param {PluginContext} ctx - plugin context with `fs`, `tools`, and optional `llm`.
 * @param {Raw2ImgConfig} config - resolved plugin configuration.
 * @returns {ToolDefinition} the tool definition.
 */
export function createRawToPngDefinition(ctx, config) {
  return {
    name: 'raw_to_png',
    description: 'Convert a camera RAW file (CR2, CR3, NEF, ARW, DNG, RAF, ORF, RW2, PEF, SRW, X3F) to a PNG preview and return the image itself. '
      + 'Reads the camera\'s embedded JPEG preview when present and downscales it to a 2048 px long edge by default; a configured dcraw-compatible decoder handles files without one.',
    // Authored as the registry's wire JSON Schema: `required` is an array of
    // property names. The author DSL's per-property `required: true` annotation
    // only exists before defineTool compiles it, and the registry rejects it here.
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        file_path: {
          type: 'string',
          description: 'Path to a camera RAW file, resolved by the filesystem backend.',
        },
        max_edge: {
          type: 'integer',
          description: 'Long-edge pixel cap for the returned preview. Defaults to the plugin maximum.',
        },
      },
      required: ['file_path'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', description: 'Process path of the source RAW file.' },
          image: {
            type: 'object',
            additionalProperties: false,
            properties: {
              attachmentId: { type: 'string' },
              mediaType: { type: 'string' },
              bytes: { type: 'integer' },
              width: { type: 'integer' },
              height: { type: 'integer' },
            },
            required: ['attachmentId', 'mediaType', 'bytes', 'width', 'height'],
          },
          preview: {
            type: 'object',
            additionalProperties: false,
            properties: {
              source: { type: 'string' },
              width: { type: 'integer' },
              height: { type: 'integer' },
            },
            required: ['source', 'width', 'height'],
          },
        },
        required: ['path', 'image', 'preview'],
      },
      render: (_args, value) => [
        { type: 'text', text: formatEnvelope(value) },
        { type: 'image', attachment: value.image },
      ],
      presentationMeta: (_args, value) => ({ path: value.path }),
    },
    isConcurrencySafe: () => true,
    async execute(args, execution) {
      const filePath = typeof args.file_path === 'string' ? args.file_path.trim() : ''
      if (filePath.length === 0) {
        throw new Raw2ImgError('file_path must be a non-empty string', 'RAW_ARGS_INVALID')
      }
      if (args.max_edge !== undefined && (!Number.isInteger(args.max_edge) || args.max_edge < 64)) {
        throw new Raw2ImgError('max_edge must be an integer of at least 64 pixels', 'RAW_ARGS_INVALID')
      }
      await assertImageCapableRoute(ctx, execution, filePath)
      return renderRawToPng(ctx, execution, { filePath, maxEdge: args.max_edge }, config)
    },
  }
}

/**
 * Register `raw_to_png` in the calling scope.
 * @param {PluginContext} ctx - plugin context.
 * @param {Raw2ImgConfig} config - resolved plugin configuration.
 * @returns {() => void} the disposer that unregisters the tool.
 */
export function registerRawToPngTool(ctx, config) {
  return ctx.tools.register(createRawToPngDefinition(ctx, config))
}
