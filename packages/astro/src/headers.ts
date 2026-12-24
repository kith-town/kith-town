/**
 * `@kithtown/astro/headers`: the response headers every site sends, as a
 * Cloudflare `_headers` block. A site's own `_headers` keeps everything that is
 * its own (its CSP above all, which names the site's own origins); the
 * baseline goes in front of it, under `/*`.
 *
 * With `csp`, the build also names every inline script its pages run by hash in
 * the CSP's `script-src` (`withScriptHashes`), so the policy needs no `'unsafe-inline'`.
 *
 * Without the integration (a site whose build is not Astro's), call
 * `withBaseline` on the file's text and write the result.
 */

import { createHash } from 'node:crypto'

/**
 * The headers every page of every site sends. No CSP: that one is each site's own.
 * @internal
 */
export const BASELINE_HEADERS: Readonly<Record<string, string>> = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
}

/**
 * The baseline a site sends: `BASELINE_HEADERS` with the site's changes. A
 * header set to `false` is left out; a string replaces the baseline's value.
 */
export type BaselineChanges = Readonly<Record<string, string | false>>

interface Rule {
  path: string
  /** Lower-cased names the rule sets. */
  sets: Set<string>
  /** Lower-cased names the rule detaches (`! Name`). */
  detaches: Set<string>
  /** Index of the rule's path line in the file's lines. */
  line: number
}

/** The rules of a `_headers` file: each path line and the names under it. */
function rulesOf(lines: readonly string[]): Rule[] {
  const rules: Rule[] = []
  lines.forEach((raw, line) => {
    const text = raw.trim()
    if (text === '' || text.startsWith('#')) return
    // A path starts at the line's start; its headers are indented under it.
    if (!/^\s/.test(raw)) {
      rules.push({ path: text, sets: new Set(), detaches: new Set(), line })
      return
    }
    const rule = rules.at(-1)
    if (!rule) return
    const detached = /^!\s*([^:\s]+)\s*$/.exec(text)?.[1]
    if (detached) {
      rule.detaches.add(detached.toLowerCase())
      return
    }
    const name = /^([^:\s]+)\s*:/.exec(text)?.[1]
    if (name) rule.sets.add(name.toLowerCase())
  })
  return rules
}

/**
 * The lower-cased names the site's own `/*` rules set.
 * @internal
 */
export function siteWideHeaders(text: string): Set<string> {
  return new Set(
    rulesOf(text.replace(/\r\n/g, '\n').split('\n'))
      .filter(rule => rule.path === '/*')
      .flatMap(rule => [...rule.sets])
  )
}

/** A rule path's literal start, before any splat or placeholder. */
const literalStart = (path: string): string => path.split(/[*:]/)[0] ?? ''

/** Whether two rule paths may match the same request: one's literal start begins the other's. */
const mayOverlap = (a: string, b: string): boolean => {
  const [x, y] = [literalStart(a), literalStart(b)]
  return x.startsWith(y) || y.startsWith(x)
}

/** How many rules a `_headers` text has: Cloudflare reads the first 100 and ignores the rest. */
export function ruleCount(text: string): number {
  return rulesOf(text.replace(/\r\n/g, '\n').split('\n')).length
}

/** Cloudflare's cap on `_headers` rules. */
export const MAX_HEADER_RULES = 100

/**
 * The baseline with a site's changes, in the baseline's order then the site's additions.
 * @internal
 */
export function baselineWith(changes: BaselineChanges = {}): Record<string, string> {
  const out: Record<string, string> = {}
  const changed = new Map(
    Object.entries(changes).map(([name, value]) => [name.toLowerCase(), value])
  )
  for (const [name, value] of Object.entries(BASELINE_HEADERS)) {
    const change = changed.get(name.toLowerCase())
    changed.delete(name.toLowerCase())
    if (change === false) continue
    out[name] = change ?? value
  }
  for (const [name, value] of Object.entries(changes))
    if (value !== false && changed.has(name.toLowerCase())) out[name] = value
  return out
}

/**
 * The site's `_headers` text with the baseline in front, under `/*`.
 *
 * - A header the site's own `/*` rule already sets is left to the site: two
 *   rules that set the same header are joined with a comma, so the baseline
 *   steps aside rather than doubling it.
 * - A rule for some other path that sets a baseline header (Vellum's app sets
 *   its own `Permissions-Policy`, say) gets a `! Name` line first, so its value
 *   replaces the baseline's instead of joining it. Only the first of the
 *   site's rules that may match the same paths gets one: a detach removes
 *   every earlier value, the site's own too, so a later overlapping rule
 *   still joins the first as it did before.
 *
 * The site's text is kept as it is, lines and comments included.
 */
export function withBaseline(own = '', changes: BaselineChanges = {}): string {
  const lines = own.replace(/\r\n/g, '\n').split('\n')
  const rules = rulesOf(lines)
  const siteWide = siteWideHeaders(own)
  const baseline = Object.entries(baselineWith(changes)).filter(
    ([name]) => !siteWide.has(name.toLowerCase())
  )
  if (baseline.length === 0) return own
  const sent = new Map(baseline.map(([name]) => [name.toLowerCase(), name]))

  // Which header each narrower rule detaches: the baseline's, unless an earlier
  // rule of the site's that may match the same paths already set (or detached) it.
  const narrower = rules.filter(rule => rule.path !== '/*')
  const detaches = narrower.map((rule, at) =>
    [...rule.sets].filter(
      name =>
        sent.has(name) &&
        !rule.detaches.has(name) &&
        !narrower
          .slice(0, at)
          .some(
            earlier =>
              (earlier.sets.has(name) || earlier.detaches.has(name)) &&
              mayOverlap(earlier.path, rule.path)
          )
    )
  )
  // Detach lines go in after each path line, last rule first so the indices hold.
  for (let at = narrower.length - 1; at >= 0; at--) {
    const rule = narrower[at]
    const names = detaches[at] ?? []
    if (rule && names.length > 0)
      lines.splice(rule.line + 1, 0, ...names.map(name => `  ! ${sent.get(name)}`))
  }

  const head = [
    '# The Kith.town baseline (@kithtown/astro/headers). No CSP: that is each',
    "# site's own, in its _headers.",
    '/*',
    ...baseline.map(([name, value]) => `  ${name}: ${value}`)
  ].join('\n')
  const rest = lines.join('\n').replace(/^\n+/, '')
  return rest.trim() === '' ? `${head}\n` : `${head}\n\n${rest}${rest.endsWith('\n') ? '' : '\n'}`
}

/**
 * Script types `script-src` never gates: data blocks the browser does not run (JSON, JSON-LD).
 * A speculation-rules block is not here: a policy with hashes ignores
 * `'inline-speculation-rules'`, so it is hashed like a script.
 */
const DATA_SCRIPT_TYPES = new Set(['application/json', 'application/ld+json'])

/** A script's type as `script-src` reads it: the MIME essence, lower-cased; '' when unset. */
const typeOf = (attrs: string): string =>
  (
    /(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))/i
      .exec(attrs)
      ?.slice(1)
      .find(v => v !== undefined) ?? ''
  )
    .split(';')[0]
    ?.trim()
    .toLowerCase() ?? ''

/** The body of every `<script>` with no `src` whose type `script-src` gates, in page order. */
export function executableInlineScripts(html: string): string[] {
  return (
    [...html.matchAll(/<script(?=[\s/>])([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
      .filter(([, attrs = '']) => !/(?:^|\s)src\s*=/i.test(attrs))
      .filter(([, attrs = '']) => !DATA_SCRIPT_TYPES.has(typeOf(attrs)))
      // The browser hashes the text as the HTML parser leaves it: every CR LF and lone CR a LF.
      .map(([, , body = '']) => body.replace(/\r\n?/g, '\n'))
  )
}

/**
 * A script body's CSP source: `'sha256-…'`, the base64 SHA-256 of its UTF-8 text.
 * @internal
 */
export function scriptHash(body: string): string {
  return `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`
}

/** The directives a `<script>` element is checked against: `script-src-elem` wins where it is set. */
const SCRIPT_DIRECTIVES = new Set(['script-src', 'script-src-elem'])

/**
 * `headers` (a `_headers` file's text) with `hashes` added to the `script-src` and
 * `script-src-elem` of every `Content-Security-Policy` (and `-Report-Only`) line, sorted and
 * without repeats. Throws when no policy has a `script-src`, since the hashes would have nowhere
 * to go; when a policy limits scripts with `default-src` alone; and when one keeps
 * `'unsafe-inline'`, which a browser ignores once a hash is listed, so every inline script the
 * build did not hash would stop running.
 * @internal
 */
export function withScriptHashes(headers: string, hashes: readonly string[]): string {
  const sorted = [...new Set(hashes)].sort()
  let found = false
  const lines = headers
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(line => {
      const policy = /^(\s*Content-Security-Policy(?:-Report-Only)?\s*:)(.*)$/i.exec(line)
      if (!policy) return line
      const [, head = '', body = ''] = policy
      const names = body.split(';').map(part => part.trim().split(/\s+/)[0]?.toLowerCase() ?? '')
      // A policy that limits scripts through default-src alone would block every inline script.
      if (names.includes('default-src') && !names.some(name => SCRIPT_DIRECTIVES.has(name)))
        throw new Error(
          `a policy limits scripts with default-src alone, so its inline scripts get no hashes: give it a script-src (${line.trim()})`
        )
      const directives = body.split(';').map(part => {
        const words = part.trim().split(/\s+/)
        const name = words[0]?.toLowerCase() ?? ''
        if (!SCRIPT_DIRECTIVES.has(name)) return part
        found ||= name === 'script-src'
        if (words.some(word => word.toLowerCase() === "'unsafe-inline'"))
          throw new Error(
            `${name} keeps 'unsafe-inline', which a browser ignores once a hash is listed: drop it`
          )
        const added = sorted.filter(hash => !words.includes(hash))
        const leading = /^\s*/.exec(part)?.[0] ?? ''
        const trailing = /\s*$/.exec(part)?.[0] ?? ''
        return `${leading}${[...words, ...added].join(' ')}${trailing}`
      })
      return `${head}${directives.join(';')}`
    })
  if (!found) throw new Error('_headers has no Content-Security-Policy script-src')
  return lines.join('\n')
}

/** How the build names the inline scripts its pages run in the site's CSP. */
export interface CspOptions {
  /**
   * Add a hash of every executable inline script the build's pages carry (Astro's island
   * runtime and directives, a speculation-rules block) to `script-src` in `_headers`, so the
   * policy needs no `'unsafe-inline'` and an inline script the build did not write is blocked.
   */
  readonly hashInlineScripts: true
  /**
   * The most distinct inline scripts the build may hash; more fails the build, since it means a
   * page inlines a script of its own, which should load by URL. Default 12: Astro's runtime and
   * its directives, with room to spare.
   */
  readonly maxInlineScripts?: number
}

/**
 * The default `maxInlineScripts`.
 * @internal
 */
export const MAX_INLINE_SCRIPTS = 12

/**
 * The distinct executable inline scripts across `pages`' HTML, and any problem: more than
 * `max` of them.
 * @internal
 */
export function inlineScriptsOf(
  pages: readonly string[],
  max: number = MAX_INLINE_SCRIPTS
): { scripts: string[]; problems: string[] } {
  const scripts = [...new Set(pages.flatMap(executableInlineScripts))]
  return {
    scripts,
    problems:
      scripts.length > max
        ? [
            `${scripts.length} distinct inline scripts (at most ${max}): load a page's own script by URL`
          ]
        : []
  }
}
