/**
 * The build's `_headers`, as the integration writes it after the pages: the baseline in front
 * (`headers`), then the CSP's script hashes (`csp`). Each returns what the build must refuse,
 * so the integration reports it.
 */

import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  type BaselineChanges,
  type CspOptions,
  inlineScriptsOf,
  MAX_HEADER_RULES,
  MAX_INLINE_SCRIPTS,
  ruleCount,
  scriptHash,
  siteWideHeaders,
  withBaseline,
  withScriptHashes
} from './headers'
import { readBuild } from './refusals'

/** What writing the file found: problems refuse the build, warnings are only said. */
export interface HeadersResult {
  problems: string[]
  warnings: string[]
}

/** Puts the baseline (with the site's changes) in front of the build's `_headers`. */
export async function writeBaselineHeaders(
  out: string,
  changes: BaselineChanges
): Promise<HeadersResult> {
  const path = join(out, '_headers')
  const own = await readFile(path, 'utf8').catch(() => '')
  const siteWide = siteWideHeaders(own)
  const warnings = Object.keys(changes)
    .filter(name => siteWide.has(name.toLowerCase()))
    .map(name => `headers: ${name} is set by the site's own /* rule in _headers, which wins`)
  const text = withBaseline(own, changes)
  const rules = ruleCount(text)
  if (rules > MAX_HEADER_RULES)
    return {
      problems: [
        `_headers has ${rules} rules with the baseline: Cloudflare reads the first ${MAX_HEADER_RULES} and drops the rest`
      ],
      warnings
    }
  await writeFile(path, text)
  return { problems: [], warnings }
}

/** Cloudflare's cap on one `_headers` line. */
export const MAX_HEADER_LINE = 2000

const trim = (route: string): string => route.replace(/^\/+|\/+$/g, '')

/**
 * Hashes every executable inline script of the pages Astro rendered (`rendered`, their
 * pathnames) into the `script-src` of the build's `_headers`: a `public/` file, or one a later
 * step writes, is not hashed. Returns how many it named.
 */
export async function writeScriptHashes(
  out: string,
  rendered: readonly string[],
  csp: CspOptions
): Promise<HeadersResult & { count: number }> {
  const path = join(out, '_headers')
  const headers = await readFile(path, 'utf8').catch(() => '')
  const routes = new Set(rendered.map(trim))
  const html = (await readBuild(out)).pages
    .filter(page => routes.has(trim(page.route)))
    .map(page => page.html)
  const { scripts, problems } = inlineScriptsOf(html, csp.maxInlineScripts ?? MAX_INLINE_SCRIPTS)
  try {
    const hashed = withScriptHashes(headers, scripts.map(scriptHash))
    // Cloudflare reads a _headers line of at most 2,000 characters.
    for (const line of hashed.split('\n'))
      if (line.length > MAX_HEADER_LINE)
        problems.push(
          `csp: a _headers line is ${line.length} characters with the hashes, over Cloudflare's ${MAX_HEADER_LINE}: ${line.trim().slice(0, 50)}…`
        )
    if (problems.length === 0) await writeFile(path, hashed)
  } catch (error) {
    problems.push(`csp: ${error instanceof Error ? error.message : String(error)}`)
  }
  return { problems, warnings: [], count: scripts.length }
}
