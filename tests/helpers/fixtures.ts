import { encode as encodeJpeg } from 'jpeg-js'

/** Straight RGBA raster used to build fixtures. */
export interface Rgba {
  width: number
  height: number
  data: Uint8Array
}

/**
 * Build a deterministic checkerboard raster.
 * @param width - raster width.
 * @param height - raster height.
 * @returns RGBA pixels with saturated colors.
 */
export function checkerRgba(width: number, height: number): Rgba {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4
      data[index] = (x * 37) % 256
      data[index + 1] = (y * 53) % 256
      data[index + 2] = (x * y * 7) % 256
      data[index + 3] = 255
    }
  }
  return { width, height, data }
}

/**
 * Encode a fixture JPEG with the same pure-JS encoder the bundle decodes.
 * @param width - raster width.
 * @param height - raster height.
 * @returns complete JPEG bytes.
 */
export function makeJpeg(width = 64, height = 48): Uint8Array {
  const raster = checkerRgba(width, height)
  return new Uint8Array(encodeJpeg(raster, 90).data)
}

/**
 * Wrap a JPEG in a TIFF document that declares it through the JPEGInterchange tags.
 * @param jpeg - complete JPEG bytes.
 * @returns TIFF bytes whose IFD0 points at `jpeg`.
 */
export function makeTiffWithPreview(jpeg: Uint8Array): Uint8Array {
  const ifdOffset = 8
  const entryCount = 2
  const dataOffset = ifdOffset + 2 + entryCount * 12 + 4
  const bytes = new Uint8Array(dataOffset + jpeg.length)
  const view = new DataView(bytes.buffer)
  bytes[0] = 0x49
  bytes[1] = 0x49
  view.setUint16(2, 42, true)
  view.setUint32(4, ifdOffset, true)
  view.setUint16(ifdOffset, entryCount, true)
  let entry = ifdOffset + 2
  view.setUint16(entry, 0x0201, true)
  view.setUint16(entry + 2, 4, true)
  view.setUint32(entry + 4, 1, true)
  view.setUint32(entry + 8, dataOffset, true)
  entry += 12
  view.setUint16(entry, 0x0202, true)
  view.setUint16(entry + 2, 4, true)
  view.setUint32(entry + 4, 1, true)
  view.setUint32(entry + 8, jpeg.length, true)
  entry += 12
  view.setUint32(entry, 0, true)
  bytes.set(jpeg, dataOffset)
  return bytes
}

/**
 * Insert an EXIF APP1 segment carrying an orientation tag after a JPEG SOI.
 * @param jpeg - complete JPEG bytes.
 * @param orientation - EXIF orientation 1-8.
 * @returns JPEG bytes whose first APP1 segment declares `orientation`.
 */
export function withExifOrientation(jpeg: Uint8Array, orientation: number): Uint8Array {
  const tiff = new Uint8Array(26)
  const view = new DataView(tiff.buffer)
  tiff[0] = 0x49
  tiff[1] = 0x49
  view.setUint16(2, 42, true)
  view.setUint32(4, 8, true)
  view.setUint16(8, 1, true)
  view.setUint16(10, 0x0112, true)
  view.setUint16(12, 3, true)
  view.setUint32(14, 1, true)
  view.setUint16(18, orientation, true)
  view.setUint32(22, 0, true)

  const payload = new Uint8Array(6 + tiff.length)
  payload.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00])
  payload.set(tiff, 6)
  const app1 = new Uint8Array(4 + payload.length)
  app1[0] = 0xff
  app1[1] = 0xe1
  const length = payload.length + 2
  app1[2] = length >> 8
  app1[3] = length & 0xff
  app1.set(payload, 4)

  const output = new Uint8Array(2 + app1.length + jpeg.length - 2)
  output.set(jpeg.subarray(0, 2), 0)
  output.set(app1, 2)
  output.set(jpeg.subarray(2), 2 + app1.length)
  return output
}

/**
 * Build a binary PPM raster with one red, one green, one blue, one white pixel.
 * @returns a 2x2 P6 stream.
 */
export function makePpm(): Uint8Array {
  const header = new TextEncoder().encode('P6\n2 2\n255\n')
  const pixels = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255])
  const output = new Uint8Array(header.length + pixels.length)
  output.set(header)
  output.set(pixels, header.length)
  return output
}
