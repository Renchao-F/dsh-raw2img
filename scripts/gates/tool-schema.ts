/**
 * Gate: the registered tool definition carries wire JSON Schema, not the author
 * DSL. The registry validates `output.schema` and projects `parameters` as-is,
 * so a per-property `required: true` annotation (valid only before `defineTool`
 * compiles it) makes the tool fail to register.
 * @module dsh-raw2img/scripts/gates/tool-schema
 */

import type { Gate } from '../run-gates.ts'
import type { PluginContext, Raw2ImgConfig } from '../../types/plugin.js'
import { createRawToPngDefinition } from '../../src/tool.js'
import { fail } from './shared.ts'

/** Keywords the tool registry's JSON Schema subset accepts. */
const KEYWORDS = new Set([
  'type', 'oneOf', 'properties', 'required', 'additionalProperties', 'items',
  'enum', 'const', 'description', 'title', 'default', 'examples',
])

/** Schema types the registry accepts. */
const TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'])

/**
 * Collect subset violations in one schema tree.
 * @param schema - unvalidated schema node.
 * @param path - dotted path used in messages.
 * @returns problem descriptions.
 */
export function schemaProblems(schema: unknown, path = 'schema'): string[] {
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {
    return [`${path} must be an object`]
  }
  const node = schema as Record<string, unknown>
  const problems: string[] = []
  for (const key of Object.keys(node)) {
    if (!KEYWORDS.has(key)) problems.push(`${path} has unsupported keyword "${key}"`)
  }
  if ('type' in node && (typeof node.type !== 'string' || !TYPES.has(node.type))) {
    problems.push(`${path}.type is not a supported JSON Schema type`)
  }
  if (node.type === 'object') {
    if (typeof node.additionalProperties !== 'boolean') {
      problems.push(`${path}.additionalProperties must be boolean`)
    }
    const properties = node.properties
    if (typeof properties !== 'object' || properties === null || Array.isArray(properties)) {
      problems.push(`${path}.properties must be an object`)
    } else {
      for (const [name, child] of Object.entries(properties)) {
        problems.push(...schemaProblems(child, `${path}.properties.${name}`))
      }
      if (Array.isArray(node.required)) {
        for (const name of node.required) {
          if (typeof name !== 'string' || !(name in properties)) {
            problems.push(`${path}.required names undeclared property "${String(name)}"`)
          }
        }
      }
    }
  }
  if ('required' in node && !(Array.isArray(node.required) && node.required.every((name) => typeof name === 'string'))) {
    problems.push(`${path}.required must be an array of property names (the author DSL's required: true is not valid here)`)
  }
  if (node.type === 'array' && node.items !== undefined) {
    problems.push(...schemaProblems(node.items, `${path}.items`))
  }
  return problems
}

/**
 * Run the tool-schema gate.
 * @returns nothing; throws when the definition falls outside the subset.
 */
function run(): void {
  const ctx = {} as unknown as PluginContext
  const config: Raw2ImgConfig = {
    maxEdge: 2048,
    maxRawBytes: 128 * 1024 * 1024,
    externalCommand: '',
    externalArgs: [],
    externalTimeoutMs: 1000,
  }
  const definition = createRawToPngDefinition(ctx, config)
  const problems = [
    ...schemaProblems(definition.parameters, 'parameters'),
    ...schemaProblems(definition.output.schema, 'output.schema'),
  ]
  if (problems.length > 0) fail('tool-schema', problems)
}

/** The tool-schema gate. */
export const toolSchemaGate: Gate = {
  id: 'tool-schema',
  title: 'Tool parameters and output use registry-valid JSON Schema',
  run,
}
