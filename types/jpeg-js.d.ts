declare module 'jpeg-js' {
  /** Decoded raster returned by `decode`. */
  export interface DecodedJpeg {
    /** Width in pixels. */
    width: number
    /** Height in pixels. */
    height: number
    /** RGBA bytes when `formatAsRGBA` is set. */
    data: Uint8Array
  }

  /** Options accepted by `decode`. */
  export interface DecodeOptions {
    /** Use typed arrays instead of Buffers. */
    useTArray?: boolean
    /** Return RGBA instead of RGB. */
    formatAsRGBA?: boolean
    /** Tolerate minor stream defects. */
    tolerantDecoding?: boolean
    /** Refuse rasters above this many megapixels. */
    maxResolutionInMP?: number
    /** Refuse allocations above this many MiB. */
    maxMemoryUsageInMB?: number
  }

  /**
   * Decode one complete JPEG stream.
   * @param data - complete JPEG bytes.
   * @param options - decode options.
   * @returns the decoded raster.
   */
  export function decode(data: Uint8Array, options?: DecodeOptions): DecodedJpeg

  /**
   * Encode RGBA pixels as a JPEG stream.
   * @param image - RGBA raster.
   * @param quality - encoder quality, 1-100.
   * @returns the encoded stream.
   */
  export function encode(
    image: { width: number; height: number; data: Uint8Array },
    quality?: number,
  ): { width: number; height: number; data: Uint8Array }
}
