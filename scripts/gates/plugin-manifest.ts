/**
 * Gate: the bundle manifest, patch, exports, and runtime dependencies stay
 * installable without a build step or a native addon.
 * @module dsh-raw2img/scripts/gates/plugin-manifest
 */

import { spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { parse as parseYaml } from 'yaml'
import type { Gate } from '../run-gates.ts'
import { at, fail, pathExists, readJson, readText } from './shared.ts'

/** Packages a bundle may depend on at runtime: pure JavaScript only. */
export const RUNTIME_DEPENDENCY_ALLOWLIST = ['fast-png', 'jpeg-js'] as const

/** Runtime files the package must publish. */
const REQUIRED_FILES = ['src', 'cordis.patch.yml', 'icon.svg', 'README.md', 'locale/*.json']

/** Largest accepted icon, matching the Plugin Manager limit. */
const ICON_LIMIT = 256 * 1024

/** The fields this gate reads from package.json. */
interface PackageManifest {
  name?: unknown
  version?: unknown
  type?: unknown
  exports?: unknown
  files?: unknown
  dsh?: unknown
  dependencies?: unknown
  peerDependencies?: unknown
}

/**
 * Read one export target, unwrapping the conditional-object form.
 * @param exports - the manifest's `exports` field.
 * @param key - export subpath.
 * @returns the target string, or undefined.
 */
function exportTarget(exports: unknown, key: string): string | undefined {
  if (typeof exports !== 'object' || exports === null) return undefined
  const value = (exports as Record<string, unknown>)[key]
  if (typeof value === 'string') return value
  if (typeof value === 'object' && value !== null) {
    const target = (value as Record<string, unknown>).default
    return typeof target === 'string' ? target : undefined
  }
  return undefined
}

/**
 * Run the manifest gate.
 * @returns nothing; throws listing every manifest problem.
 */
function run(): void {
  const manifest = readJson('package.json') as PackageManifest
  const problems: string[] = []
  if (typeof manifest.name !== 'string' || manifest.name.length === 0) problems.push('package.json name is missing')
  if (typeof manifest.version !== 'string') problems.push('package.json version is missing')
  if (manifest.type !== 'module') problems.push('package.json must set "type": "module"')

  const rootExport = exportTarget(manifest.exports, '.')
  if (rootExport === undefined) {
    problems.push('package.json exports is missing "."')
  } else if (!pathExists(rootExport)) {
    problems.push(`package.json exports "." points at missing file ${rootExport}`)
  }
  const localeExport = exportTarget(manifest.exports, './locale/*.json')
  if (localeExport === undefined) problems.push('package.json exports is missing "./locale/*.json"')
  const iconExport = exportTarget(manifest.exports, './icon')
  if (iconExport === undefined) {
    problems.push('package.json exports is missing "./icon"')
  }

  const files = Array.isArray(manifest.files) ? manifest.files : []
  for (const required of REQUIRED_FILES) {
    if (!files.includes(required)) problems.push(`package.json files is missing "${required}"`)
  }

  const dsh = manifest.dsh as { bundle?: { patch?: unknown }, client?: { platform?: unknown } } | undefined
  const patch = dsh?.bundle?.patch
  if (typeof patch !== 'string') {
    problems.push('package.json dsh.bundle.patch is missing')
  } else if (!pathExists(patch)) {
    problems.push(`dsh.bundle.patch points at missing file ${patch}`)
  } else {
    const parsed = parseYaml(readText(patch)) as unknown
    if (!Array.isArray(parsed) || parsed.length === 0) {
      problems.push(`${patch} must hold a non-empty YAML sequence`)
    } else {
      const rows = (parsed[0] as { insert?: unknown }).insert
      if (!Array.isArray(rows) || rows.length === 0) {
        problems.push(`${patch} must insert at least one plugin row`)
      } else {
        const row = rows[0] as { id?: unknown, name?: unknown }
        if (typeof row.id !== 'string' || row.id.length === 0) problems.push(`${patch} row is missing an id`)
        if (row.name !== manifest.name) problems.push(`${patch} row name "${String(row.name)}" must equal the package name`)
      }
    }
  }

  const client = dsh?.client
  if (client !== undefined) {
    if (typeof client !== 'object' || client === null) {
      problems.push('dsh.client must be an object')
    } else if (client.platform !== 'web') {
      problems.push('dsh.client.platform must be "web"')
    }
    const clientExport = exportTarget(manifest.exports, './client')
    if (clientExport === undefined) {
      problems.push('package.json exports is missing "./client"')
    } else if (!pathExists(clientExport)) {
      problems.push(`package.json exports "./client" points at missing file ${clientExport}`)
    } else {
      if (!files.includes('client.js')) problems.push('package.json files is missing "client.js"')
      const clientText = readText(clientExport)
      if (!clientText.includes('__ModuleLoader__.load')) {
        problems.push(`${clientExport} must register through window.__ModuleLoader__.load`)
      }
      if (!clientText.includes("key: 'raw_to_png'")) {
        problems.push(`${clientExport} must key tool.call.toolview by raw_to_png`)
      }
      if (clientText.includes("'tool.call.images'")) {
        problems.push(`${clientExport} must not declare the read_image-owned tool.call.images slot`)
      }
      const syntax = spawnSync(process.execPath, ['--check', at(clientExport)], { encoding: 'utf8' })
      if (syntax.status !== 0) {
        problems.push(`${clientExport} has a syntax error: ${(syntax.stderr ?? '').trim()}`)
      }
    }
  }

  const dependencies = manifest.dependencies
  if (typeof dependencies === 'object' && dependencies !== null) {
    for (const dependency of Object.keys(dependencies)) {
      if (!(RUNTIME_DEPENDENCY_ALLOWLIST as readonly string[]).includes(dependency)) {
        problems.push(`runtime dependency "${dependency}" is not on the pure-JavaScript allowlist; add it only with a native-addon review`)
      }
    }
  }
  const peers = manifest.peerDependencies
  if (typeof peers === 'object' && peers !== null) {
    for (const peer of Object.keys(peers)) {
      if (peer.startsWith('@deepseek-ai/')) problems.push(`bundle must not declare shipped package ${peer} as a peer dependency`)
    }
  }

  if (iconExport !== undefined) {
    if (!pathExists(iconExport)) {
      problems.push(`icon ${iconExport} is missing`)
    } else {
      const stats = statSync(at(iconExport))
      if (stats.size > ICON_LIMIT) problems.push(`icon is ${stats.size} bytes, above the ${ICON_LIMIT}-byte limit`)
      if (!readText(iconExport).trimStart().startsWith('<svg')) problems.push('icon must be a self-contained SVG')
    }
  }
  if (problems.length > 0) fail('plugin-manifest', problems)
}

/** The plugin-manifest gate. */
export const pluginManifestGate: Gate = {
  id: 'plugin-manifest',
  title: 'Bundle manifest, patch, exports, and dependencies stay installable',
  run,
}
