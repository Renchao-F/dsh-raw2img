/**
 * Plugin configuration. Every deployment-varying choice is a validated Config
 * field; protocol constants (PNG, JPEG markers) stay in the decoders.
 * @module dsh-raw2img/config
 */

import z from '@deepseek-ai/schemastery'

/** Defaults shared by the schema and the standalone resolver. */
export const DEFAULT_CONFIG = Object.freeze({
  maxEdge: 2048,
  maxRawBytes: 128 * 1024 * 1024,
  externalCommand: '',
  externalArgs: Object.freeze(['-c', '-w']),
  externalTimeoutMs: 120_000,
})

/** Cordis row schema; the Loader validates `config` against it at activation. */
export const Config = z.object({
  maxEdge: z.number()
    .default(DEFAULT_CONFIG.maxEdge)
    .description('Long-edge pixel cap for the returned PNG preview, 64-8192.'),
  maxRawBytes: z.number()
    .default(DEFAULT_CONFIG.maxRawBytes)
    .description('Largest RAW file read into memory, 1 MiB-1 GiB. Larger files require externalCommand.'),
  externalCommand: z.string()
    .default(DEFAULT_CONFIG.externalCommand)
    .description('dcraw-compatible executable used when no embedded JPEG preview exists. Empty disables the tier.'),
  externalArgs: z.array(z.string())
    .default([...DEFAULT_CONFIG.externalArgs])
    .description('Arguments passed before the RAW path; they must make the decoder write PPM to stdout.'),
  externalTimeoutMs: z.number()
    .default(DEFAULT_CONFIG.externalTimeoutMs)
    .description('Wall-clock deadline for one external decode, 1000-600000 ms.'),
})

/**
 * Assert one bounded integer field.
 * @param {string} name - field name used in the message.
 * @param {number} value - candidate value.
 * @param {number} minimum - inclusive lower bound.
 * @param {number} maximum - inclusive upper bound.
 * @returns {void}
 * @throws {Error} when the value is not an integer inside the bounds.
 */
function assertBoundedInteger(name, value, minimum, maximum) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`raw2img: ${name} must be an integer between ${minimum} and ${maximum}, received ${String(value)}`)
  }
}

/**
 * Validate configuration and apply defaults. Misconfiguration fails at
 * activation instead of silently degrading to a different conversion.
 * @param {import('../types/plugin.js').Raw2ImgConfigInput | undefined} [config] - row config.
 * @returns {import('../types/plugin.js').Raw2ImgConfig} resolved configuration.
 * @throws {Error} when a field is outside its documented bounds.
 */
export function resolveConfig(config) {
  const input = config ?? {}
  const maxEdge = input.maxEdge ?? DEFAULT_CONFIG.maxEdge
  assertBoundedInteger('maxEdge', maxEdge, 64, 8192)
  const maxRawBytes = input.maxRawBytes ?? DEFAULT_CONFIG.maxRawBytes
  assertBoundedInteger('maxRawBytes', maxRawBytes, 1024 * 1024, 1024 * 1024 * 1024)
  const externalTimeoutMs = input.externalTimeoutMs ?? DEFAULT_CONFIG.externalTimeoutMs
  assertBoundedInteger('externalTimeoutMs', externalTimeoutMs, 1000, 600000)
  const externalCommand = (input.externalCommand ?? DEFAULT_CONFIG.externalCommand).trim()
  if (typeof externalCommand !== 'string') {
    throw new Error('raw2img: externalCommand must be a string')
  }
  const externalArgs = [...(input.externalArgs ?? DEFAULT_CONFIG.externalArgs)]
  if (!externalArgs.every((argument) => typeof argument === 'string')) {
    throw new Error('raw2img: externalArgs must be an array of strings')
  }
  return Object.freeze({ maxEdge, maxRawBytes, externalCommand, externalArgs, externalTimeoutMs })
}
