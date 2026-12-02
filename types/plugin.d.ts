/**
 * Structural contracts this bundle relies on from the DeepSeek Harness (DSH)
 * runtime. The bundle ships without the shipped packages, so these interfaces
 * describe the slice of `ctx`, `ctx.fs`, the attachment store, and the tool
 * definition that the plugin calls; they are checked against the installed
 * package README and source, not imported from it.
 */

/** One resolved path in the filesystem backend's execution world. */
export interface FsTarget {
  /** Model-facing path; the only field callers may display. */
  readonly displayPath: string
  /** Opaque stable identity; callers must not parse it. */
  readonly targetKey: string
}

/** Metadata the bundle needs before reading a RAW file. */
export interface FsInfo {
  /** File size in bytes. */
  readonly size: number
}

/** The `ctx.fs` slice used by this bundle. */
export interface FsService {
  /**
   * Resolve a model-supplied path into a stable target.
   * @param path - path to resolve; relative paths resolve against `options.cwd`.
   * @param options - optional cwd override and cancellation signal.
   * @returns the stable target.
   */
  resolve(path: string, options?: { cwd?: string; signal?: AbortSignal }): Promise<FsTarget>
  /**
   * Return the absolute path a local process can open.
   * @param target - resolved target.
   * @returns an absolute host path.
   */
  processPath(target: FsTarget): string
  /**
   * Read metadata for a target.
   * @param target - resolved target.
   * @param signal - aborts the metadata round-trip.
   * @returns metadata, or undefined when the target is absent.
   */
  stat(target: FsTarget, signal?: AbortSignal): Promise<FsInfo | undefined>
  /**
   * Read a whole regular file with an inclusive byte cap.
   * @param target - resolved target.
   * @param signal - aborts the read.
   * @param maxBytes - inclusive byte cap; the backend fails instead of truncating.
   * @returns the raw bytes.
   */
  readBytes(target: FsTarget, signal: AbortSignal | undefined, maxBytes: number): Promise<Uint8Array>
}

/** Deployment image limits enforced by the attachment store. */
export interface ImageLimits {
  /** Accepted image media types. */
  readonly mediaTypes: readonly string[]
  /** Longest accepted image side in pixels. */
  readonly maxImageDimension: number
  /** Largest accepted image payload in bytes. */
  readonly maxImageBytes: number
  /** Largest accepted aggregate payload for one message. */
  readonly maxMessageImageBytes: number
  /** Largest accepted decoded pixel count. */
  readonly maxImagePixels: number
}

/** A durably committed image attachment. */
export interface ImageRef {
  /** Opaque attachment id used by image content blocks. */
  attachmentId: string
  /** Stored media type. */
  mediaType: string
  /** Stored payload size in bytes. */
  bytes: number
  /** Stored width in pixels. */
  width: number
  /** Stored height in pixels. */
  height: number
  /** Optional display name. */
  name?: string
}

/** The `ctx.attachments` slice used by this bundle. */
export interface AttachmentStore {
  /** Deployment limits consulted before encoding and saving. */
  imageLimits: ImageLimits
  /**
   * Commit image bytes as a durable attachment.
   * @param input - decoded image bytes and their media type.
   * @returns the committed attachment reference.
   */
  saveImage(input: { data: Uint8Array; mediaType: string; name?: string }): Promise<ImageRef>
}

/** Model facts needed by the image-route gate. */
export interface ModelInfo {
  /** Input modalities declared by the exact route, when declared. */
  inputModalities?: readonly string[]
}

/** The `ctx.llm` slice used by the image-route gate. */
export interface LlmService {
  /**
   * Resolve the live model facts for one provider/model pair.
   * @param provider - provider id.
   * @param model - model id.
   * @param signal - aborts the lookup.
   * @returns model facts.
   */
  resolveModelInfo(provider: string, model: string, signal?: AbortSignal): Promise<ModelInfo>
}

/** Provider/model pair selected for the calling agent. */
export interface ModelRoute {
  /** Provider id. */
  provider?: string
  /** Model id. */
  model?: string
}

/** The calling agent facts the image-route gate reads. */
export interface AgentHandle {
  /** Agent options; the fallback route when no request header exists. */
  options?: ModelRoute
  /** Session handle; its request header wins over options. */
  session?: {
    /** @returns the routed request header, or undefined. */
    requestHeader?(): { config?: ModelRoute } | undefined
  }
}

/** Execution facts handed to a tool body by the tool registry. */
export interface ToolExecution {
  /** Caller-owned cancellation signal; tool bodies must observe it. */
  signal: AbortSignal
  /** The calling agent, absent for standalone programmatic calls. */
  agent?: AgentHandle
}

/** A model-facing content block produced by a result renderer. */
export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; attachment: ImageRef }

/** Canonical value returned by `raw_to_png`. */
export interface RawToPngValue {
  /** Process path of the source RAW file. */
  path: string
  /** Durable attachment holding the PNG preview. */
  image: ImageRef
  /** Which decoder produced the pixels and its source dimensions. */
  preview: {
    /** `embedded` reads the camera preview; `external` runs a configured decoder. */
    source: 'embedded' | 'external'
    /** Width of the decoded preview before downscaling. */
    width: number
    /** Height of the decoded preview before downscaling. */
    height: number
  }
}

/** Arguments accepted by `raw_to_png`. */
export interface RawToPngArguments {
  /** RAW file path resolved by `ctx.fs`. */
  file_path: string
  /** Optional long-edge pixel cap overriding the configured default. */
  max_edge?: number
}

/** One model-facing parameter declaration. */
export interface ParameterSpec {
  /** Primitive parameter type. */
  type: 'string' | 'number' | 'integer' | 'boolean'
  /** Model-facing description. */
  description?: string
  /** Marks the parameter as required. */
  required?: true
}

/** Tool definition accepted by `ctx.tools.register`. */
export interface ToolDefinition {
  /** Model-facing tool name. */
  name: string
  /** Model-facing description. */
  description: string
  /** Wire JSON Schema for the implicit parameter object. */
  parameters: Record<string, unknown>
  /** Canonical output declaration and renderers. */
  output: {
    /** Wire JSON Schema for the canonical value. */
    schema: Record<string, unknown>
    /**
     * Render the canonical value as model-facing content.
     * @param args - validated call arguments.
     * @param value - canonical value returned by `execute`.
     * @returns content blocks, including the image itself.
     */
    render(args: RawToPngArguments, value: RawToPngValue): ContentBlock[]
    /**
     * Persist non-model-facing display metadata.
     * @param args - validated call arguments.
     * @param value - canonical value returned by `execute`.
     * @returns JSON display metadata.
     */
    presentationMeta?(args: RawToPngArguments, value: RawToPngValue): Record<string, unknown>
  }
  /** Declares that concurrent calls cannot conflict. */
  isConcurrencySafe?: () => boolean
  /**
   * Convert one RAW file.
   * @param args - validated call arguments.
   * @param execution - caller-owned signal and agent facts.
   * @returns the canonical conversion value.
   */
  execute(args: RawToPngArguments, execution: ToolExecution): Promise<RawToPngValue>
}

/** The plugin context slice this bundle calls. */
export interface PluginContext {
  /** Filesystem backend mounted for the session. */
  fs: FsService
  /** Tool registry. */
  tools: {
    /**
     * Register one tool definition in the calling scope.
     * @param definition - tool definition.
     * @returns the disposer that unregisters the tool.
     */
    register(definition: ToolDefinition): () => void
  }
  /**
   * Resolve an optional service by name.
   * @param service - service name.
   * @returns the service, or undefined when it is not mounted.
   */
  get(service: string): unknown
  /**
   * Run a callback once the named services are present; the callback's
   * registrations are disposed with the dependency scope.
   * @param services - required service names.
   * @param callback - receives a context where every named service exists.
   */
  inject(services: readonly string[], callback: (ctx: PluginContext) => void): void
}

/** Configuration fields accepted from `cordis.yml`. */
export interface Raw2ImgConfigInput {
  /** Long-edge pixel cap before encoding; defaults to 2048. */
  maxEdge?: number
  /** Largest RAW file the bundle reads into memory; defaults to 128 MiB. */
  maxRawBytes?: number
  /** dcraw-compatible executable for RAWs without a JPEG preview; empty disables the tier. */
  externalCommand?: string
  /** Arguments passed before the RAW path; defaults to `['-c', '-w']`. */
  externalArgs?: readonly string[]
  /** Wall-clock deadline for one external decode; defaults to 120000 ms. */
  externalTimeoutMs?: number
}

/** Configuration after validation and defaults. */
export interface Raw2ImgConfig {
  /** Long-edge pixel cap before encoding. */
  maxEdge: number
  /** Largest RAW file the bundle reads into memory. */
  maxRawBytes: number
  /** dcraw-compatible executable, or the empty string to disable the tier. */
  externalCommand: string
  /** Arguments passed before the RAW path. */
  externalArgs: readonly string[]
  /** Wall-clock deadline for one external decode. */
  externalTimeoutMs: number
}
