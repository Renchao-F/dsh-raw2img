import type { AttachmentStore, LlmService, PluginContext, ToolDefinition } from '../../types/plugin.js'
import { pngDimensions } from '../../src/core/png.js'

/** Recorded calls made by the plugin against the fake context. */
export interface FakeHarness {
  ctx: PluginContext
  registered: ToolDefinition[]
  injected: string[][]
}

/** Options accepted by {@link createFakeHarness}. */
export interface FakeHarnessOptions {
  /** Bytes returned by `readBytes` and their stat size. */
  bytes?: Uint8Array
  /** Overrides the stat size; `0` reports an absent target. */
  size?: number
  /** Whether an attachment store is mounted. */
  withAttachments?: boolean
  /** Whether an llm service is mounted. */
  withLlm?: boolean
  /** Input modalities the fake route declares. */
  inputModalities?: readonly string[]
  /** Media types the fake deployment accepts. */
  mediaTypes?: readonly string[]
  /** Replaces the default save behavior. */
  saveImage?: AttachmentStore['saveImage']
}

/**
 * Build a fake Harness context whose filesystem reads one fixed buffer.
 * @param options - bytes, services, and limits.
 * @returns the fake context and recorded registrations.
 */
export function createFakeHarness(options: FakeHarnessOptions): FakeHarness {
  const bytes = options.bytes ?? new Uint8Array()
  const size = options.size ?? bytes.length
  const registered: ToolDefinition[] = []
  const injected: string[][] = []

  const attachments: AttachmentStore | undefined = options.withAttachments === false
    ? undefined
    : {
        imageLimits: {
          mediaTypes: options.mediaTypes ?? ['image/png', 'image/jpeg'],
          maxImageDimension: 4096,
          maxImageBytes: 4 * 1024 * 1024,
          maxMessageImageBytes: 4 * 1024 * 1024,
          maxImagePixels: 64 * 1000 * 1000,
        },
        async saveImage(input) {
          if (options.saveImage !== undefined) return options.saveImage(input)
          const dimensions = pngDimensions(input.data) ?? { width: 0, height: 0 }
          return {
            attachmentId: 'sha256:test',
            mediaType: input.mediaType,
            bytes: input.data.length,
            width: dimensions.width,
            height: dimensions.height,
            name: input.name,
          }
        },
      }

  const llm: LlmService | undefined = options.withLlm === false
    ? undefined
    : {
        async resolveModelInfo() {
          return { inputModalities: options.inputModalities ?? ['text', 'image'] }
        },
      }

  const ctx = {
    fs: {
      async resolve(path: string) {
        return { displayPath: path, targetKey: path }
      },
      processPath(target: { displayPath: string }) {
        return target.displayPath
      },
      async stat() {
        return size === 0 ? undefined : { size }
      },
      async readBytes() {
        return bytes
      },
    },
    tools: {
      register(definition: ToolDefinition) {
        registered.push(definition)
        return () => {}
      },
    },
    get(service: string) {
      if (service === 'attachments') return attachments
      if (service === 'llm') return llm
      return undefined
    },
    inject(services: readonly string[], callback: (scoped: PluginContext) => void) {
      injected.push([...services])
      if (services.includes('attachments') && attachments !== undefined) callback(ctx as unknown as PluginContext)
    },
  }

  return { ctx: ctx as unknown as PluginContext, registered, injected }
}
