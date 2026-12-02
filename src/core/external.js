/**
 * Optional external decoder tier. A configured dcraw-compatible executable
 * converts RAWs whose preview cannot be read; the bundle only consumes its
 * stdout, so no native binding is linked into the Harness process.
 * @module dsh-raw2img/core/external
 */

import { spawn } from 'node:child_process'
import { Raw2ImgError } from './errors.js'

/** Largest stderr tail quoted in a failure message. */
const STDERR_LIMIT = 8 * 1024

/** Largest stdout payload accepted from one decoder run. */
const STDOUT_LIMIT = 256 * 1024 * 1024

/**
 * @typedef {{ command: string, args: readonly string[], filePath: string, timeoutMs: number, signal: AbortSignal, maxOutputBytes?: number }} ExternalDecodeInput
 */

/**
 * Run a dcraw-compatible decoder and return its stdout.
 * @param {ExternalDecodeInput} input - command, arguments, input path, and limits.
 * @returns {Promise<Uint8Array>} decoder stdout.
 */
export function runExternalDecoder(input) {
  const outputLimit = input.maxOutputBytes ?? STDOUT_LIMIT
  return new Promise((resolve, reject) => {
    if (input.signal.aborted) {
      reject(new Raw2ImgError('the conversion was cancelled before the external decoder started', 'RAW_EXTERNAL_BACKEND_FAILED'))
      return
    }
    const controller = new AbortController()
    /** @type {Uint8Array[]} */
    const stdout = []
    let stdoutBytes = 0
    let stderr = ''
    let settled = false
    let overflowed = false
    let timedOut = false

    const cleanup = () => {
      clearTimeout(timer)
      input.signal.removeEventListener('abort', onCallerAbort)
    }
    /**
     * @param {Error} error - failure to reject with.
     * @returns {void}
     */
    const fail = (error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    const succeed = () => {
      if (settled) return
      settled = true
      cleanup()
      if (stdoutBytes === 0) {
        reject(new Raw2ImgError(
          `external decoder "${input.command}" wrote no output; configure it to write PPM to stdout (dcraw: -c -w)`,
          'RAW_EXTERNAL_BACKEND_FAILED',
        ))
        return
      }
      const combined = new Uint8Array(stdoutBytes)
      let offset = 0
      for (const chunk of stdout) {
        combined.set(chunk, offset)
        offset += chunk.length
      }
      resolve(combined)
    }
    const onCallerAbort = () => {
      controller.abort(input.signal.reason)
    }
    input.signal.addEventListener('abort', onCallerAbort, { once: true })
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort(new Error('external decoder timed out'))
    }, input.timeoutMs)

    const child = spawn(input.command, [...input.args, input.filePath], {
      signal: controller.signal,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout?.on('data', (chunk) => {
      const bytes = /** @type {Buffer} */ (chunk)
      stdoutBytes += bytes.length
      if (stdoutBytes > outputLimit) {
        overflowed = true
        controller.abort(new Error('external decoder output exceeded the limit'))
        return
      }
      stdout.push(new Uint8Array(bytes))
    })
    child.stderr?.on('data', (chunk) => {
      const text = String(chunk)
      stderr = (stderr + text).slice(-STDERR_LIMIT)
    })
    child.on('error', (error) => {
      if (timedOut) {
        fail(new Raw2ImgError(
          `external decoder "${input.command}" timed out after ${input.timeoutMs} ms`,
          'RAW_EXTERNAL_BACKEND_FAILED',
          { cause: error },
        ))
        return
      }
      if (overflowed) {
        fail(new Raw2ImgError(
          `external decoder "${input.command}" produced more than ${outputLimit} bytes`,
          'RAW_EXTERNAL_BACKEND_FAILED',
          { cause: error },
        ))
        return
      }
      fail(new Raw2ImgError(
        `external decoder "${input.command}" could not be started: ${error.message}`,
        'RAW_EXTERNAL_BACKEND_FAILED',
        { cause: error },
      ))
    })
    child.on('close', (code) => {
      if (timedOut) {
        fail(new Raw2ImgError(
          `external decoder "${input.command}" timed out after ${input.timeoutMs} ms`,
          'RAW_EXTERNAL_BACKEND_FAILED',
        ))
        return
      }
      if (code !== 0) {
        const detail = stderr.trim() === '' ? 'no diagnostic on stderr' : stderr.trim()
        fail(new Raw2ImgError(
          `external decoder "${input.command}" exited with code ${code}: ${detail}`,
          'RAW_EXTERNAL_BACKEND_FAILED',
        ))
        return
      }
      succeed()
    })
  })
}
