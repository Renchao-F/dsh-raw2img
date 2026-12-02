/**
 * Gate: Agent Notes follow the file tree and skeleton their lifecycle requires.
 * @module dsh-raw2img/scripts/gates/agent-notes
 */

import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Gate } from '../run-gates.ts'
import { at, fail, readText } from './shared.ts'

/** Lifecycle folders that may hold current notes. */
export const LIFECYCLES = ['implemented', 'proposed', 'rejected'] as const

/** Note classes, mirroring the classification in the notes README. */
export const NOTE_CLASSES = ['architecture', 'process', 'feature', 'bug-fix', 'simplification', 'testing'] as const

/** Required filename shape: date then a lower-case slug. */
const FILENAME = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/u

/** Files allowed at a lifecycle root. */
const ROOT_ALLOWLIST = new Set(['AGENTS.md', 'CLAUDE.md'])

/** Section skeleton per lifecycle. */
const REQUIRED_SECTIONS: Record<string, readonly string[]> = {
  implemented: ['problem', 'decision', 'alternatives considered', 'consequences'],
  proposed: ['problem', 'proposal', 'alternatives considered', 'acceptance criteria'],
  rejected: ['problem', 'alternatives considered'],
}

/** Sections that may not appear once a decision shipped. */
const FORBIDDEN_IN_IMPLEMENTED = ['proposal', 'plan', 'migration plan', 'acceptance criteria']

/**
 * Collect level-two section names from Markdown.
 * @param text - note body.
 * @returns lower-cased section names.
 */
export function sectionNames(text: string): Set<string> {
  const names = new Set<string>()
  for (const line of text.split(/\r?\n/u)) {
    const match = /^##\s+(.+?)\s*$/u.exec(line)
    if (match !== null) names.add(match[1].toLowerCase())
  }
  return names
}

/**
 * Check one note's header and skeleton.
 * @param relativePath - path used in messages.
 * @param text - note body.
 * @param lifecycle - folder the note lives in.
 * @returns problem descriptions.
 */
export function noteProblems(relativePath: string, text: string, lifecycle: string): string[] {
  const problems: string[] = []
  if (!/^# Agent Note:\s+\S/u.test(text)) {
    problems.push(`${relativePath}: first line must be "# Agent Note: <title>"`)
  }
  const status = /^Status:\s+(\S+)\s*$/mu.exec(text)
  if (status === null) {
    problems.push(`${relativePath}: missing "Status: ${lifecycle}" line`)
  } else if (status[1] !== lifecycle) {
    problems.push(`${relativePath}: Status is "${status[1]}" but the file lives in ${lifecycle}/`)
  }
  const sections = sectionNames(text)
  for (const required of REQUIRED_SECTIONS[lifecycle] ?? []) {
    if (!sections.has(required)) problems.push(`${relativePath}: missing "## ${required}" section`)
  }
  if (lifecycle === 'implemented') {
    for (const forbidden of FORBIDDEN_IN_IMPLEMENTED) {
      if (sections.has(forbidden)) problems.push(`${relativePath}: implemented notes may not carry "## ${forbidden}"`)
    }
  }
  return problems
}

/**
 * Walk the notes tree and check every file.
 * @returns note files with their lifecycle and class, plus structural problems.
 */
function inspectTree(): { notes: { relativePath: string, lifecycle: string }[], problems: string[] } {
  const notes: { relativePath: string, lifecycle: string }[] = []
  const problems: string[] = []
  const root = resolve(at('.agents/notes'))
  for (const lifecycleEntry of readdirSync(root, { withFileTypes: true })) {
    const lifecyclePath = `.agents/notes/${lifecycleEntry.name}`
    if (lifecycleEntry.name === 'archived') continue
    if (lifecycleEntry.name === 'INDEX.md') {
      problems.push('centralized note indexes are forbidden; browse the lifecycle/class tree instead')
      continue
    }
    if (!lifecycleEntry.isDirectory()) continue
    if (!(LIFECYCLES as readonly string[]).includes(lifecycleEntry.name)) {
      problems.push(`${lifecyclePath}: unknown lifecycle folder`)
      continue
    }
    for (const classEntry of readdirSync(resolve(at(lifecyclePath)), { withFileTypes: true })) {
      const classPath = `${lifecyclePath}/${classEntry.name}`
      if (!classEntry.isDirectory()) {
        if (!ROOT_ALLOWLIST.has(classEntry.name)) problems.push(`${classPath}: files must live under a class folder`)
        continue
      }
      if (!(NOTE_CLASSES as readonly string[]).includes(classEntry.name)) {
        problems.push(`${classPath}: unknown note class`)
        continue
      }
      for (const noteEntry of readdirSync(resolve(at(classPath)), { withFileTypes: true })) {
        if (!noteEntry.isFile() || !noteEntry.name.endsWith('.md')) continue
        const relativePath = `${classPath}/${noteEntry.name}`
        if (!FILENAME.test(noteEntry.name)) problems.push(`${relativePath}: filename must be yyyy-mm-dd-slug.md`)
        notes.push({ relativePath, lifecycle: lifecycleEntry.name })
      }
    }
  }
  return { notes, problems }
}

/**
 * Run the notes gate.
 * @returns nothing; throws when a note violates the tree or skeleton.
 */
function run(): void {
  const { notes, problems } = inspectTree()
  if (notes.length === 0) problems.push('no Agent Notes found under .agents/notes')
  for (const note of notes) {
    problems.push(...noteProblems(note.relativePath, readText(note.relativePath), note.lifecycle))
  }
  if (problems.length > 0) fail('agent-notes', problems)
}

/** The agent-notes gate. */
export const agentNotesGate: Gate = {
  id: 'agent-notes',
  title: 'Agent Notes keep the dated tree and lifecycle skeleton',
  run,
}
