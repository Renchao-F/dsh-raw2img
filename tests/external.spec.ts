import { describe, expect, it } from 'vitest'
import { runExternalDecoder } from '../src/core/external.js'
import { Raw2ImgError } from '../src/core/errors.js'

/**
 * Capture the error a promise rejects with.
 * @param promise - promise under test.
 * @returns the rejection value.
 */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  return undefined
}

/**
 * Run one fake decoder script through the current Node executable.
 * @param script - script passed to `node -e`.
 * @param timeoutMs - deadline for the run.
 * @param signal - caller signal.
 * @returns the decoder stdout.
 */
function run(script: string, timeoutMs = 10_000, signal = new AbortController().signal): Promise<Uint8Array> {
  return runExternalDecoder({
    command: process.execPath,
    args: ['-e', script],
    filePath: 'ignored.CR2',
    timeoutMs,
    signal,
  })
}

describe('runExternalDecoder', () => {
  it('returns stdout from a successful run', async () => {
    const output = await run('process.stdout.write(Buffer.from([80,54,10]))')
    expect(Array.from(output)).toEqual([80, 54, 10])
  })

  it('reports a non-zero exit code with the stderr tail', async () => {
    const error = await rejection(run('console.error("bad raw file"); process.exit(3)'))
    expect(error).toBeInstanceOf(Raw2ImgError)
    expect((error as Raw2ImgError).code).toBe('RAW_EXTERNAL_BACKEND_FAILED')
    expect((error as Raw2ImgError).message).toContain('exited with code 3')
    expect((error as Raw2ImgError).message).toContain('bad raw file')
  })

  it('reports an executable that cannot start', async () => {
    const error = await rejection(runExternalDecoder({
      command: 'definitely-not-a-real-decoder-xyz',
      args: [],
      filePath: 'a.CR2',
      timeoutMs: 1000,
      signal: new AbortController().signal,
    }))
    expect((error as Raw2ImgError).code).toBe('RAW_EXTERNAL_BACKEND_FAILED')
    expect((error as Raw2ImgError).message).toContain('could not be started')
  })

  it('reports empty output', async () => {
    const error = await rejection(run('process.exit(0)'))
    expect((error as Raw2ImgError).message).toContain('wrote no output')
  })

  it('enforces the deadline', async () => {
    const error = await rejection(run('setTimeout(() => {}, 5000)', 400))
    expect((error as Raw2ImgError).code).toBe('RAW_EXTERNAL_BACKEND_FAILED')
    expect((error as Raw2ImgError).message).toContain('timed out')
  })

  it('refuses an already-aborted call', async () => {
    const controller = new AbortController()
    controller.abort()
    const error = await rejection(runExternalDecoder({
      command: process.execPath,
      args: ['-e', ''],
      filePath: 'a.CR2',
      timeoutMs: 1000,
      signal: controller.signal,
    }))
    expect((error as Raw2ImgError).message).toContain('cancelled')
  })
})
