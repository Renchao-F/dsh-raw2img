/**
 * Gate: every direct dependency is installed and its non-optional peers are
 * resolvable. Vitest treats `vite` as a peer, so a pruned install breaks the
 * test command with an opaque module-resolution error instead of an install
 * error; this gate names the missing package first.
 * @module dsh-raw2img/scripts/gates/toolchain
 */

import type { Gate } from '../run-gates.ts'
import { fail, pathExists, readJson } from './shared.ts'

/** The slice of a package manifest this gate reads. */
export interface ToolchainManifest {
  /** Package name. */
  name: string
  /** Declared peer dependencies. */
  peerDependencies?: Record<string, string>
  /** Per-peer optionality markers. */
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
}

/** The slice of the root manifest this gate reads. */
interface RootManifest {
  /** Runtime dependencies. */
  dependencies?: Record<string, string>
  /** Development dependencies. */
  devDependencies?: Record<string, string>
}

/**
 * Report non-optional peers that are not resolvable.
 * @param manifests - installed direct dependencies with their peer declarations.
 * @param isPresent - whether a package name resolves in `node_modules`.
 * @returns problem descriptions.
 */
export function peerProblems(
  manifests: readonly ToolchainManifest[],
  isPresent: (name: string) => boolean,
): string[] {
  const problems: string[] = []
  for (const manifest of manifests) {
    for (const peer of Object.keys(manifest.peerDependencies ?? {})) {
      if (manifest.peerDependenciesMeta?.[peer]?.optional === true) continue
      if (!isPresent(peer)) {
        problems.push(`${manifest.name} requires peer "${peer}", which is not installed; add it to devDependencies so a reinstall cannot drop it`)
      }
    }
  }
  return problems
}

/**
 * Run the toolchain gate.
 * @returns nothing; throws when a direct dependency or peer is missing.
 */
function run(): void {
  const root = readJson('package.json') as RootManifest
  const direct = Object.keys({ ...root.dependencies, ...root.devDependencies })
  const problems: string[] = []
  const manifests: ToolchainManifest[] = []
  for (const name of direct) {
    const manifestPath = `node_modules/${name}/package.json`
    if (!pathExists(manifestPath)) {
      problems.push(`direct dependency "${name}" is not installed; run npm install`)
      continue
    }
    const manifest = readJson(manifestPath) as Omit<ToolchainManifest, 'name'>
    manifests.push({ name, peerDependencies: manifest.peerDependencies, peerDependenciesMeta: manifest.peerDependenciesMeta })
  }
  problems.push(...peerProblems(manifests, (name) => pathExists(`node_modules/${name}/package.json`)))
  if (problems.length > 0) fail('toolchain', problems)
}

/** The toolchain gate. */
export const toolchainGate: Gate = {
  id: 'toolchain',
  title: 'Direct dependencies and their required peers are installed',
  run,
}
