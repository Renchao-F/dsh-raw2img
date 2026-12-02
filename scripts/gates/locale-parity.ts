/**
 * Gate: every locale file carries the same keys and non-empty display copy.
 * @module dsh-raw2img/scripts/gates/locale-parity
 */

import type { Gate } from '../run-gates.ts'
import { fail, pathExists, readJson } from './shared.ts'

/** Locales the bundle ships. */
export const LOCALES = ['en', 'zh'] as const

/**
 * Flatten a nested locale object into dot-separated leaf strings.
 * @param value - parsed locale JSON.
 * @param prefix - key prefix used during recursion.
 * @returns leaf keys mapped to their string values.
 */
export function flattenLocale(value: unknown, prefix = ''): Map<string, string> {
  const leaves = new Map<string, string>()
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return leaves
  for (const [key, child] of Object.entries(value)) {
    const path = prefix === '' ? key : `${prefix}.${key}`
    if (typeof child === 'string') {
      leaves.set(path, child)
    } else if (typeof child === 'object' && child !== null) {
      for (const [nestedKey, nestedValue] of flattenLocale(child, path)) leaves.set(nestedKey, nestedValue)
    }
  }
  return leaves
}

/**
 * Whether display copy follows sentence case: an uppercase first letter, mixed
 * case overall, and no trailing period.
 * @param title - display title.
 * @returns true when the title is sentence case.
 */
export function isSentenceCaseTitle(title: string): boolean {
  if (title.length === 0 || title !== title.trim()) return false
  if (/[.!]$/u.test(title)) return false
  if (title === title.toUpperCase()) return false
  return /^\p{Lu}/u.test(title)
}

/**
 * Run the locale gate.
 * @returns nothing; throws when keys or copy disagree.
 */
function run(): void {
  const problems: string[] = []
  const locales = new Map<string, Map<string, string>>()
  for (const locale of LOCALES) {
    const path = `locale/${locale}.json`
    if (!pathExists(path)) {
      problems.push(`${path} is missing`)
      continue
    }
    locales.set(locale, flattenLocale(readJson(path)))
  }
  const english = locales.get('en')
  if (english === undefined) fail('locale-parity', problems)
  for (const [locale, leaves] of locales) {
    if (locale === 'en') continue
    for (const key of english.keys()) {
      if (!leaves.has(key)) problems.push(`locale/${locale}.json is missing "${key}"`)
    }
    for (const key of leaves.keys()) {
      if (!english.has(key)) problems.push(`locale/${locale}.json has unknown key "${key}"`)
    }
  }
  for (const required of ['meta.title', 'meta.description']) {
    if (!english.has(required)) problems.push(`locale/en.json is missing "${required}"`)
  }
  for (const [locale, leaves] of locales) {
    for (const [key, value] of leaves) {
      if (value.trim().length === 0) problems.push(`locale/${locale}.json has empty copy for "${key}"`)
    }
  }
  const title = english.get('meta.title')
  if (title !== undefined && !isSentenceCaseTitle(title)) {
    problems.push(`locale/en.json meta.title must use sentence case, found "${title}"`)
  }
  if (problems.length > 0) fail('locale-parity', problems)
}

/** The locale-parity gate. */
export const localeParityGate: Gate = {
  id: 'locale-parity',
  title: 'Locale files share keys and display copy',
  run,
}
