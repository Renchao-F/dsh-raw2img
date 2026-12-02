/**
 * Pixel transforms: EXIF orientation and area-average downscaling. Both work on
 * straight 8-bit RGBA buffers so the encoder never sees camera-specific layouts.
 * @module dsh-raw2img/core/transform
 */

/**
 * @typedef {{ data: Uint8Array, width: number, height: number }} RgbaImage
 */

/**
 * Destination size after limiting the long edge.
 * @param {number} width - source width in pixels.
 * @param {number} height - source height in pixels.
 * @param {number} maxEdge - long-edge cap in pixels.
 * @returns {{ width: number, height: number }} target size, never larger than the source.
 */
export function fitWithin(width, height, maxEdge) {
  const longEdge = Math.max(width, height)
  if (longEdge <= maxEdge) return { width, height }
  const scale = maxEdge / longEdge
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/**
 * Copy one pixel with the source coordinate mapping of an EXIF orientation.
 * @param {Uint8Array} source - source RGBA bytes.
 * @param {Uint8Array} target - destination RGBA bytes.
 * @param {number} sourceWidth - source width.
 * @param {number} sourceHeight - source height.
 * @param {number} targetWidth - destination width.
 * @param {number} x - destination x.
 * @param {number} y - destination y.
 * @param {number} orientation - EXIF orientation 1-8.
 * @returns {void}
 */
function copyOriented(source, target, sourceWidth, sourceHeight, targetWidth, x, y, orientation) {
  let sourceX
  let sourceY
  switch (orientation) {
    case 2: sourceX = sourceWidth - 1 - x; sourceY = y; break
    case 3: sourceX = sourceWidth - 1 - x; sourceY = sourceHeight - 1 - y; break
    case 4: sourceX = x; sourceY = sourceHeight - 1 - y; break
    case 5: sourceX = y; sourceY = x; break
    case 6: sourceX = y; sourceY = sourceHeight - 1 - x; break
    case 7: sourceX = sourceWidth - 1 - y; sourceY = sourceHeight - 1 - x; break
    case 8: sourceX = sourceWidth - 1 - y; sourceY = x; break
    default: sourceX = x; sourceY = y; break
  }
  const sourceIndex = (sourceY * sourceWidth + sourceX) * 4
  const targetIndex = (y * targetWidth + x) * 4
  target[targetIndex] = source[sourceIndex]
  target[targetIndex + 1] = source[sourceIndex + 1]
  target[targetIndex + 2] = source[sourceIndex + 2]
  target[targetIndex + 3] = source[sourceIndex + 3]
}

/**
 * Apply an EXIF orientation to an RGBA buffer.
 * @param {RgbaImage} image - source image.
 * @param {number} orientation - EXIF orientation 1-8.
 * @returns {RgbaImage} the oriented image; the input when orientation is 1 or unknown.
 */
export function applyOrientation(image, orientation) {
  if (orientation < 2 || orientation > 8) return image
  const swapsAxes = orientation >= 5
  const width = swapsAxes ? image.height : image.width
  const height = swapsAxes ? image.width : image.height
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      copyOriented(image.data, data, image.width, image.height, width, x, y, orientation)
    }
  }
  return { data, width, height }
}

/**
 * Downscale an RGBA buffer with an area-average box filter.
 * @param {RgbaImage} image - source image.
 * @param {number} targetWidth - destination width.
 * @param {number} targetHeight - destination height.
 * @returns {RgbaImage} the resized image; the input when the size is unchanged.
 */
export function resizeRgba(image, targetWidth, targetHeight) {
  if (targetWidth === image.width && targetHeight === image.height) return image
  const { data, width, height } = image
  const output = new Uint8Array(targetWidth * targetHeight * 4)
  const x0 = new Int32Array(targetWidth)
  const x1 = new Int32Array(targetWidth)
  for (let x = 0; x < targetWidth; x += 1) {
    x0[x] = Math.floor((x * width) / targetWidth)
    x1[x] = Math.max(x0[x] + 1, Math.floor(((x + 1) * width) / targetWidth))
  }
  const y0 = new Int32Array(targetHeight)
  const y1 = new Int32Array(targetHeight)
  for (let y = 0; y < targetHeight; y += 1) {
    y0[y] = Math.floor((y * height) / targetHeight)
    y1[y] = Math.max(y0[y] + 1, Math.floor(((y + 1) * height) / targetHeight))
  }
  for (let y = 0; y < targetHeight; y += 1) {
    for (let x = 0; x < targetWidth; x += 1) {
      let red = 0
      let green = 0
      let blue = 0
      let alpha = 0
      let count = 0
      for (let sourceY = y0[y]; sourceY < y1[y]; sourceY += 1) {
        for (let sourceX = x0[x]; sourceX < x1[x]; sourceX += 1) {
          const index = (sourceY * width + sourceX) * 4
          red += data[index]
          green += data[index + 1]
          blue += data[index + 2]
          alpha += data[index + 3]
          count += 1
        }
      }
      const targetIndex = (y * targetWidth + x) * 4
      output[targetIndex] = Math.round(red / count)
      output[targetIndex + 1] = Math.round(green / count)
      output[targetIndex + 2] = Math.round(blue / count)
      output[targetIndex + 3] = Math.round(alpha / count)
    }
  }
  return { data: output, width: targetWidth, height: targetHeight }
}
