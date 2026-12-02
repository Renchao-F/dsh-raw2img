/**
 * Gate runner: validates the dependency graph, orders gates, and reports each
 * outcome. Package scripts own the public aggregate names.
 * @module dsh-raw2img/scripts/run-gates
 */

import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { agentInstructionsGate } from './gates/agent-instructions.ts'
import { agentNotesGate } from './gates/agent-notes.ts'
import { docBudgetsGate } from './gates/doc-budgets.ts'
import { exportJsdocGate } from './gates/export-jsdoc.ts'
import { localeParityGate } from './gates/locale-parity.ts'
import { pluginManifestGate } from './gates/plugin-manifest.ts'
import { toolchainGate } from './gates/toolchain.ts'
import { toolSchemaGate } from './gates/tool-schema.ts'
import { GateFailure } from './gates/shared.ts'

/** One executable repository gate. */
export interface Gate {
  /** Stable id used on the command line and in reports. */
  id: string
  /** One-line description shown by `--list`. */
  title: string
  /** Include this gate in the quick aggregate. Defaults to true. */
  quick?: boolean
  /** Gate ids that must pass first. */
  needs?: string[]
  /** Execute the gate; throw on failure. */
  run(): void | Promise<void>
}

/** Every gate, in documented order. */
export const gates: readonly Gate[] = [
  docBudgetsGate,
  toolchainGate,
  agentInstructionsGate,
  pluginManifestGate,
  toolSchemaGate,
  localeParityGate,
  agentNotesGate,
  exportJsdocGate,
]

/**
 * Validate ids and dependency edges.
 * @param candidates - gates under consideration.
 * @param universe - every known gate, used to reject unknown ids.
 * @returns problem descriptions.
 */
export function graphProblems(candidates: readonly Gate[], universe: readonly Gate[] = gates): string[] {
  const problems: string[] = []
  const known = new Set(universe.map((gate) => gate.id))
  const seen = new Set<string>()
  for (const gate of candidates) {
    if (seen.has(gate.id)) problems.push(`duplicate gate id "${gate.id}"`)
    seen.add(gate.id)
    for (const dependency of gate.needs ?? []) {
      if (!known.has(dependency)) problems.push(`${gate.id} needs unknown gate "${dependency}"`)
      if (candidates.includes(gate) && !candidates.some((candidate) => candidate.id === dependency) && known.has(dependency)) {
        problems.push(`${gate.id} needs "${dependency}", which the selected aggregate excludes`)
      }
    }
  }
  return problems
}

/**
 * Order gates so dependencies run first, preserving declaration order otherwise.
 * @param candidates - gates to order.
 * @returns the ordered gates.
 * @throws {Error} when the graph contains a cycle.
 */
export function orderGates(candidates: readonly Gate[]): Gate[] {
  const ordered: Gate[] = []
  const placed = new Set<string>()
  const visiting = new Set<string>()
  /**
   * @param gate - gate to place.
   * @returns nothing; appends to `ordered`.
   */
  const place = (gate: Gate): void => {
    if (placed.has(gate.id)) return
    if (visiting.has(gate.id)) throw new Error(`gate dependency cycle at "${gate.id}"`)
    visiting.add(gate.id)
    for (const dependency of gate.needs ?? []) {
      const target = candidates.find((candidate) => candidate.id === dependency)
      if (target !== undefined) place(target)
    }
    visiting.delete(gate.id)
    placed.add(gate.id)
    ordered.push(gate)
  }
  for (const gate of candidates) place(gate)
  return ordered
}

/**
 * Run an ordered list of gates, reporting every outcome before failing.
 * @param ordered - gates in execution order.
 * @returns exit code, 0 when every gate passed.
 */
export async function runGates(ordered: readonly Gate[]): Promise<number> {
  let failures = 0
  const started = performance.now()
  for (const gate of ordered) {
    const gateStart = performance.now()
    try {
      await gate.run()
      const elapsed = Math.round(performance.now() - gateStart)
      console.log(`ok   ${gate.id} (${elapsed} ms) - ${gate.title}`)
    } catch (error) {
      failures += 1
      const message = error instanceof Error ? error.message : String(error)
      console.error(`FAIL ${gate.id} - ${message}`)
    }
  }
  const total = Math.round(performance.now() - started)
  console.log(`${ordered.length - failures}/${ordered.length} gates passed in ${total} ms`)
  return failures === 0 ? 0 : 1
}

/**
 * Command-line entry point.
 * @returns process exit code.
 */
async function main(): Promise<number> {
  const args = process.argv.slice(2)
  if (args.includes('--list')) {
    for (const gate of gates) console.log(`${gate.id}\t${gate.title}`)
    return 0
  }
  const quick = args.includes('--quick')
  const selected = quick ? gates.filter((gate) => gate.quick !== false) : [...gates]
  const problems = graphProblems(selected)
  if (problems.length > 0) {
    console.error(new GateFailure(`run-gates:\n  - ${problems.join('\n  - ')}`).message)
    return 1
  }
  return runGates(orderGates(selected))
}

const invoked = process.argv[1]
if (invoked !== undefined && resolve(invoked) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main()
}
