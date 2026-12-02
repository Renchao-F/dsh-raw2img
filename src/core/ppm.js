/**
 * Binary PPM/PGM reader for the optional external decoder tier. `dcraw -c`
 * writes a PPM stream to stdout, so one small parser replaces a demosaic
 * dependency.
 * @module dsh-raw2img/core/ppm
 */

/**
 * @typedef {{ data: Uint8Array, width: number, height: number }} RgbaImage
 */

/**
 * Whether a byte is PPM header whitespace.
 * @param {number} byte - byte value.
 * @returns {boolean} whether the byte separates header tokens.
 */
function isSpace(byte) {
  return byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d || byte === 0x0b || byte === 0x0c
}

/**
 * Read the next header token, skipping whitespace and `#` comments.
 * @param {Uint8Array} bytes - file bytes.
 * @param {{ position: number }} cursor - shared read cursor.
 * @returns {string | undefined} the token, or undefined at end of input.
 */
function nextToken(bytes, cursor) {
  while (cursor.position < bytes.length) {
    const byte = bytes[cursor.position]
    if (isSpace(byte)) {
      cursor.position += 1
      continue
    }
    if (byte === 0x23) {
      while (cursor.position < bytes.length && bytes[cursor.position] !== 0x0a) cursor.position += 1
      continue
    }
    break
  }
  const start = cursor.position
  while (cursor.position < bytes.length && !isSpace(bytes[cursor.position])) cursor.position += 1
  if (cursor.position === start) return undefined
  return Buffer.from(bytes.subarray(start, cursor.position)).toString('ascii')
}

/**
 * Parse a binary PPM (`P6`) or PGM (`P5`) stream into RGBA pixels.
 * @param {Uint8Array} bytes - complete PPM stream.
 * @returns {RgbaImage} decoded image.
 * @throws {RangeError} when the header is malformed, the maximum value is unsupported, or the pixel data is truncated.
 */
export function parsePpm(bytes) {
  const cursor = { position: 0 }
  const magic = nextToken(bytes, cursor)
  if (magic !== 'P6' && magic !== 'P5') throw new RangeError('not a binary PPM (P6) or PGM (P5) stream')
  const width = Number(nextToken(bytes, cursor))
  const height = Number(nextToken(bytes, cursor))
  const maxValue = Number(nextToken(bytes, cursor))
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError('invalid PPM raster size')
  }
  if (!Number.isInteger(maxValue) || maxValue < 1 || maxValue > 65535) {
    throw new RangeError('invalid PPM maximum value')
  }
  if (cursor.position >= bytes.length) throw new RangeError('truncated PPM header')
  cursor.position += 1
  if (bytes[cursor.position - 1] === 0x0d && bytes[cursor.position] === 0x0a) cursor.position += 1

  const channels = magic === 'P6' ? 3 : 1
  const sampleBytes = maxValue > 255 ? 2 : 1
  const pixelCount = width * height
  const required = pixelCount * channels * sampleBytes
  if (bytes.length - cursor.position < required) throw new RangeError('truncated PPM pixel data')

  const data = new Uint8Array(pixelCount * 4)
  let source = cursor.position
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const target = pixel * 4
    if (channels === 1) {
      const value = readSample(bytes, source, sampleBytes, maxValue)
      source += sampleBytes
      data[target] = value
      data[target + 1] = value
      data[target + 2] = value
      data[target + 3] = 255
      continue
    }
    data[target] = readSample(bytes, source, sampleBytes, maxValue)
    data[target + 1] = readSample(bytes, source + sampleBytes, sampleBytes, maxValue)
    data[target + 2] = readSample(bytes, source + sampleBytes * 2, sampleBytes, maxValue)
    data[target + 3] = 255
    source += sampleBytes * 3
  }
  return { data, width, height }
}

/**
 * Read and scale one PPM sample to 8 bits.
 * @param {Uint8Array} bytes - stream bytes.
 * @param {number} offset - sample offset.
 * @param {number} sampleBytes - 1 or 2 bytes per sample.
 * @param {number} maxValue - declared maximum sample value.
 * @returns {number} the scaled 8-bit sample.
 */
function readSample(bytes, offset, sampleBytes, maxValue) {
  const value = sampleBytes === 2 ? (bytes[offset] << 8) | bytes[offset + 1] : bytes[offset]
  return Math.round((value * 255) / maxValue)
}
