/**
 * Gate: agent instructions form one file plus a pointer, and the root file
 * carries the sections an agent needs in every session.
 * @module dsh-raw2img/scripts/gates/agent-instructions
 */

import { lstatSync, readlinkSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { Gate } from '../run-gates.ts'
import { at, fail, pathExists, readText } from './shared.ts'

/** Sections every root AGENTS.md must carry. */
const REQUIRED_SECTIONS = ['## Commands', '## Layout', '## Rules']

/**
 * Check that CLAUDE.md is a pointer to AGENTS.md rather than a second copy.
 * @returns problem descriptions, empty when the pointer is valid.
 */
function claudePointerProblems(): string[] {
  if (!pathExists('CLAUDE.md')) {
    return ['CLAUDE.md is missing; add a symlink to AGENTS.md (or a file containing @AGENTS.md) so every agent tool reads one file']
  }
  const absolute = at('CLAUDE.md')
  const stats = lstatSync(absolute)
  if (stats.isSymbolicLink()) {
    const target = readlinkSync(absolute)
    const resolved = resolve(dirname(absolute), target)
    return resolved === at('AGENTS.md') ? [] : [`CLAUDE.md points at ${target} instead of AGENTS.md`]
  }
  const content = readText('CLAUDE.md').trim()
  if (content === '@AGENTS.md') return []
  return [`CLAUDE.md must be a symlink to AGENTS.md or contain exactly @AGENTS.md (git core.symlinks=false checks out the pointer file); found "${content.slice(0, 80)}"`]
}

/**
 * Run the instructions gate.
 * @returns nothing; throws when a section or the pointer is missing.
 */
function run(): void {
  const problems: string[] = []
  if (!pathExists('AGENTS.md')) {
    fail('agent-instructions', ['AGENTS.md is missing'])
  }
  const instructions = readText('AGENTS.md')
  for (const section of REQUIRED_SECTIONS) {
    if (!instructions.includes(`${section}\n`)) problems.push(`AGENTS.md is missing the "${section}" section`)
  }
  problems.push(...claudePointerProblems())
  if (problems.length > 0) fail('agent-instructions', problems)
}

/** The agent-instructions gate. */
export const agentInstructionsGate: Gate = {
  id: 'agent-instructions',
  title: 'AGENTS.md sections and the CLAUDE.md pointer agree',
  needs: ['doc-budgets'],
  run,
}
