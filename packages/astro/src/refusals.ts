/**
 * Build refusals: checks over the finished site that stop a broken build
 * from looking like a finished one. Each reads the written HTML, so it sees
 * exactly what would deploy, and reports every problem rather than the first.
 */

import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

/** A page's head field a site can require on every page. */
export type HeadField = 'title' | 'description' | 'canonical' | 'og:image'

export interface RefuseOptions {
  /**
   * Every same-site link and asset (`href`, `src`) must reach a built file, a
   * redirect, an on-demand route or a path under `allow`. Default on.
   */
  deadLinks?:
    | boolean
    | {
        allow?: readonly string[]
        /**
         * Which paths the server answers, in place of the on-demand routes'
         * own patterns: a catch-all route (a Worker's miss handler) would
         * pass every link, and an app whose shell answers every path under
         * its root tells a page from a miss only by its route tree. Gets the
         * path without Astro's `base`. Redirects still count.
         */
        onDemand?: (path: string) => boolean
      }
  /** No same-site link may name a UUID where a slug belongs. Default on. */
  uuidLinks?: boolean
  /** The home page must exist and link a stylesheet (and, with `script`, a module script). Default on. */
  home?: boolean | { stylesheet?: boolean; script?: boolean }
  /**
   * The build must have a 404 page, `404.html`: the file Static Assets'
   * `404-page` handling and a Worker's miss (`@kithtown/worker`'s
   * `notFoundPage`) serve. Off by default; `true` turns it on.
   */
  notFound?: boolean
  /** Fields every page's head must carry. Default `{ require: ['title'] }`. */
  head?:
    | boolean
    | {
        require?: readonly HeadField[]
        ignore?: readonly string[]
        /**
         * No two pages may share a title or a description. Off by default;
         * `true` turns it on, `allow` names routes (with all under them) that
         * may share: the pages of one long list. A page kept out of search
         * (`noindex`), or whose canonical is another page, never counts.
         */
        unique?: boolean | { allow?: readonly string[] }
      }
  /**
   * Route prefixes whose pages no check reads: pages the site builds for
   * another host (a script moves them there), whose links reach that host's
   * files. Links to them from other pages are still checked.
   */
  ignore?: readonly string[]
}

/** A built HTML page: its route (`/spells/fireball/`) and its markup. */
export interface BuiltPage {
  route: string
  html: string
}

/** What the checks know about the site besides its pages. */
export interface SiteFacts {
  /** The site's origin, so absolute links to it count as same-site. */
  site?: string | undefined
  /** Astro's `base` without its trailing slash (`/srd`), when the site has one. */
  base?: string | undefined
  /** Astro's `trailingSlash`: with `never`, a page's URL has no closing slash, and relative links resolve from there. */
  trailingSlash?: 'always' | 'never' | 'ignore' | undefined
  /** Every file in the build, as served paths (`/assets/app.css`). */
  files: ReadonlySet<string>
  /** Redirect sources, as routes. */
  redirects: ReadonlySet<string>
  /** Routes served on demand by the server, which no file stands for. */
  onDemand: readonly PathMatcher[]
  /**
   * Other paths the site serves that no file stands for: redirects with
   * params or a splat, and files written after the checks run (the sitemap).
   * Unlike `onDemand`, a site's own `deadLinks.onDemand` never replaces these.
   */
  served?: readonly PathMatcher[]
}

/** A route's matcher: a `RegExp`, or anything with its `test`. */
export interface PathMatcher {
  test(path: string): boolean
}

/** Thrown by a refused build, with every problem found. */
export class BuildRefusal extends Error {
  readonly problems: readonly string[]
  constructor(problems: readonly string[]) {
    const shown = problems.slice(0, 25)
    const more =
      problems.length > shown.length ? `\n- …and ${problems.length - shown.length} more` : ''
    super(`[kithtown] refusing to finish the build:\n- ${shown.join('\n- ')}${more}`)
    this.name = 'BuildRefusal'
    this.problems = problems
  }
}

/** Extensions that mark a file, not a page: a slug such as `2.0a` stays a page. */
export const FILE_EXTENSIONS: ReadonlySet<string> = new Set(
  'json txt md xml html css js mjs map svg png jpg jpeg gif webp avif ico pdf zip webmanifest woff woff2'.split(
    ' '
  )
)

/** Whether a path ends in a file's extension. */
export function isFilePath(path: string): boolean {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase()
  return ext !== undefined && FILE_EXTENSIONS.has(ext)
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

/** Reads every file under a build directory, returning its served paths and its HTML pages. */
export async function readBuild(dir: string): Promise<{ files: Set<string>; pages: BuiltPage[] }> {
  const files = new Set<string>()
  const pages: BuiltPage[] = []
  const walk = async (folder: string): Promise<void> => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const full = join(folder, entry.name)
      if (entry.isDirectory()) await walk(full)
      else {
        const path = `/${relative(dir, full).split(sep).join('/')}`
        files.add(path)
        if (path.endsWith('.html'))
          pages.push({ route: routeOfFile(path), html: await readFile(full, 'utf8') })
      }
    }
  }
  if ((await stat(dir)).isDirectory()) await walk(dir)
  pages.sort((a, b) => a.route.localeCompare(b.route))
  return { files, pages }
}

/** The route a built HTML file serves: `/a/index.html` is `/a/`, `/404.html` is `/404`. */
export function routeOfFile(path: string): string {
  if (path.endsWith('/index.html')) return path.slice(0, -'index.html'.length)
  return path.slice(0, -'.html'.length)
}

/** Whether a page is an HTML redirect Astro wrote (`<meta http-equiv="refresh">`). */
export function isRedirectPage(html: string): boolean {
  return /<meta\s+http-equiv=["']?refresh/i.test(html)
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  nbsp: '\u00a0',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>'
}

/** An attribute value's character references, decoded in one pass. */
const decode = (value: string): string =>
  value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] !== '#') return ENTITIES[ref.toLowerCase()] ?? whole
    const code =
      ref[1] === 'x' || ref[1] === 'X' ? Number.parseInt(ref.slice(2), 16) : Number(ref.slice(1))
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })

/**
 * The URLs of a `srcset`, as the HTML spec reads it: a URL runs to
 * whitespace (commas inside it belong to it, except trailing ones), and a
 * comma after a descriptor or a URL's trailing comma ends a candidate, so
 * `a.png 1x,b.png 2x` and `a.png, b.png` are two candidates each.
 */
export function srcsetUrls(srcset: string): string[] {
  const urls: string[] = []
  let at = 0
  while (at < srcset.length) {
    const start = /[^\s,]/.exec(srcset.slice(at))
    if (!start) break
    at += start.index
    const url = /^\S+/.exec(srcset.slice(at))?.[0] ?? ''
    at += url.length
    const trimmed = url.replace(/,+$/, '')
    if (trimmed !== '') urls.push(trimmed)
    // A URL that ended in a comma ended its candidate; otherwise skip its descriptor.
    if (trimmed === url) {
      const comma = srcset.indexOf(',', at)
      at = comma === -1 ? srcset.length : comma + 1
    }
  }
  return urls
}

/** An opening tag, with `>` allowed inside quoted attribute values. */
const TAG = /<[a-z][a-z0-9-]*(?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*\s*\/?>/gi

/** A tag's attributes, in order, names lower-cased; text inside a quoted value is never read as one. */
export function attributes(tag: string): [name: string, value: string][] {
  const body = tag.replace(/^<[a-z][a-z0-9-]*/i, '')
  const found: [string, string][] = []
  for (const match of body.matchAll(/([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    found.push([(match[1] ?? '').toLowerCase(), match[2] ?? match[3] ?? match[4] ?? ''])
  }
  return found
}

/** Every `href`, `src`, `poster` and `srcset` URL in a page, outside scripts and styles, entity-decoded. */
export function linksIn(html: string): string[] {
  const markup = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, m => m.slice(0, m.indexOf('>') + 1))
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    // Raw text: markup shown inside these is not markup.
    .replace(/<(textarea|title)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
  const links: string[] = []
  for (const tag of markup.matchAll(TAG)) {
    for (const [name, value] of attributes(tag[0]))
      if (name === 'href' || name === 'src' || name === 'poster') links.push(decode(value.trim()))
      else if (name === 'srcset') links.push(...srcsetUrls(decode(value)))
  }
  return links
}

/**
 * A link's same-site path (no query or fragment, percent-decoded), or `null`
 * for another site, a fragment alone, or a scheme such as `mailto:`.
 */
export function sitePath(link: string, pageRoute: string, site?: string): string | null {
  if (link === '' || link.startsWith('#')) return null
  const base = new URL(pageRoute, 'http://kithtown.invalid')
  let url: URL
  try {
    url = new URL(link, base)
  } catch {
    return null
  }
  const same =
    url.origin === base.origin ||
    (site !== undefined && URL.canParse(site) && url.origin === new URL(site).origin)
  if (!same) return null
  // Each segment decoded whole, `%23` included, as the build names its files.
  return url.pathname
    .split('/')
    .map(segment => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    })
    .join('/')
}

const allowed = (path: string, allow: readonly string[]): boolean =>
  allow.some(
    prefix => path === prefix || path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)
  )

/** The sources of a `_redirects` file (Cloudflare's and Netlify's format), without the base. */
export interface RedirectsFile {
  /** Exact sources, as written. */
  sources: Set<string>
  /** Sources with a splat (`*`) or a placeholder (`:slug`). */
  patterns: RegExp[]
}

/**
 * Reads a `_redirects` file: one rule a line, `source destination [status]`,
 * `#` comments. Only redirects (a 3xx status, or none) count: a rewrite or a
 * not-found rule says nothing about whether a page is there. A source outside
 * Astro's `base` is left out, as is one that is not a path.
 */
export function redirectsFile(text: string, base?: string): RedirectsFile {
  const sources = new Set<string>()
  const patterns: RegExp[] = []
  for (const line of text.split('\n')) {
    const [source = '', destination = '', status = '301', ...rest] = line.trim().split(/\s+/)
    if (!source.startsWith('/') || source.startsWith('//')) continue
    // Only a plain redirect moves a path: not a rewrite (200, a shell that answers
    // everything), a custom not-found page (404), or a rule with query or conditions.
    if (!/^(?:\/|https?:)/.test(destination) || !/^30[12378]!?$/.test(status) || rest.length > 0)
      continue
    const path = withoutBase(source, base)
    if (path === undefined) continue
    if (!/[*:]/.test(path)) {
      sources.add(path)
      continue
    }
    const pattern = path
      .split('/')
      .map(segment =>
        segment.startsWith(':')
          ? '[^/]+'
          : segment
              .split('*')
              .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
              .join('.*')
      )
      .join('/')
    patterns.push(new RegExp(`^${pattern}$`))
  }
  return { sources, patterns }
}

/** Whether a path is served by the build: a file, a folder's index, or a redirect. */
export function reaches(path: string, facts: SiteFacts, allow: readonly string[] = []): boolean {
  const bare = path.replace(/\/+$/, '')
  if (facts.files.has(path)) return true
  if (facts.files.has(`${bare}/index.html`) || facts.files.has(`${bare}.html`)) return true
  if (path === '/' && facts.files.has('/index.html')) return true
  if (facts.redirects.has(path) || facts.redirects.has(bare) || facts.redirects.has(`${bare}/`))
    return true
  if (allowed(path, allow)) return true
  return [...facts.onDemand, ...(facts.served ?? [])].some(
    pattern => pattern.test(path) || pattern.test(bare) || pattern.test(`${bare}/`)
  )
}

/**
 * A same-site path with the site's `base` taken off, or `undefined` when it
 * lies outside the base (where the site serves nothing).
 */
export function withoutBase(path: string, base: string | undefined): string | undefined {
  if (!base) return path
  if (path === base) return '/'
  return path.startsWith(`${base}/`) ? path.slice(base.length) : undefined
}

/** A built page's route as the browser sees it, with the base in front. */
const servedRoute = (route: string, base: string | undefined, trailingSlash?: string): string => {
  if (trailingSlash !== 'never') return `${base ?? ''}${route}`
  // With `never`, the home page under a base is `/srd`, and links resolve from `/`.
  if (route === '/') return base ? base : '/'
  return `${base ?? ''}${route.replace(/\/+$/, '')}`
}

const ignored = (route: string, ignore: readonly string[]): boolean =>
  ignore.some(
    prefix => route === prefix || route.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)
  )

/** Same-site links that reach nothing, as `page → link`. */
export function deadLinks(
  pages: readonly BuiltPage[],
  facts: SiteFacts,
  allow: readonly string[] = []
): string[] {
  const problems: string[] = []
  for (const page of pages) {
    if (isRedirectPage(page.html)) continue
    const seen = new Set<string>()
    for (const link of linksIn(page.html)) {
      const served = sitePath(
        link,
        servedRoute(page.route, facts.base, facts.trailingSlash),
        facts.site
      )
      if (served === null || seen.has(served)) continue
      seen.add(served)
      const path = withoutBase(served, facts.base)
      // An allowed path outside the base is another app on the same origin.
      if (path === undefined && allowed(served, allow)) continue
      if (path === undefined)
        problems.push(`link outside the base ${facts.base}: ${page.route} → ${link}`)
      else if (!reaches(path, facts, allow)) problems.push(`dead link: ${page.route} → ${link}`)
    }
  }
  return problems
}

/** Same-site page links whose path names a UUID: entity links use slugs. Files (an upload's `<uuid>.webp`) pass. */
export function uuidLinks(
  pages: readonly BuiltPage[],
  facts: Pick<SiteFacts, 'site' | 'base' | 'trailingSlash'> = {},
  allow: readonly string[] = []
): string[] {
  const problems: string[] = []
  for (const page of pages) {
    if (isRedirectPage(page.html)) continue
    for (const link of new Set(linksIn(page.html))) {
      const served = sitePath(
        link,
        servedRoute(page.route, facts.base, facts.trailingSlash),
        facts.site
      )
      if (served === null) continue
      // Another app on the origin keeps its own addresses; `allow` reads as it does for dead links.
      const path = withoutBase(served, facts.base)
      if (path === undefined || allowed(path, allow)) continue
      if (UUID.test(path) && !isFilePath(path))
        problems.push(`UUID in a link (use the slug): ${page.route} → ${link}`)
    }
  }
  return problems
}

/**
 * The 404 page's problem: the build has no `404.html`. A route the server
 * renders at `/404` doesn't count: the asset server and `notFoundPage` read
 * the file.
 */
export function notFoundProblems(facts: Pick<SiteFacts, 'files'>): string[] {
  return facts.files.has('/404.html')
    ? []
    : ['the build has no 404 page (404.html): add src/pages/404.astro, prerendered']
}

/** The home page's problems: missing, or linking no stylesheet (or no module script, when asked). */
export function homeProblems(
  pages: readonly BuiltPage[],
  { stylesheet = true, script = false }: { stylesheet?: boolean; script?: boolean } = {},
  onDemand: readonly PathMatcher[] = []
): string[] {
  const home = pages.find(page => page.route === '/')
  if (home && isRedirectPage(home.html)) return []
  // A home page the server renders on request has no file to read.
  if (!home)
    return onDemand.some(pattern => pattern.test('/'))
      ? []
      : ['the build has no home page (index.html)']
  const problems: string[] = []
  if (
    stylesheet &&
    !/<link\b[^>]*\brel=["']?stylesheet/i.test(home.html) &&
    !/<style\b/i.test(home.html)
  )
    problems.push('the home page links no stylesheet and has no <style>: an unstyled build')
  if (script && !/<script\b[^>]*\btype=["']?module/i.test(home.html))
    problems.push('the home page loads no module script: an inert build')
  return problems
}

const attr = (tag: string, name: string): string | undefined =>
  attributes(tag).find(([key]) => key === name)?.[1]

/** What a page's head says. */
function readHead(html: string): {
  readonly title: string
  readonly metas: readonly string[]
  readonly links: readonly string[]
} {
  // The head's own tags: not an inline SVG's or a template's, and not commented out.
  const head = (/<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1] ?? '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(svg|template)(?=[\s/>])[^>]*>[\s\S]*?<\/\1>/gi, '')
  const tags = [...head.matchAll(TAG)].map(m => m[0])
  const metas = tags.filter(tag => /^<meta\b/i.test(tag))
  const links = tags.filter(tag => /^<link\b/i.test(tag))
  const title = decode(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? '')
    .replace(/[\s\u00a0\u200b]+/g, ' ')
    .trim()
  return { title, metas, links }
}

/** The content of the first `<meta name="…">` of this name. */
const named = (metas: readonly string[], name: string): string =>
  attr(metas.find(tag => attr(tag, 'name')?.toLowerCase() === name) ?? '', 'content')?.trim() ?? ''

/** Which of `fields` a page's head is missing. */
export function missingHead(html: string, fields: readonly HeadField[]): HeadField[] {
  const { title, metas, links } = readHead(html)
  const meta = (key: 'name' | 'property', value: string): boolean =>
    metas.some(
      tag => attr(tag, key)?.toLowerCase() === value && (attr(tag, 'content') ?? '').trim() !== ''
    )
  const has: Record<HeadField, () => boolean> = {
    title: () => title !== '',
    description: () => meta('name', 'description'),
    canonical: () =>
      links.some(
        tag => attr(tag, 'rel')?.toLowerCase() === 'canonical' && (attr(tag, 'href') ?? '') !== ''
      ),
    'og:image': () => meta('property', 'og:image')
  }
  return fields.filter(field => !has[field]())
}

/** Pages whose head misses a required field, as `page: fields`. */
export function headProblems(
  pages: readonly BuiltPage[],
  fields: readonly HeadField[],
  ignore: readonly string[] = []
): string[] {
  const problems: string[] = []
  for (const page of pages) {
    if (isRedirectPage(page.html) || ignored(page.route, ignore)) continue
    const missing = missingHead(page.html, fields)
    if (missing.length > 0) problems.push(`head of ${page.route} has no ${missing.join(', ')}`)
  }
  return problems
}

/** Titles and descriptions more than one page has. One whose canonical is another page never counts. */
export function sharedHeads(
  pages: readonly BuiltPage[],
  ignore: readonly string[] = [],
  facts: Pick<SiteFacts, 'site' | 'base'> = {}
): string[] {
  const bare = (route: string): string =>
    (withoutBase(route, facts.base) ?? route).replace(/\/$/, '')
  const seen = new Map<string, string[]>()
  for (const page of pages) {
    if (isRedirectPage(page.html) || ignored(page.route, ignore)) continue
    const { title, metas, links } = readHead(page.html)
    if (/\bnoindex\b/i.test(named(metas, 'robots'))) continue
    const canonical = links.find(tag => attr(tag, 'rel')?.toLowerCase() === 'canonical')
    const home = sitePath(attr(canonical ?? '', 'href') ?? '', page.route, facts.site)
    if (home !== null && bare(home) !== bare(page.route)) continue
    for (const [field, words] of [
      ['title', title],
      ['description', named(metas, 'description')]
    ] as const) {
      if (words === '') continue
      const key = `${field} "${words}"`
      seen.set(key, [...(seen.get(key) ?? []), page.route])
    }
  }
  return [...seen]
    .filter(([, routes]) => routes.length > 1)
    .map(([key, routes]) => `${routes.length} pages share the ${key}: ${routes.join(', ')}`)
}

/**
 * The facts the dead-link checks read: with `deadLinks.onDemand`, the site's
 * own answer stands for the on-demand routes. It never gets an empty path.
 */
export function linkFacts(facts: SiteFacts, deadLinks: RefuseOptions['deadLinks']): SiteFacts {
  const answers = typeof deadLinks === 'object' ? deadLinks.onDemand : undefined
  if (!answers) return facts
  return { ...facts, onDemand: [{ test: path => path !== '' && answers(path) }] }
}

/** Every refusal the options turn on, over a read build. */
export function refusals(
  built: readonly BuiltPage[],
  facts: SiteFacts,
  options: RefuseOptions = {}
): string[] {
  const problems: string[] = []
  const {
    deadLinks: dead = true,
    uuidLinks: uuid = true,
    home = true,
    head = true,
    notFound = false
  } = options
  const ignore = options.ignore ?? []
  // The home page is always read: the site has to have one.
  const pages = built.filter(page => page.route === '/' || !ignored(page.route, ignore))
  if (home !== false)
    problems.push(...homeProblems(pages, home === true ? {} : home, facts.onDemand))
  if (notFound) problems.push(...notFoundProblems(facts))
  if (head !== false) {
    const { require = ['title'], ignore = [], unique = false } = head === true ? {} : head
    problems.push(...headProblems(pages, require, ignore))
    if (unique !== false) {
      const allow = unique === true ? [] : (unique.allow ?? [])
      problems.push(...sharedHeads(pages, [...ignore, ...allow], facts))
    }
  }
  if (dead !== false)
    problems.push(
      ...deadLinks(pages, linkFacts(facts, dead), dead === true ? [] : (dead.allow ?? []))
    )
  if (uuid)
    problems.push(
      ...uuidLinks(pages, facts, dead === true || dead === false ? [] : (dead.allow ?? []))
    )
  return problems
}

/**
 * Redirects whose destination is on the site but reaches nothing in the
 * build. Destinations with params (`/spells/[slug]`) are left to Astro.
 */
export function redirectTargetProblems(
  redirects: Readonly<Record<string, string | { destination: string }>>,
  facts: SiteFacts,
  allow: readonly string[] = []
): string[] {
  const problems: string[] = []
  for (const [source, redirect] of Object.entries(redirects)) {
    const destination = typeof redirect === 'string' ? redirect : redirect.destination
    if (!destination.startsWith('/') || destination.startsWith('//') || destination.includes('['))
      continue
    const path = destination.split(/[?#]/)[0] ?? destination
    const inside = withoutBase(path, facts.base) ?? path
    if (allowed(path, allow) || allowed(inside, allow)) continue
    if (!reaches(inside, facts) && !reaches(path, facts))
      problems.push(`redirect ${source} goes to ${destination}, which the build does not serve`)
  }
  return problems
}
