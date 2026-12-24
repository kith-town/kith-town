/**
 * The repo half of "can an error be reported at all?". Workers Issues needs
 * nothing in a Worker's code, so the ways to go blind are all wiring: a
 * Worker without Issues on, a page that never starts its reporter, a Worker
 * that never routes the report, a CSP that blocks it before it leaves the
 * page. Each looks exactly like a healthy site with no errors.
 *
 * Each function takes what a site's gate read from disk and returns one line
 * per problem, an empty list when the wiring holds. Hand TypeScript in as
 * parsed code (e.g. `new Bun.Transpiler().transformSync`), never raw text, so a
 * call that is commented out does not count.
 */

/**
 * Where the browser posts its reports, as `@kithtown/worker/errors` names it. Written out, so the
 * gates need no server package; `scripts/kit-usage.test.ts` holds the two equal.
 */
export const ERROR_REPORT_PATH = '/__errors'

/** The slice of a `wrangler.jsonc` the check reads. */
export interface WranglerObservability {
  observability?: {
    enabled?: boolean
    issues?: { enabled?: boolean }
    traces?: { enabled?: boolean }
  }
  upload_source_maps?: boolean
}

export interface WranglerOptions {
  /** Also require traces (request timings across bindings), as every JRVS.works Worker does. Default `false`. */
  traces?: boolean | undefined
  /** The file each problem names. Default `wrangler.jsonc`. */
  file?: string | undefined
}

/**
 * A Worker whose errors would reach nothing, or whose slow requests can't be
 * traced: one line per missing setting.
 */
export function wranglerProblems(
  app: string,
  config: WranglerObservability,
  options: WranglerOptions = {}
): string[] {
  const file = options.file ?? 'wrangler.jsonc'
  const problems: string[] = []
  if (config.observability?.enabled !== true)
    problems.push(`${app}: ${file} does not turn on "observability" (Workers Logs)`)
  if (config.observability?.issues?.enabled !== true)
    problems.push(
      `${app}: ${file} does not turn on "observability.issues", so its errors are grouped by nothing`
    )
  if (config.upload_source_maps !== true)
    problems.push(
      `${app}: ${file} does not set "upload_source_maps", so its issues point at the bundle`
    )
  if (options.traces === true && config.observability?.traces?.enabled !== true)
    problems.push(
      `${app}: ${file} does not turn on "observability.traces", so a slow request can't be followed`
    )
  return problems
}

/** Where the browser looks when a directive is missing, in order. */
const FALLBACKS: Readonly<Record<string, readonly string[]>> = {
  'script-src-elem': ['script-src', 'default-src'],
  'script-src-attr': ['script-src', 'default-src']
}

/**
 * The source list of a policy's `name` directive, or `null` when it has none.
 * Directive names are case-insensitive; a fetch directive the policy leaves
 * out falls back to `default-src`, as the browser does.
 */
export function cspDirective(policy: string, name: string): string[] | null {
  const directives = policy.split(';').map(part => part.trim().split(/\s+/))
  const named = (wanted: string) =>
    directives.find(([directiveName]) => directiveName?.toLowerCase() === wanted)
  const wanted = name.toLowerCase()
  const chain = FALLBACKS[wanted] ?? (wanted.endsWith('-src') ? ['default-src'] : [])
  for (const candidate of [wanted, ...chain]) {
    const directive = named(candidate)
    if (directive) return directive.slice(1)
  }
  return null
}

/**
 * Cloudflare Web Analytics' two origins, by the directive that must allow
 * each: the edge-injected beacon loads from the first and posts to the second.
 */
export const WEB_ANALYTICS_SOURCES: readonly (readonly [string, string])[] = [
  // A `<script>` element: `script-src-elem`, else `script-src`, else `default-src`.
  ['script-src-elem', 'https://static.cloudflareinsights.com'],
  ['connect-src', 'https://cloudflareinsights.com']
]

export interface CspOptions {
  /** Also require Cloudflare Web Analytics' origins. Default `true`. */
  webAnalytics?: boolean | undefined
}

/** CSP directive names, for telling a comma that joins two policies from one inside a source. */
const DIRECTIVES =
  'base-uri|block-all-mixed-content|child-src|connect-src|default-src|fenced-frame-src|font-src|form-action|frame-ancestors|frame-src|img-src|manifest-src|media-src|navigate-to|object-src|prefetch-src|report-sha256|report-to|report-uri|require-trusted-types-for|sandbox|script-src|script-src-attr|script-src-elem|style-src|style-src-attr|style-src-elem|trusted-types|upgrade-insecure-requests|webrtc|worker-src'

/**
 * Problems with a `_headers` file's Content-Security-Policy. A browser enforces
 * every policy a response carries at once (each matching block's, and each part
 * of a comma-joined header), and a policy that leaves a directive out (with no
 * `default-src`) restricts nothing there. So:
 *
 * - a policy that restricts `connect-src` must name `'self'`, where reports post
 *   (the check asks for the keyword itself), and one that restricts where the
 *   Web Analytics beacon loads or posts must admit it, unless turned off (the
 *   edge injects it, so nothing in the source names it);
 * - some policy must restrict `connect-src`, or reports are unguarded: the
 *   site-wide `/*` block's, which reaches every path, or else each listed
 *   block's own (only `/*` counts as covering another block, and without it a
 *   path no block lists is not checked);
 * - a block that detaches the site-wide policy (`! Content-Security-Policy`)
 *   must restrict `connect-src` itself.
 *
 * Path lines start in the first column and header lines are indented, as
 * Cloudflare reads them; sources are matched exactly, so name the origins.
 */
export function cspProblems(path: string, headers: string, options: CspOptions = {}): string[] {
  // Path → its policies. Header lines before any path line (a bare policy, as
  // a test writes one) form the '' block.
  const blocks = new Map<string, string[]>()
  const detached = new Set<string>()
  let block = ''
  for (const line of headers.split(/\r?\n/)) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue
    if (/^(\/|https?:\/\/)/.test(line)) {
      block = line.trim()
      continue
    }
    if (/^\s*!\s*Content-Security-Policy\s*$/i.test(line)) detached.add(block)
    const value = line.match(/^\s*Content-Security-Policy\s*:\s*(.*)$/i)?.[1]
    if (value === undefined) continue
    const policies = blocks.get(block) ?? []
    policies.push(
      ...value
        .split(new RegExp(`,(?=\\s*(?:${DIRECTIVES})(?:\\s|;|$))`, 'i'))
        .map(part => part.trim())
        .filter(Boolean)
    )
    blocks.set(block, policies)
  }
  const all = [...blocks.values()].flat()
  if (all.length === 0)
    return [`${path} declares no Content-Security-Policy: error reports are unguarded`]
  /** A directive's sources, lower-cased (keywords and hosts are case-insensitive). */
  const sourcesOf = (policy: string, name: string): string[] | null =>
    cspDirective(policy, name)?.map(source => source.toLowerCase()) ?? null
  const guards = (name: string): boolean =>
    (blocks.get(name) ?? []).some(policy => sourcesOf(policy, 'connect-src') !== null)
  const problems = new Set<string>()
  for (const policy of all) {
    const connectSrc = sourcesOf(policy, 'connect-src')
    if (connectSrc !== null && !connectSrc.includes("'self'"))
      problems.add(`${path}: CSP connect-src does not allow 'self', so error reports are blocked`)
    if (options.webAnalytics ?? true) {
      for (const [name, source] of WEB_ANALYTICS_SOURCES) {
        const sources = sourcesOf(policy, name)
        if (sources !== null && !sources.includes(source))
          problems.add(
            `${path}: CSP ${name} does not allow ${source}, so Web Analytics records nothing`
          )
      }
    }
  }
  const siteWide = guards('/*')
  for (const name of new Set([...blocks.keys(), ...detached])) {
    if (guards(name) || (siteWide && !detached.has(name))) continue
    problems.add(
      name === ''
        ? `${path}: a Content-Security-Policy has no connect-src: error reports are unguarded`
        : `${path}: ${name} gets no Content-Security-Policy with a connect-src${detached.has(name) && siteWide ? ' (it detaches the /* one)' : ''}: error reports there are unguarded`
    )
  }
  return [...problems]
}

/** The parsed source of the files the browser half of reporting runs through. */
export interface WiringSources {
  /** The site's observability module. */
  module: { path: string; code: string | null }
  /** Every entry that must call `init`, by path. */
  entries: readonly { path: string; code: string | null }[]
  /** The Worker module that routes requests. */
  worker: { path: string; code: string | null }
  /** The call each entry must make. Default `initBrowserObservability`. */
  initCall?: string | undefined
}

/** Whether `code` calls `name(`, the name matched literally. */
function calls(code: string, name: string): boolean {
  const literal = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^\\w$])${literal}\\(`).test(code)
}

/**
 * Whether the module posts to `ERROR_REPORT_PATH`, every entry calls its init
 * (an init never called is no init) and the Worker calls `handleErrorReport`
 * (a report the Worker does not route is a 404 nobody sees).
 */
export function wiringProblems(sources: WiringSources): string[] {
  const problems: string[] = []
  const init = sources.initCall ?? 'initBrowserObservability'
  const { module, worker } = sources
  if (module.code === null) problems.push(`observability module missing at ${module.path}`)
  else if (!/\bERROR_REPORT_PATH\b/.test(module.code) && !module.code.includes(ERROR_REPORT_PATH))
    problems.push(`${module.path} does not post to ERROR_REPORT_PATH`)
  for (const entry of sources.entries) {
    if (entry.code === null) problems.push(`entry missing at ${entry.path}`)
    else if (!calls(entry.code, init)) problems.push(`${entry.path} never calls ${init}()`)
  }
  if (worker.code === null) problems.push(`no Worker routes at ${worker.path}`)
  else if (!/\bhandleErrorReport\(/.test(worker.code))
    problems.push(`${worker.path} never calls handleErrorReport(), so browser errors reach nothing`)
  return problems
}
