/**
 * Shared helpers for repository gates: root resolution, file walking, word
 * counting, and failure formatting.
 * @module dsh-raw2img/scripts/gates/shared
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** Repository root, derived from this module's directory. */
export const repoRoot = resolve(import.meta.dirname, '../..')

/** A gate failed; the message lists every observed problem. */
export class GateFailure extends Error {
  /**
   * @param message - formatted failure report.
   */
  constructor(message: string) {
    super(message)
    this.name = 'GateFailure'
  }
}

/**
 * Read a repository-relative text file.
 * @param relativePath - path from the repository root.
 * @returns file contents.
 */
export function readText(relativePath: string): string {
  return readFileSync(resolve(repoRoot, relativePath), 'utf8')
}

/**
 * Parse a repository-relative JSON file.
 * @param relativePath - path from the repository root.
 * @returns the parsed value.
 */
export function readJson(relativePath: string): unknown {
  return JSON.parse(readText(relativePath))
}

/**
 * Whether a repository-relative path exists.
 * @param relativePath - path from the repository root.
 * @returns true when the path exists.
 */
export function pathExists(relativePath: string): boolean {
  try {
    statSync(resolve(repoRoot, relativePath))
    return true
  } catch {
    return false
  }
}

/**
 * List Markdown files under one directory, recursively.
 * @param directory - repository-relative directory.
 * @returns repository-relative paths using `/` separators, sorted.
 */
export function walkMarkdown(directory: string): string[] {
  const results: string[] = []
  /**
   * @param current - repository-relative directory being walked.
   * @returns nothing; results accumulate in the closure.
   */
  const visit = (current: string): void => {
    for (const entry of readdirSync(resolve(repoRoot, current), { withFileTypes: true })) {
      const child = `${current}/${entry.name}`
      if (entry.isDirectory()) {
        visit(child)
      } else if (entry.name.endsWith('.md')) {
        results.push(child)
      }
    }
  }
  visit(directory)
  return results.sort()
}

/** CJK ideograph ranges counted one word per character. */
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u

/** Letters and digits that start a Latin word. */
const WORD_CHAR = /[\p{L}\p{N}]/u

/**
 * Count words with CJK-aware semantics: one CJK character is one word, one run
 * of Latin letters or digits is one word. Markdown punctuation separates words.
 * @param text - document text.
 * @returns the word count.
 */
export function countWords(text: string): number {
  let count = 0
  let inWord = false
  for (const character of text) {
    if (CJK.test(character)) {
      count += 1
      inWord = false
      continue
    }
    if (WORD_CHAR.test(character)) {
      if (!inWord) count += 1
      inWord = true
      continue
    }
    inWord = false
  }
  return count
}

/**
 * Throw a GateFailure listing every problem.
 * @param gate - gate id used as the report heading.
 * @param problems - observed violations.
 * @returns never; always throws.
 */
export function fail(gate: string, problems: readonly string[]): never {
  throw new GateFailure(`${gate}:\n  - ${problems.join('\n  - ')}`)
}

/**
 * Resolve a path relative to the repository root.
 * @param relativePath - path from the repository root.
 * @returns the absolute path.
 */
export function at(relativePath: string): string {
  return join(repoRoot, relativePath)
}
