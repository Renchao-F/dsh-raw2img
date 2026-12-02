/**
 * Developer smoke test: decode one real RAW file without DSH and write the PNG
 * next to it. This is the only path that touches camera files; CI uses
 * synthetic fixtures instead.
 * @module dsh-raw2img/scripts/smoke
 */

import { readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { decodeRawPreview } from '../src/core/decode.js'
import { encodePng } from '../src/core/png.js'

/**
 * Decode one file and report what the plugin would return.
 * @returns process exit code.
 */
async function main(): Promise<number> {
  const [input, output] = process.argv.slice(2)
  if (input === undefined) {
    console.error('usage: npm run smoke -- <raw-file> [output.png]')
    return 2
  }
  const target = output ?? join(dirname(input), `${basename(input)}.preview.png`)
  const bytes = await readFile(input)
  const decoded = decodeRawPreview(bytes, { maxEdge: 2048 })
  const png = encodePng(decoded.image)
  await writeFile(target, png)
  console.log(JSON.stringify({
    input,
    output: target,
    source: decoded.source,
    sourceWidth: decoded.sourceWidth,
    sourceHeight: decoded.sourceHeight,
    width: decoded.image.width,
    height: decoded.image.height,
    bytes: png.length,
  }, null, 2))
  return 0
}

process.exitCode = await main()
