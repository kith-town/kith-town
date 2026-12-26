import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Exemption, Finding, RuleSet } from './rules'
import { exemptionProblems, isExempt } from './rules'
import { listFiles } from './scan'

/** The files git tracks under `root`, with `/` separators. */
export function trackedFiles(root: string): string[] {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  return out.split('\0').filter(Boolean)
}

/** How `noRulesText` reads the tree. */
export interface NoRulesTextOptions {
  /** Where a site checks out its private rules text. Default `rules/`. */
  readonly dirs?: readonly string[]
  /** File names that may be committed there. Default `.gitkeep`. */
  readonly allow?: readonly string[]
  /** The tracked files; read from git by default. */
  readonly files?: (root: string) => readonly string[]
}

/**
 * The private rules text never reaches git: a site keeps it in a gitignored folder (`rules/`)
 * checked out from the private rules repo. Any tracked file there, other than a placeholder, fails.
 */
export function noRulesText(options: NoRulesTextOptions = {}): RuleSet {
  const dirs = (options.dirs ?? ['rules/']).map(dir => (dir.endsWith('/') ? dir : `${dir}/`))
  const allow = new Set(options.allow ?? ['.gitkeep'])
  const read = options.files ?? trackedFiles
  // Read once per root: the preflight reports a failure to list, and the scan uses the list.
  const cache = new Map<string, readonly string[] | Error>()
  const files = (root: string): readonly string[] | Error => {
    let found = cache.get(root)
    if (!found) {
      try {
        found = read(root)
      } catch (error) {
        found = error instanceof Error ? error : new Error(String(error))
      }
      cache.set(root, found)
    }
    return found
  }
  return {
    id: 'no-rules-text',
    label: 'no rules text is tracked',
    rules: [
      {
        id: 'tracked-rules-text',
        rule: 'the private rules text never reaches git',
        fix: 'git rm --cached the file; the rules text lives in the private rules repo'
      }
    ],
    preflight: root => {
      const found = files(root)
      return found instanceof Error
        ? [`✗ no-rules-text: could not list the files git tracks (${found.message.trim()})`]
        : []
    },
    scan: root => {
      const found = files(root)
      if (found instanceof Error) throw found
      return {
        'tracked-rules-text': found
          .filter(file => dirs.some(dir => file.startsWith(dir)))
          .filter(file => !allow.has(file.slice(file.lastIndexOf('/') + 1)))
          .map(file => ({ file, line: 0, detail: 'tracked file in the rules folder' }))
      }
    }
  }
}

const SOURCE = ['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs', '.astro', '.svelte', '.vue']
const DISCORD_IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)['"]@randsum\/discord(?:\/[^'"]*)?['"]/

/** How `botOnly` reads the tree. */
export interface BotOnlyOptions {
  /** Folders to scan, relative to the root. Default: the whole repo. */
  readonly dirs?: readonly string[]
  /** Files allowed to name it, each with its reason (the kit's own bot package). */
  readonly exemptions?: readonly Exemption[]
}

/**
 * Sites reach Discord through `@kithtown/bot`, never `@randsum/discord` directly, so the family's
 * bots share one set of ids, replies and fixes. Fails on an import of it, or a dependency on it.
 */
export function botOnly(options: BotOnlyOptions = {}): RuleSet {
  const dirs = options.dirs ?? ['.']
  const exemptions = options.exemptions ?? []
  const exempt = (file: string): boolean => isExempt(exemptions, file, 'direct-randsum-discord')
  const rules = [
    {
      id: 'direct-randsum-discord',
      rule: 'sites reach Discord through kithtown/bot, never @randsum/discord',
      fix: 'import the same name from kithtown/bot, and drop @randsum/discord from package.json'
    }
  ]
  return {
    id: 'bot-only',
    label: 'Discord goes through kithtown/bot',
    rules,
    preflight: () => exemptionProblems(exemptions, rules).map(p => `✗ bot-only exemption: ${p}`),
    scan: root => {
      const findings: Finding[] = []
      for (const file of listFiles(root, dirs, SOURCE).filter(f => !exempt(f))) {
        readFileSync(join(root, file), 'utf8')
          .split('\n')
          .forEach((text, i) => {
            if (DISCORD_IMPORT.test(text)) {
              findings.push({ file, line: i + 1, detail: 'imports @randsum/discord' })
            }
          })
      }
      for (const file of listFiles(root, dirs, ['package.json'])) {
        if (exempt(file) || (!file.endsWith('/package.json') && file !== 'package.json')) continue
        let manifest: Record<string, unknown>
        try {
          manifest = JSON.parse(readFileSync(join(root, file), 'utf8')) as Record<string, unknown>
        } catch {
          continue
        }
        for (const field of [
          'dependencies',
          'devDependencies',
          'peerDependencies',
          'optionalDependencies'
        ]) {
          const deps = manifest[field]
          if (typeof deps === 'object' && deps !== null && '@randsum/discord' in deps) {
            findings.push({ file, line: 0, detail: `${field} names @randsum/discord` })
          }
        }
      }
      return { 'direct-randsum-discord': findings }
    }
  }
}
