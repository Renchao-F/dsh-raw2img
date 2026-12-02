/**
 * Gate: every standing document has a word budget, exists, and stays within it.
 * @module dsh-raw2img/scripts/gates/doc-budgets
 */

import type { Gate } from '../run-gates.ts'
import { countWords, fail, pathExists, readJson, readText, walkMarkdown } from './shared.ts'

/**
 * Standing documents that must carry a budget.
 * @returns repository-relative Markdown paths.
 */
function standingDocuments(): string[] {
  return ['AGENTS.md', 'README.md', ...walkMarkdown('docs')]
}

/**
 * Run the budget gate.
 * @returns nothing; throws on the first inspected violation set.
 */
function run(): void {
  const manifest = readJson('scripts/doc-budgets.json')
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    fail('doc-budgets', ['scripts/doc-budgets.json must be an object mapping paths to word budgets'])
  }
  const budgets = manifest as Record<string, unknown>
  const problems: string[] = []
  const standing = standingDocuments()
  for (const document of standing) {
    if (!(document in budgets)) problems.push(`${document} has no budget; add it to scripts/doc-budgets.json`)
  }
  for (const [document, budget] of Object.entries(budgets)) {
    if (typeof budget !== 'number' || !Number.isInteger(budget) || budget < 1) {
      problems.push(`${document} has an invalid budget ${String(budget)}`)
      continue
    }
    if (!pathExists(document)) {
      problems.push(`${document} is budgeted but missing`)
      continue
    }
    const words = countWords(readText(document))
    if (words > budget) problems.push(`${document} is ${words} words, over its ${budget}-word budget`)
  }
  if (problems.length > 0) fail('doc-budgets', problems)
}

/** The doc-budgets gate. */
export const docBudgetsGate: Gate = {
  id: 'doc-budgets',
  title: 'Standing documents stay within their word budgets',
  run,
}
