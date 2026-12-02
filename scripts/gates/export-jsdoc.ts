/**
 * Gate: every exported binding carries JSDoc, and exported functions document
 * every parameter and their return value.
 * @module dsh-raw2img/scripts/gates/export-jsdoc
 */

import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import type { Gate } from '../run-gates.ts'
import { at, fail, readText } from './shared.ts'

/**
 * List JavaScript sources under one directory, recursively.
 * @param directory - repository-relative directory.
 * @returns repository-relative paths.
 */
function walkSources(directory: string): string[] {
  const results: string[] = []
  /**
   * @param current - directory being walked.
   * @returns nothing; results accumulate.
   */
  const visit = (current: string): void => {
    for (const entry of readdirSync(resolve(at(current)), { withFileTypes: true })) {
      const child = `${current}/${entry.name}`
      if (entry.isDirectory()) visit(child)
      else if (entry.name.endsWith('.js')) results.push(child)
    }
  }
  visit(directory)
  return results.sort()
}

/**
 * Whether a node carries the `export` keyword.
 * @param node - declaration node.
 * @returns true when exported.
 */
function isExported(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false
  return ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false
}

/**
 * Whether a node carries a JSDoc comment.
 * @param node - declaration node.
 * @returns true when documented.
 */
function hasJsDoc(node: ts.Node): boolean {
  return ts.getJSDocCommentsAndTags(node).some((comment) => comment.kind === ts.SyntaxKind.JSDoc)
}

/**
 * Check one source file's exported declarations.
 * @param relativePath - path used in messages.
 * @param text - source text.
 * @returns problem descriptions.
 */
export function exportJsdocProblems(relativePath: string, text: string): string[] {
  const source = ts.createSourceFile(relativePath, text, ts.ScriptTarget.ES2023, true, ts.ScriptKind.JS)
  const problems: string[] = []
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement)) continue
    if (!isExported(statement)) continue
    const line = source.getLineAndCharacterOfPosition(statement.getStart(source)).line + 1
    if (!hasJsDoc(statement)) {
      problems.push(`${relativePath}:${line}: exported declaration has no JSDoc`)
      continue
    }
    if (!ts.isFunctionDeclaration(statement)) continue
    const name = statement.name?.text ?? 'default'
    const parameterCount = statement.parameters.length
    const tags = ts.getJSDocTags(statement)
    const paramTags = tags.filter((tag) => tag.tagName.text === 'param').length
    if (paramTags < parameterCount) {
      problems.push(`${relativePath}:${line}: ${name} documents ${paramTags} of ${parameterCount} parameters`)
    }
    if (!tags.some((tag) => tag.tagName.text === 'returns')) {
      problems.push(`${relativePath}:${line}: ${name} is missing @returns`)
    }
  }
  return problems
}

/**
 * Run the export-JSDoc gate.
 * @returns nothing; throws listing undocumented exports.
 */
function run(): void {
  const problems: string[] = []
  const sources = walkSources('src')
  if (sources.length === 0) fail('export-jsdoc', ['no JavaScript sources found under src'])
  for (const source of sources) problems.push(...exportJsdocProblems(source, readText(source)))
  if (problems.length > 0) fail('export-jsdoc', problems)
}

/** The export-JSDoc gate. */
export const exportJsdocGate: Gate = {
  id: 'export-jsdoc',
  title: 'Every export documents its contract',
  run,
}
