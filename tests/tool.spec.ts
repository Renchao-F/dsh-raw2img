import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, resolveConfig } from '../src/config.js'
import { apply } from '../src/index.js'
import { createRawToPngDefinition, formatEnvelope, registerRawToPngTool } from '../src/tool.js'
import { Raw2ImgError } from '../src/core/errors.js'
import type { RawToPngValue } from '../types/plugin.js'
import { makeJpeg, makeTiffWithPreview } from './helpers/fixtures.ts'
import { createFakeHarness } from './helpers/fake-context.ts'

/** Execution facts for one fake agent route. */
const execution = {
  signal: new AbortController().signal,
  agent: { options: { provider: 'deepseek', model: 'vision-model' } },
}

/**
 * Capture the error a callback throws.
 * @param callback - synchronous or asynchronous callback.
 * @returns the rejected or thrown value.
 */
async function capture(callback: () => unknown): Promise<unknown> {
  try {
    await callback()
  } catch (error) {
    return error
  }
  return undefined
}

/**
 * Build the tool against one fake harness.
 * @param harness - fake context.
 * @param config - resolved config, defaults when omitted.
 * @returns the tool definition.
 */
function buildTool(
  harness: ReturnType<typeof createFakeHarness>,
  config = resolveConfig({}),
) {
  return createRawToPngDefinition(harness.ctx, config)
}

describe('raw_to_png', () => {
  it('declares a wire JSON Schema for parameters and output', () => {
    const harness = createFakeHarness({ bytes: makeTiffWithPreview(makeJpeg(64, 48)) })
    const tool = buildTool(harness)
    const parameters = tool.parameters as { required: string[], properties: Record<string, { type: string }> }
    expect(parameters.required).toEqual(['file_path'])
    expect(parameters.properties.file_path.type).toBe('string')
    const output = tool.output.schema as { required: string[], properties: Record<string, unknown> }
    expect(output.required).toEqual(['path', 'image', 'preview'])
    expect(tool.parameters).not.toHaveProperty('file_path')
  })

  it('converts an embedded preview into an attachment value', async () => {
    const harness = createFakeHarness({ bytes: makeTiffWithPreview(makeJpeg(64, 48)) })
    const tool = buildTool(harness)
    expect(tool.name).toBe('raw_to_png')
    const value = await tool.execute({ file_path: 'shot.CR2' }, execution)
    expect(value.path).toBe('shot.CR2')
    expect(value.image.mediaType).toBe('image/png')
    expect(value.image.width).toBe(64)
    expect(value.image.height).toBe(48)
    expect(value.preview.source).toBe('embedded')
    expect(value.preview.width).toBe(64)
  })

  it('honours max_edge', async () => {
    const harness = createFakeHarness({ bytes: makeTiffWithPreview(makeJpeg(128, 96)) })
    const value = await buildTool(harness).execute({ file_path: 'shot.CR2', max_edge: 64 }, execution)
    expect(value.image.width).toBe(64)
    expect(value.image.height).toBe(48)
  })

  it('renders the envelope and the image block', async () => {
    const harness = createFakeHarness({ bytes: makeTiffWithPreview(makeJpeg(64, 48)) })
    const tool = buildTool(harness)
    const value = await tool.execute({ file_path: 'shot.CR2' }, execution)
    const blocks = tool.output.render({ file_path: 'shot.CR2' }, value)
    expect(blocks).toHaveLength(2)
    expect(blocks[0].type).toBe('text')
    expect(blocks[1]).toEqual({ type: 'image', attachment: value.image })
    expect(formatEnvelope(value)).toContain('<path>shot.CR2</path>')
    expect(formatEnvelope(value)).toContain('embedded')
    expect(tool.output.presentationMeta?.({ file_path: 'shot.CR2' }, value)).toEqual({ path: 'shot.CR2' })
  })

  it('names the stored media type in the envelope', () => {
    const value: RawToPngValue = {
      path: 'shot.CR2',
      image: { attachmentId: 'sha256:x', mediaType: 'image/webp', bytes: 10, width: 2, height: 2 },
      preview: { source: 'embedded', width: 4, height: 3 },
    }
    expect(formatEnvelope(value)).toContain('image/webp RAW preview')
  })

  it('refuses a text-only route before reading the file', async () => {
    const harness = createFakeHarness({ bytes: makeTiffWithPreview(makeJpeg(64, 48)), inputModalities: ['text'] })
    const error = await capture(() => buildTool(harness).execute({ file_path: 'shot.CR2' }, execution))
    expect(error).toBeInstanceOf(Raw2ImgError)
    expect((error as Raw2ImgError).code).toBe('RAW_IMAGE_UNSUPPORTED_MODEL')
  })

  it('refuses when the llm service is not mounted', async () => {
    const harness = createFakeHarness({ bytes: makeTiffWithPreview(makeJpeg(64, 48)), withLlm: false })
    const error = await capture(() => buildTool(harness).execute({ file_path: 'shot.CR2' }, execution))
    expect((error as Raw2ImgError).code).toBe('RAW_IMAGE_UNSUPPORTED_MODEL')
  })

  it('validates arguments', async () => {
    const harness = createFakeHarness({ bytes: makeTiffWithPreview(makeJpeg(64, 48)) })
    const tool = buildTool(harness)
    expect(((await capture(() => tool.execute({ file_path: '  ' }, execution))) as Raw2ImgError).code).toBe('RAW_ARGS_INVALID')
    expect(((await capture(() => tool.execute({ file_path: 'a.CR2', max_edge: 10 }, execution))) as Raw2ImgError).code).toBe('RAW_ARGS_INVALID')
  })

  it('reports a missing file', async () => {
    const harness = createFakeHarness({ bytes: makeTiffWithPreview(makeJpeg(64, 48)), size: 0 })
    const error = await capture(() => buildTool(harness).execute({ file_path: 'missing.CR2' }, execution))
    expect((error as Raw2ImgError).code).toBe('RAW_NOT_FOUND')
  })

  it('reports a deployment that accepts only non-PNG images', async () => {
    const harness = createFakeHarness({ bytes: makeTiffWithPreview(makeJpeg(64, 48)), mediaTypes: ['image/jpeg'] })
    const error = await capture(() => buildTool(harness).execute({ file_path: 'shot.CR2' }, execution))
    expect((error as Raw2ImgError).code).toBe('RAW_DEPLOYMENT_UNSUPPORTED')
  })

  it('reports an oversized file when no external decoder is configured', async () => {
    const harness = createFakeHarness({ bytes: makeTiffWithPreview(makeJpeg(64, 48)), size: 256 * 1024 * 1024 })
    const error = await capture(() => buildTool(harness).execute({ file_path: 'shot.CR2' }, execution))
    expect((error as Raw2ImgError).code).toBe('RAW_TOO_LARGE')
  })

  it('reports an attachment rejection', async () => {
    const harness = createFakeHarness({
      bytes: makeTiffWithPreview(makeJpeg(64, 48)),
      saveImage: async () => {
        throw new Error('disk full')
      },
    })
    const error = await capture(() => buildTool(harness).execute({ file_path: 'shot.CR2' }, execution))
    expect((error as Raw2ImgError).code).toBe('RAW_ATTACHMENT_REJECTED')
  })

  it('falls back to the configured external decoder', async () => {
    const ppm = 'process.stdout.write(Buffer.from([80,54,10,49,32,49,10,50,53,53,10,255,0,0]))'
    const config = resolveConfig({
      externalCommand: process.execPath,
      externalArgs: ['-e', ppm],
      externalTimeoutMs: 10_000,
    })
    const cr3 = new Uint8Array(4096)
    cr3.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x63, 0x72, 0x78, 0x20])
    const harness = createFakeHarness({ bytes: cr3 })
    const value = await buildTool(harness, config).execute({ file_path: 'shot.CR3' }, execution)
    expect(value.preview.source).toBe('external')
    expect(value.image.width).toBe(1)
  })
})

describe('registration', () => {
  it('registers one tool inside the attachments scope', () => {
    const harness = createFakeHarness({ bytes: makeTiffWithPreview(makeJpeg(64, 48)) })
    apply(harness.ctx, {})
    expect(harness.injected).toEqual([['attachments']])
    expect(harness.registered).toHaveLength(1)
    expect(harness.registered[0].name).toBe('raw_to_png')
  })

  it('registers nothing without an attachment store', () => {
    const harness = createFakeHarness({ bytes: new Uint8Array(), withAttachments: false })
    apply(harness.ctx, {})
    expect(harness.registered).toHaveLength(0)
  })

  it('fails activation on invalid configuration', () => {
    const harness = createFakeHarness({ bytes: new Uint8Array() })
    expect(() => apply(harness.ctx, { maxEdge: 10 })).toThrow(/maxEdge/)
    expect(harness.injected).toHaveLength(0)
  })

  it('returns the registry disposer', () => {
    const harness = createFakeHarness({ bytes: new Uint8Array() })
    const disposer = registerRawToPngTool(harness.ctx, resolveConfig({}))
    expect(typeof disposer).toBe('function')
    expect(harness.registered).toHaveLength(1)
  })
})

describe('resolveConfig', () => {
  it('applies defaults', () => {
    expect(resolveConfig(undefined)).toEqual(DEFAULT_CONFIG)
  })

  it('trims the external command and copies arguments', () => {
    const config = resolveConfig({ externalCommand: '  dcraw.exe  ', externalArgs: ['-c'] })
    expect(config.externalCommand).toBe('dcraw.exe')
    expect(config.externalArgs).toEqual(['-c'])
  })

  it('rejects out-of-range values', () => {
    expect(() => resolveConfig({ maxEdge: 0 })).toThrow(/maxEdge/)
    expect(() => resolveConfig({ maxEdge: 8193 })).toThrow()
    expect(() => resolveConfig({ maxRawBytes: 1 })).toThrow()
    expect(() => resolveConfig({ externalTimeoutMs: 10 })).toThrow()
    expect(() => resolveConfig({ externalArgs: ['ok', 1 as unknown as string] })).toThrow()
  })
})
