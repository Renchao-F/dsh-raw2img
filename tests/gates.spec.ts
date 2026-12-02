import { describe, expect, it } from 'vitest'
import { countWords } from '../scripts/gates/shared.ts'
import { flattenLocale, isSentenceCaseTitle } from '../scripts/gates/locale-parity.ts'
import { noteProblems, sectionNames } from '../scripts/gates/agent-notes.ts'
import { exportJsdocProblems } from '../scripts/gates/export-jsdoc.ts'
import { peerProblems } from '../scripts/gates/toolchain.ts'
import { schemaProblems } from '../scripts/gates/tool-schema.ts'
import { graphProblems, orderGates, type Gate } from '../scripts/run-gates.ts'

/**
 * Build a minimal gate for graph tests.
 * @param id - gate id.
 * @param needs - dependency ids.
 * @returns a no-op gate.
 */
function gate(id: string, needs?: string[]): Gate {
  return { id, title: id, needs, run() {} }
}

describe('countWords', () => {
  it('counts Latin runs and CJK characters separately', () => {
    expect(countWords('hello world')).toBe(2)
    expect(countWords('你好世界')).toBe(4)
    expect(countWords('RAW 预览 version 2')).toBe(5)
  })
})

describe('locale helpers', () => {
  it('flattens nested locale JSON', () => {
    const leaves = flattenLocale({ meta: { title: 'A', description: 'B' } })
    expect([...leaves.keys()]).toEqual(['meta.title', 'meta.description'])
  })

  it('accepts sentence case and rejects shouting or trailing periods', () => {
    expect(isSentenceCaseTitle('RAW image previews')).toBe(true)
    expect(isSentenceCaseTitle('raw image previews')).toBe(false)
    expect(isSentenceCaseTitle('RAW IMAGE PREVIEWS')).toBe(false)
    expect(isSentenceCaseTitle('RAW image previews.')).toBe(false)
  })
})

describe('agent note skeleton', () => {
  const valid = `# Agent Note: A decision

Status: implemented

## Problem

Why.

## Decision

What.

## Alternatives considered

- Something else.

## Consequences

Cost.
`

  it('accepts an implemented note with every section', () => {
    expect(noteProblems('a.md', valid, 'implemented')).toEqual([])
    expect(sectionNames(valid).has('alternatives considered')).toBe(true)
  })

  it('rejects proposal-era sections and a missing alternative', () => {
    const problems = noteProblems('a.md', valid.replace('## Consequences', '## Proposal'), 'implemented')
    expect(problems.length).toBeGreaterThan(0)
    expect(noteProblems('a.md', `# Agent Note: x\nStatus: proposed\n\n## Problem\n`, 'proposed').length).toBeGreaterThan(0)
  })

  it('rejects a status that disagrees with the folder', () => {
    expect(noteProblems('a.md', valid, 'proposed').some((problem) => problem.includes('Status'))).toBe(true)
  })
})

describe('export JSDoc scanning', () => {
  it('requires documentation on exported functions', () => {
    expect(exportJsdocProblems('a.js', 'export function f(a) { return a }\n').length).toBeGreaterThan(0)
  })

  it('accepts a documented function', () => {
    const source = `/**
 * Do something.
 * @param {number} value - input.
 * @returns {number} output.
 */
export function f(value) { return value }`
    expect(exportJsdocProblems('a.js', source)).toEqual([])
  })

  it('skips re-exports', () => {
    expect(exportJsdocProblems('a.js', 'export { x } from "./x.js"\n')).toEqual([])
  })
})

describe('toolchain peers', () => {
  it('reports a missing non-optional peer and ignores optional ones', () => {
    const problems = peerProblems([
      { name: 'vitest', peerDependencies: { vite: '^8.0.0' } },
      { name: 'optional-peer', peerDependencies: { vm: '*' }, peerDependenciesMeta: { vm: { optional: true } } },
    ], (name) => name === 'vm')
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('"vite"')
  })
})

describe('tool schema', () => {
  it('rejects the author-DSL required marker', () => {
    const problems = schemaProblems({
      type: 'object',
      additionalProperties: false,
      properties: { file_path: { type: 'string', required: true } },
    })
    expect(problems.some((problem) => problem.includes('required'))).toBe(true)
  })

  it('accepts wire JSON Schema', () => {
    expect(schemaProblems({
      type: 'object',
      additionalProperties: false,
      properties: { file_path: { type: 'string' } },
      required: ['file_path'],
    })).toEqual([])
  })

  it('requires additionalProperties on objects', () => {
    const problems = schemaProblems({ type: 'object', properties: {} })
    expect(problems.some((problem) => problem.includes('additionalProperties'))).toBe(true)
  })
})

describe('gate graph', () => {
  it('rejects duplicates and unknown dependencies', () => {
    const problems = graphProblems([gate('a'), gate('a'), gate('b', ['missing'])])
    expect(problems.some((problem) => problem.includes('duplicate'))).toBe(true)
    expect(problems.some((problem) => problem.includes('unknown'))).toBe(true)
  })

  it('orders dependencies first', () => {
    const ordered = orderGates([gate('b', ['a']), gate('a')])
    expect(ordered.map((candidate) => candidate.id)).toEqual(['a', 'b'])
  })

  it('detects cycles', () => {
    expect(() => orderGates([gate('a', ['b']), gate('b', ['a'])])).toThrow(/cycle/)
  })
})
