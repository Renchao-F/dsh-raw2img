/**
 * Minimal TIFF/EXIF structure reader used to locate a camera's embedded JPEG
 * preview. Only the tags needed to find preview bytes and orientation are read;
 * image decoding is out of scope.
 * @module dsh-raw2img/core/tiff
 */

/**
 * Byte size of each TIFF field type this reader handles.
 * @type {Readonly<Record<number, number>>}
 */
const TYPE_SIZES = Object.freeze({
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  6: 1,
  7: 1,
  8: 2,
  9: 4,
  10: 8,
  11: 4,
  12: 8,
  13: 4,
})

/** Tag ids this reader interprets. */
const TAG = Object.freeze({
  IMAGE_WIDTH: 0x0100,
  IMAGE_HEIGHT: 0x0101,
  COMPRESSION: 0x0103,
  STRIP_OFFSETS: 0x0111,
  ORIENTATION: 0x0112,
  STRIP_BYTE_COUNTS: 0x0117,
  SUB_IFDS: 0x014a,
  JPEG_INTERCHANGE_FORMAT: 0x0201,
  JPEG_INTERCHANGE_FORMAT_LENGTH: 0x0202,
  EXIF_IFD: 0x8769,
})

/**
 * @typedef {{ tag: number, type: number, count: number, values: number[] }} TiffEntry
 * @typedef {{ offset: number, entries: Map<number, TiffEntry> }} TiffIfd
 * @typedef {{ littleEndian: boolean, ifds: TiffIfd[] }} TiffDocument
 * @typedef {{ offset: number, length: number, source: 'jpeg-interchange' | 'strip' }} JpegCandidate
 */

/**
 * Read one scalar field value.
 * @param {DataView} view - view over the TIFF bytes.
 * @param {number} offset - byte offset of the value.
 * @param {number} type - TIFF field type.
 * @param {boolean} littleEndian - byte order.
 * @returns {number | undefined} the value, or undefined for unsupported types.
 */
function readScalar(view, offset, type, littleEndian) {
  switch (type) {
    case 1: return view.getUint8(offset)
    case 3: return view.getUint16(offset, littleEndian)
    case 4: return view.getUint32(offset, littleEndian)
    case 6: return view.getInt8(offset)
    case 8: return view.getInt16(offset, littleEndian)
    case 9: return view.getInt32(offset, littleEndian)
    case 13: return view.getUint32(offset, littleEndian)
    default: return undefined
  }
}

/**
 * Read every value of one IFD entry, following out-of-line storage.
 * @param {DataView} view - view over the TIFF bytes.
 * @param {number} entryOffset - byte offset of the 12-byte entry.
 * @param {number} type - TIFF field type.
 * @param {number} count - value count.
 * @param {boolean} littleEndian - byte order.
 * @returns {number[]} the values; empty when the storage is out of bounds or unsupported.
 */
function readValues(view, entryOffset, type, count, littleEndian) {
  const size = TYPE_SIZES[type]
  if (size === undefined || count < 1 || count > 4096) return []
  const total = size * count
  const base = total <= 4 ? entryOffset + 8 : view.getUint32(entryOffset + 8, littleEndian)
  if (base < 0 || base + total > view.byteLength) return []
  const values = []
  for (let index = 0; index < count; index += 1) {
    const value = readScalar(view, base + index * size, type, littleEndian)
    if (value === undefined) return []
    values.push(value)
  }
  return values
}

/**
 * Read one IFD at an offset.
 * @param {DataView} view - view over the TIFF bytes.
 * @param {number} offset - byte offset of the IFD.
 * @param {boolean} littleEndian - byte order.
 * @returns {{ offset: number, entries: Map<number, TiffEntry>, next: number } | undefined} the IFD, or undefined when unreadable.
 */
function readIfd(view, offset, littleEndian) {
  if (offset < 8 || offset + 2 > view.byteLength) return undefined
  const count = view.getUint16(offset, littleEndian)
  if (count < 1 || count > 4096) return undefined
  const end = offset + 2 + count * 12 + 4
  if (end > view.byteLength) return undefined
  /** @type {Map<number, TiffEntry>} */
  const entries = new Map()
  for (let index = 0; index < count; index += 1) {
    const entryOffset = offset + 2 + index * 12
    const tag = view.getUint16(entryOffset, littleEndian)
    const type = view.getUint16(entryOffset + 2, littleEndian)
    const valueCount = view.getUint32(entryOffset + 4, littleEndian)
    const values = readValues(view, entryOffset, type, valueCount, littleEndian)
    if (values.length > 0) entries.set(tag, { tag, type, count: valueCount, values })
  }
  return { offset, entries, next: view.getUint32(end - 4, littleEndian) }
}

/**
 * Parse the TIFF header and walk every reachable IFD, including SubIFDs and
 * the Exif IFD.
 * @param {Uint8Array} bytes - TIFF bytes starting at the header.
 * @returns {TiffDocument | undefined} the document, or undefined when the bytes are not a TIFF header.
 */
export function parseTiff(bytes) {
  if (bytes.length < 8) return undefined
  const littleEndian = bytes[0] === 0x49 && bytes[1] === 0x49
  const bigEndian = bytes[0] === 0x4d && bytes[1] === 0x4d
  if (!littleEndian && !bigEndian) return undefined
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint16(2, littleEndian) !== 42) return undefined

  /** @type {TiffIfd[]} */
  const ifds = []
  /** @type {number[]} */
  const queue = [view.getUint32(4, littleEndian)]
  const seen = new Set()
  while (queue.length > 0 && ifds.length < 32) {
    const offset = queue.shift()
    if (offset === undefined || seen.has(offset)) continue
    seen.add(offset)
    const ifd = readIfd(view, offset, littleEndian)
    if (ifd === undefined) continue
    ifds.push({ offset: ifd.offset, entries: ifd.entries })
    if (ifd.next !== 0) queue.push(ifd.next)
    const subIfds = ifd.entries.get(TAG.SUB_IFDS)
    if (subIfds !== undefined) {
      for (const value of subIfds.values) if (value !== 0) queue.push(value)
    }
    const exifIfd = ifd.entries.get(TAG.EXIF_IFD)
    if (exifIfd !== undefined && exifIfd.values[0] !== undefined && exifIfd.values[0] !== 0) {
      queue.push(exifIfd.values[0])
    }
  }
  return { littleEndian, ifds }
}

/**
 * The first value of one IFD entry.
 * @param {TiffIfd} ifd - IFD to inspect.
 * @param {number} tag - tag id.
 * @returns {number | undefined} the first value.
 */
function firstValue(ifd, tag) {
  return ifd.entries.get(tag)?.values[0]
}

/**
 * Collect JPEG preview candidates declared by TIFF tags.
 * @param {Uint8Array} bytes - complete file bytes.
 * @returns {JpegCandidate[]} candidates whose bytes start with a JPEG SOI marker.
 */
export function tiffJpegCandidates(bytes) {
  const document = parseTiff(bytes)
  if (document === undefined) return []
  /** @type {JpegCandidate[]} */
  const candidates = []
  const seen = new Set()
  for (const ifd of document.ifds) {
    const jpegOffset = firstValue(ifd, TAG.JPEG_INTERCHANGE_FORMAT)
    const jpegLength = firstValue(ifd, TAG.JPEG_INTERCHANGE_FORMAT_LENGTH)
    if (jpegOffset !== undefined && jpegLength !== undefined) {
      pushCandidate(bytes, candidates, seen, jpegOffset, jpegLength, 'jpeg-interchange')
    }
    const stripOffset = firstValue(ifd, TAG.STRIP_OFFSETS)
    const stripLength = firstValue(ifd, TAG.STRIP_BYTE_COUNTS)
    const compression = firstValue(ifd, TAG.COMPRESSION)
    if (stripOffset !== undefined && stripLength !== undefined && (compression === 6 || compression === 7)) {
      pushCandidate(bytes, candidates, seen, stripOffset, stripLength, 'strip')
    }
  }
  return candidates
}

/**
 * Append one bounds-checked candidate.
 * @param {Uint8Array} bytes - complete file bytes.
 * @param {JpegCandidate[]} candidates - destination list.
 * @param {Set<string>} seen - dedupe keys.
 * @param {number} offset - candidate byte offset.
 * @param {number} length - candidate byte length.
 * @param {'jpeg-interchange' | 'strip'} source - declaring tag family.
 * @returns {void}
 */
function pushCandidate(bytes, candidates, seen, offset, length, source) {
  if (!Number.isInteger(offset) || !Number.isInteger(length)) return
  if (offset < 8 || length < 1024) return
  if (offset + length > bytes.length) return
  if (bytes[offset] !== 0xff || bytes[offset + 1] !== 0xd8) return
  const key = `${offset}:${length}`
  if (seen.has(key)) return
  seen.add(key)
  candidates.push({ offset, length, source })
}

/**
 * Read the EXIF orientation declared by a parsed TIFF document.
 * @param {TiffDocument} document - parsed TIFF structure.
 * @returns {number} orientation 1-8, or 1 when undeclared or out of range.
 */
export function tiffOrientation(document) {
  for (const ifd of document.ifds) {
    const value = firstValue(ifd, TAG.ORIENTATION)
    if (value !== undefined && value >= 1 && value <= 8) return value
  }
  return 1
}

/**
 * Read an image's declared dimensions from its IFD0 entries.
 * @param {TiffDocument} document - parsed TIFF structure.
 * @returns {{ width: number, height: number } | undefined} declared dimensions.
 */
export function tiffDimensions(document) {
  for (const ifd of document.ifds) {
    const width = firstValue(ifd, TAG.IMAGE_WIDTH)
    const height = firstValue(ifd, TAG.IMAGE_HEIGHT)
    if (width !== undefined && height !== undefined && width > 0 && height > 0) return { width, height }
  }
  return undefined
}
