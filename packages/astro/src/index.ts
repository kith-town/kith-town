/**
 * `@kithtown/astro`: the Astro integration for an SRD site. One line in
 * `astro.config` wires what every SRD site otherwise hand-writes:
 *
 *   - `/api/info.json` from the game config, `/llms.txt`, and any files the
 *     site makes (its dataset API), written into the build and answered by
 *     the dev server;
 *   - link preview images, drawn after the build and on request in dev;
 *   - the sitemap, with error pages, previews and files kept out;
 *   - redirects, checked for chains and loops;
 *   - the baseline response headers (`headers`), in front of the site's own
 *     `_headers`, whose CSP stays the site's;
 *   - a strict CSP (`csp`): every inline script the pages run, named by hash
 *     in the site's `script-src`;
 *   - build refusals: no home page or no stylesheet, no 404 page, dead
 *     same-site links, UUIDs where slugs belong, pages with no title.
 *
 * No game text lives here: the site passes its own config, data and drawer.
 */

import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sitemap from '@astrojs/sitemap'
import {
  type ApiInfoInput,
  apiInfo,
  INFO_PATH,
  jsonFile,
  type LlmsTxt,
  llmsTxt,
  agentUseSection,
  withoutAgentUse
} from '@kithtown/api'
import type { GameConfig } from '@kithtown/core'
import type { AstroIntegration, AstroIntegrationLogger } from 'astro'
import {
  collectFiles,
  contentType,
  type FileSource,
  fileIn,
  filePathProblems,
  reusable,
  serveDir,
  type Previews,
  type SiteFile,
  writeFiles,
  writePreviews
} from './files'
import type { BaselineChanges, CspOptions } from './headers'
import { writeBaselineHeaders, writeScriptHashes } from './headers-file'
import { type Redirect, redirectProblems } from './redirects'
import {
  BuildRefusal,
  linkFacts,
  type RefuseOptions,
  readBuild,
  redirectsFile,
  redirectTargetProblems,
  refusals
} from './refusals'
import { type SitemapOptions, sitemapFilter } from './sitemap'

export type { DirServer, FileBody, FileSource, Previews, PreviewSite, SiteFile } from './files'
export type { BaselineChanges, CspOptions } from './headers'
export {
  BASELINE_HEADERS,
  baselineWith,
  executableInlineScripts,
  inlineScriptsOf,
  MAX_HEADER_RULES,
  MAX_INLINE_SCRIPTS,
  ruleCount,
  scriptHash,
  siteWideHeaders,
  withBaseline,
  withScriptHashes
} from './headers'
export { contentType, pathProblem, serveDir } from './files'
export type { Redirect } from './redirects'
export { redirectProblems } from './redirects'
export type {
  BuiltPage,
  HeadField,
  PathMatcher,
  RedirectsFile,
  RefuseOptions,
  SiteFacts
} from './refusals'
export {
  BuildRefusal,
  deadLinks,
  headProblems,
  homeProblems,
  linkFacts,
  linksIn,
  missingHead,
  notFoundProblems,
  readBuild,
  redirectsFile,
  redirectTargetProblems,
  refusals,
  routeOfFile,
  sitePath,
  srcsetUrls,
  uuidLinks,
  withoutBase
} from './refusals'
export type { SitemapOptions } from './sitemap'
export { ALWAYS_EXCLUDED, sitemapFilter } from './sitemap'

/** The part of a game config the integration needs when it serves no `/api/info.json`. */
export type GameSite = Pick<GameConfig, 'name' | 'site'>

/** Whether a game is a whole config, which `/api/info.json` is made from. */
const isGameConfig = (game: GameConfig | GameSite): game is GameConfig =>
  'editions' in game && 'books' in game && 'licence' in game

const INFO_NEEDS_CONFIG =
  '/api/info.json is made from the whole game config (defineGame): pass it, or info: false'

/** What `/api/info.json` says beyond the game config. `false` serves none. */
export type InfoOptions = Omit<ApiInfoInput, 'site' | 'name' | 'game'> & {
  name?: string | undefined
}

/**
 * `/llms.txt` as a file the site keeps by hand (its text, written as it is),
 * or in llmstxt.org parts, with the pages the sitemap lists after it.
 */
export interface LlmsOptions {
  /** The file: llmstxt.org parts, or text written as it is. */
  text: LlmsTxt | string
  /**
   * A last section under this heading, one line per page the sitemap lists
   * (its URL, in the sitemap's order), so it needs the sitemap. Only the build
   * knows its pages: the dev server serves the file without them.
   */
  pages: string
  /**
   * `false` leaves out the kit's `AGENT_USE` section, and the file keeps any
   * agent guidance of its own. Only for a site outside the game-site family
   * that invites agents in (RANDSUM, whose dice API and MCP server are for
   * them); every game site keeps the rule. Default `true`.
   */
  agentUse?: boolean
}

export interface KithTownOptions<P = unknown> {
  /**
   * The site's game config (`defineGame`). Its `site` is Astro's `site` when
   * that is unset. A site that serves no `/api/info.json` (`info: false`)
   * may pass only its `name` and `site`.
   */
  game: GameConfig | GameSite
  /** `/api/info.json`. Default: served, named after the game. */
  info?: InfoOptions | false
  /** `/llms.txt`: llmstxt.org parts, a hand-kept file's text, or either with the pages listed. */
  llms?: LlmsTxt | string | LlmsOptions
  /** Files the site adds beside its pages: its dataset API (`/api/v1/…`), say. */
  files?: FileSource
  /** Link preview images. */
  previews?: Previews<P>
  /** Old address → new one; merged into Astro's `redirects`. */
  redirects?: Readonly<Record<string, Redirect>>
  /** Astro's sitemap, with the integration's exclusions. `false` writes none. */
  sitemap?: SitemapOptions | false
  /** Build refusals; `false` turns them all off. */
  refuse?: RefuseOptions | false
  /**
   * The baseline response headers (`BASELINE_HEADERS`: HSTS, nosniff, frame
   * DENY, referrer and permissions policies) in front of the site's own
   * `_headers`, which keeps its CSP and everything else. `true` sends the
   * baseline; an object changes it (`{ 'Permissions-Policy': false }` leaves
   * one out). Default: off, the site's `_headers` as it is.
   */
  headers?: boolean | BaselineChanges
  /**
   * A strict CSP: every executable inline script the rendered pages carry is
   * hashed into the `script-src` of the CSP in the build's `_headers`, which
   * must have one, so it needs no `'unsafe-inline'`. Default: off.
   */
  csp?: CspOptions
  /**
   * Files of the integration's that another integration also writes into the
   * build, and that the integration's replace: `/llms.txt`, which
   * starlight-page-actions writes, say. They are written again after every
   * other integration has run. A page or a `public/` file is never replaced.
   */
  replaces?: readonly string[]
}

const isLlmsOptions = (llms: LlmsTxt | string | LlmsOptions): llms is LlmsOptions =>
  typeof llms === 'object' && 'pages' in llms

/**
 * The text of `/llms.txt`, closing newline included; with `pages` (the URLs
 * the sitemap lists), a section of them under the options' heading. It
 * ends with the kit's `AGENT_USE` section, a hand-kept file too, unless the
 * options say `agentUse: false`.
 */
export function llmsFile(llms: LlmsTxt | string | LlmsOptions, pages?: readonly string[]): string {
  const doc = isLlmsOptions(llms) ? llms.text : llms
  const listed =
    isLlmsOptions(llms) && pages?.length
      ? `## ${llms.pages.replace(/\s*\n\s*/g, ' ').trim()}\n\n${pages.map(url => `- ${url}`).join('\n')}\n`
      : undefined
  if (isLlmsOptions(llms) && llms.agentUse === false) {
    const own = typeof doc === 'string' ? `${doc.trimEnd()}\n` : llmsTxt(doc, { agentUse: false })
    return listed === undefined ? own : `${own}\n${listed}`
  }
  if (typeof doc !== 'string') {
    const body = llmsTxt(doc)
    if (listed === undefined) return body
    // The pages go before the agent rule, which stays last.
    const rule = agentUseSection()
    return `${body.slice(0, body.length - rule.length)}${listed}\n${rule}`
  }
  const head = `${withoutAgentUse(doc).trimEnd()}\n`
  return `${head}${listed === undefined ? '' : `\n${listed}`}\n${agentUseSection()}`
}

/** The files `/api/info.json` and `/llms.txt` add, then the site's own. */
async function siteFiles(options: KithTownOptions<unknown>, site: string): Promise<SiteFile[]> {
  const files: SiteFile[] = []
  if (options.info !== false) {
    if (!isGameConfig(options.game)) throw new BuildRefusal([INFO_NEEDS_CONFIG])
    const { name, ...rest } = options.info ?? {}
    files.push([
      INFO_PATH,
      // The canonical origin: Astro's `site` may carry a path.
      jsonFile(
        apiInfo({
          ...rest,
          site: new URL(site).origin,
          name: name ?? options.game.name,
          game: options.game
        })
      )
    ])
  }
  if (options.llms !== undefined) files.push(['/llms.txt', llmsFile(options.llms)])
  if (options.files) files.push(...(await collectFiles(options.files)))
  return files
}

/** The files `@astrojs/sitemap` writes: `sitemap-index.xml`, `sitemap-0.xml`… */
const SITEMAP_FILES = /^\/sitemap-[a-z0-9-]+\.xml$/

const XML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'"
}

/** Every URL the sitemap in `dir` lists, in its order (`sitemap-0.xml`, then `-1`…). */
export async function sitemapUrls(dir: string): Promise<string[]> {
  const chunks = (await readdir(dir))
    .flatMap(name => {
      const n = /^sitemap-(\d+)\.xml$/.exec(name)?.[1]
      return n === undefined ? [] : [{ name, n: Number(n) }]
    })
    .sort((a, b) => a.n - b.n)
  const urls: string[] = []
  for (const { name } of chunks) {
    const xml = await readFile(join(dir, name), 'utf8')
    for (const [, loc = ''] of xml.matchAll(/<loc>([^<]*)<\/loc>/g))
      urls.push(
        loc.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-fA-F]+));/g, (_, name, dec, hex) =>
          name
            ? (XML_ENTITIES[name] ?? '')
            : String.fromCodePoint(dec ? Number(dec) : Number.parseInt(hex, 16))
        )
      )
  }
  return urls
}

const trimRoute = (route: string): string => route.replace(/^\/+|\/+$/g, '')

/**
 * The served path a dev request names, without its query, percent-decoded
 * and with Astro's `base` taken off; `null` when it is outside the base.
 */
export function servedPath(url: string | undefined, base = ''): string | null {
  const raw = url?.split(/[?#]/)[0]
  if (!raw) return null
  let path: string
  try {
    path = decodeURI(raw)
  } catch {
    path = raw
  }
  if (base === '') return path
  if (path === base) return '/'
  return path.startsWith(`${base}/`) ? path.slice(base.length) : null
}

const refuseWith = (problems: readonly string[], logger: AstroIntegrationLogger): void => {
  if (problems.length === 0) return
  const refusal = new BuildRefusal(problems)
  logger.error(refusal.message)
  throw refusal
}

/** The integration. `kithtown({ game })` in `integrations`. */
export default function kithtown<P = unknown>(given: KithTownOptions<P>): AstroIntegration {
  const files = reusable(given.files)
  const options: KithTownOptions<P> = { ...given, ...(files ? { files } : {}) }
  const { game } = options
  let site = game.site
  // Astro's `base` without its trailing slash: '' at the root, '/srd' under one.
  let base = ''
  // The build's output folder, whose writes the dev watcher passes over.
  let outDir = '\0'
  // Routes the server answers, and redirects with params: kept apart, since a site may answer for the first.
  const serverRoutes: RegExp[] = []
  const redirectPatterns: RegExp[] = []
  // On-demand routes and redirects without params: a file at their path hides them.
  const shadowable: RegExp[] = []
  const redirectSources = new Set<string>()
  // The preview paths, known before the build so the sitemap can leave them out.
  const previewPaths = new Set<string>()
  const filePaths = new Set<string>()
  // The sitemap's filter, made on first use in each build, when the build has listed its own files.
  let filter: ((page: string) => boolean) | undefined
  // Every redirect, the config's and ours, to check their destinations against the build.
  let allRedirects: Record<string, Redirect> = {}
  let trailingSlash: 'always' | 'never' | 'ignore' = 'ignore'
  let publicDir = '\0'

  // What the integration wrote at /api/info.json and /llms.txt, to check, or write again, last.
  const written = new Map<string, SiteFile[1]>()
  const llmsListsPages = options.llms !== undefined && isLlmsOptions(options.llms)

  /**
   * Runs after every other integration (moved to the end of the list once the
   * list is final). `/api/info.json` and `/llms.txt` must still be what the
   * integration wrote, or the build is refused, unless they are in `replaces`:
   * those it writes again over the other integration's. `/llms.txt` then gets
   * the pages the sitemap wrote.
   */
  const last: AstroIntegration = {
    name: '@kithtown/astro/last',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const out = fileURLToPath(dir)
        const problems: string[] = []
        const bodies = new Map<string, SiteFile[1]>()
        // Another integration's file that stays (with refuse: false): left alone.
        const theirs = new Set<string>()
        for (const [path, body] of written) {
          if (options.replaces?.includes(path)) {
            bodies.set(path, body)
            continue
          }
          const now = await readFile(fileIn(out, path)).catch(() => undefined)
          const same = now !== undefined && Buffer.compare(now, Buffer.from(body)) === 0
          if (same) continue
          theirs.add(path)
          if (options.refuse !== false)
            problems.push(
              `"${path}" was written over by another integration: pass replaces: ['${path}'] to keep the integration's`
            )
        }
        refuseWith(problems, logger)
        if (llmsListsPages && options.llms !== undefined && !theirs.has('/llms.txt'))
          bodies.set('/llms.txt', llmsFile(options.llms, await sitemapUrls(out)))
        for (const [path, body] of bodies) await writeFile(fileIn(out, path), body)
      }
    }
  }

  return {
    name: '@kithtown/astro',
    hooks: {
      'astro:config:setup': async ({ config, updateConfig, logger }) => {
        // Checked with the config's own redirects, so a chain across the two tables shows.
        base = (config.base ?? '/').replace(/\/+$/, '')
        const theirs = (config.redirects ?? {}) as Record<string, Redirect>
        const ours = options.redirects ?? {}
        const both = Object.keys(theirs).filter(source =>
          Object.keys(ours).some(other => trimRoute(other) === trimRoute(source))
        )
        // Each clash is reported once, so the merged table leaves out the config's copy.
        const merged = Object.fromEntries(
          Object.entries(theirs).filter(([source]) => !both.includes(source))
        )
        allRedirects = { ...merged, ...ours }
        const problems = [
          ...both.map(source => `redirect ${source} is set in astro.config and in kithtown()`),
          ...redirectProblems({ ...merged, ...ours }, base),
          ...(options.info !== false && !isGameConfig(game) ? [INFO_NEEDS_CONFIG] : [])
        ]
        if (
          config.integrations.some(integration => integration.name === '@astrojs/sitemap') &&
          options.sitemap !== false
        )
          problems.push(
            '@astrojs/sitemap is in integrations twice: pass its options to kithtown({ sitemap }) instead (Starlight adds its own unless kithtown() is listed before it)'
          )

        const own = new Set<string>()
        if (options.info !== false) own.add(INFO_PATH)
        if (options.llms !== undefined) own.add('/llms.txt')
        if (llmsListsPages && options.sitemap === false)
          problems.push('llms.pages lists the pages the sitemap lists, and sitemap is false')
        if (
          options.llms !== undefined &&
          isLlmsOptions(options.llms) &&
          (typeof options.llms.pages !== 'string' || options.llms.pages.trim() === '')
        )
          problems.push('llms.pages is the heading of the page list: it is empty')
        const llmsText =
          options.llms === undefined || typeof options.llms === 'string'
            ? options.llms
            : isLlmsOptions(options.llms) && typeof options.llms.text === 'string'
              ? options.llms.text
              : undefined
        if (llmsText !== undefined && llmsText.trim() === '')
          problems.push('llms is empty: pass its text, or leave llms out')
        for (const path of options.replaces ?? [])
          if (!own.has(path))
            problems.push(
              `replaces names "${path}", which the integration does not write${own.size ? ` (it writes ${[...own].join(', ')})` : ''}`
            )
        refuseWith(problems, logger)

        if (config.site) {
          site = config.site
          if (new URL(config.site).origin !== new URL(game.site).origin)
            logger.warn(`site ${config.site} is not the game config's ${game.site}`)
        }
        publicDir = config.publicDir ? fileURLToPath(config.publicDir) : '\0'

        outDir = fileURLToPath(config.outDir)
        trailingSlash = config.trailingSlash ?? 'ignore'
        previewPaths.clear()
        if (options.previews) for (const [path] of options.previews.list()) previewPaths.add(path)

        const integrations =
          options.sitemap === false
            ? []
            : [
                sitemap({
                  filter: page => {
                    filter ??= sitemapFilter(
                      options.sitemap ? options.sitemap.exclude : [],
                      new Set([...previewPaths, ...filePaths]),
                      base
                    )
                    return filter(page)
                  },
                  ...(options.sitemap?.lastmod
                    ? {
                        serialize: item => {
                          const lastmod = options.sitemap
                            ? options.sitemap.lastmod?.(item.url)
                            : undefined
                          return lastmod ? { ...item, lastmod } : item
                        }
                      }
                    : {}),
                  ...(options.sitemap?.customSitemaps
                    ? { customSitemaps: [...options.sitemap.customSitemaps] }
                    : {})
                })
              ]
        updateConfig({
          ...(config.site ? {} : { site: game.site }),
          ...(options.redirects ? { redirects: { ...options.redirects } } : {}),
          integrations: [...integrations, ...(own.size > 0 ? [last] : [])]
        })
      },

      'astro:routes:resolved': ({ routes, logger }) => {
        serverRoutes.length = 0
        redirectPatterns.length = 0
        shadowable.length = 0
        redirectSources.clear()
        for (const route of routes) {
          // Astro's own stand-in 404, there until the site has its own page: not the site's.
          if (route.origin === 'internal' && route.pattern === '/404') continue
          // A redirect with params (`/old/[slug]`) has no file to stand for it.
          if (route.type !== 'redirect' && route.isPrerendered) continue
          if (route.type === 'redirect') {
            redirectSources.add(route.pattern)
            redirectPatterns.push(route.patternRegex)
          } else serverRoutes.push(route.patternRegex)
          // Only an exact route: one with params is a fallback, which static files stand in front of.
          if (route.params.length === 0) shadowable.push(route.patternRegex)
        }
        // The paths known before the build may not be a route as well: dev
        // would serve the integration's file and the build would refuse it.
        const known = [...previewPaths]
        if (options.info !== false) known.push(INFO_PATH)
        if (options.llms !== undefined) known.push('/llms.txt')
        const clashes = known.flatMap(path => {
          // Only routes without params: a dynamic route's real paths are checked in the build.
          const route = routes.find(
            r => r.type !== 'redirect' && r.params.length === 0 && r.patternRegex.test(path)
          )
          return route ? [`"${path}" is also the route ${route.pattern} (${route.entrypoint})`] : []
        })
        refuseWith(clashes, logger)
      },

      'astro:server:done': async () => {
        // A renderer's browser, started by a dev preview, closes with the server.
        await options.previews?.close?.()
      },

      'astro:server:setup': ({ server, logger }) => {
        let previews: Map<string, P> | undefined
        // The last good set of files. Requests read it while a new one is made, so
        // only the very first request waits; a change marks it stale.
        let current: Map<string, SiteFile[1]> | undefined
        let pending: Promise<void> | undefined
        let stale = true
        const refresh = (): Promise<void> => {
          if (pending) return pending
          stale = false
          const run: Promise<void> = siteFiles(options, site)
            .then(
              files => {
                current = new Map(files)
              },
              (error: unknown) => {
                // Logged once per attempt; pages keep working, and the next change tries again.
                logger.error(
                  `site files: ${error instanceof Error ? error.message : String(error)}`
                )
                current ??= new Map()
              }
            )
            .finally(() => {
              if (pending === run) pending = undefined
            })
          pending = run
          return run
        }
        // A change to the site's sources may change the data; Astro's own writes,
        // the build's output and installed packages don't.
        server.watcher.on('all', (_event: string, file: string) => {
          if (file.startsWith(outDir) || /[\\/](?:\.astro|node_modules)[\\/]/.test(file)) return
          stale = true
          previews = undefined
        })
        void refresh()
        server.middlewares.use(async (req, res, next) => {
          // The URL as asked for: Astro's base middleware may have taken the base off `url`.
          const path = servedPath(req.originalUrl ?? req.url, base)
          // Vite's own modules are never one of the site's files.
          if (path === null || /^\/(?:@|node_modules\/|src\/|__|_astro\/)/.test(path)) return next()
          const message = (error: unknown): string =>
            `${path}: ${error instanceof Error ? error.message : String(error)}`
          if (stale) void refresh()
          if (current === undefined) await refresh()
          const body = current?.get(path)
          if (body !== undefined) {
            res.setHeader('content-type', contentType(path))
            // Read by the rest of the family from their own origins.
            if (path === INFO_PATH) res.setHeader('access-control-allow-origin', '*')
            return res.end(body)
          }
          if (!options.previews) return next()
          let preview: P | undefined
          try {
            previews ??= new Map(options.previews.list())
            preview = previews.get(path)
          } catch (error) {
            previews = new Map()
            logger.error(message(error))
          }
          if (preview === undefined) return next()
          try {
            // The dev server's own address, never the request's Host header.
            const local = server.resolvedUrls?.local[0]
            const origin = local
              ? new URL(local).origin
              : `http://localhost:${server.config.server.port}`
            const image = await options.previews.render(preview, { url: `${origin}${base}/` })
            res.setHeader('content-type', contentType(path))
            return res.end(image)
          } catch (error) {
            // One preview that fails to draw answers an error; the rest still draw.
            logger.error(message(error))
            res.statusCode = 500
            return res.end()
          }
        })
      },

      'astro:config:done': ({ config }) => {
        // The list is final now: `last` goes to its end, after anything another
        // integration added at setup (Starlight's plugins, say).
        const list = config.integrations
        const at = list.indexOf(last)
        if (at !== -1 && at !== list.length - 1) {
          list.splice(at, 1)
          list.push(last)
        }
      },

      'astro:build:start': () => {
        filter = undefined
        filePaths.clear()
      },

      'astro:build:done': async ({ dir, pages, logger }) => {
        const out = fileURLToPath(dir)
        const files = await siteFiles(options, site)
        const previewList = options.previews ? [...options.previews.list()] : []
        refuseWith(
          await filePathProblems(
            out,
            [...files.map(([path]) => path), ...previewList.map(([path]) => path)],
            new Set(options.replaces)
          ),
          logger
        )
        // A file another integration wrote may be replaced; a page or one from public/ never.
        const replacing = (options.replaces ?? []).filter(path =>
          files.some(([own]) => own === path)
        )
        refuseWith(
          [
            ...(await filePathProblems(publicDir, replacing)),
            ...replacing.flatMap(path =>
              pages.some(({ pathname }) => `/${trimRoute(pathname)}` === path)
                ? [`"${path}" is a page of the site: replaces never writes over one`]
                : []
            )
          ],
          logger
        )
        written.clear()
        for (const [path, body] of files)
          if (path === INFO_PATH || path === '/llms.txt') written.set(path, body)
        for (const [path] of files) filePaths.add(path)
        // The sitemap integration writes its files after this hook, over any of the same name.
        if (options.sitemap !== false)
          refuseWith(
            [...files.map(([path]) => path), ...previewList.map(([path]) => path)]
              .filter(path => SITEMAP_FILES.test(path))
              .map(path => `"${path}" is a name the sitemap writes over`),
            logger
          )
        // A written file would stand in front of a server route or redirect with the same path.
        refuseWith(
          [...files.map(([path]) => path), ...previewList.map(([path]) => path)].flatMap(path =>
            shadowable.some(pattern => pattern.test(path))
              ? [`"${path}" is also a route served on demand: the file would hide it`]
              : []
          ),
          logger
        )

        logger.info(`${await writeFiles(out, files)} files`)
        if (options.headers) {
          const result = await writeBaselineHeaders(
            out,
            options.headers === true ? {} : options.headers
          )
          for (const warning of result.warnings) logger.warn(warning)
          refuseWith(result.problems, logger)
        }
        if (options.csp?.hashInlineScripts) {
          const rendered = pages.map(({ pathname }) => pathname)
          const result = await writeScriptHashes(out, rendered, options.csp)
          refuseWith(result.problems, logger)
          logger.info(`csp: ${result.count} inline scripts named by hash`)
        }
        if (options.previews) {
          const started = performance.now()
          // A renderer that reads the site's pages gets the build served on a local port.
          const served = options.previews.pages ? await serveDir(out, base) : undefined
          let drawn: number
          try {
            drawn = await writePreviews(
              out,
              options.previews,
              previewList,
              served ?? { url: `${new URL(site).origin}${base}/` }
            )
          } finally {
            // Both are closed whatever happens, and a failed close never hides a failed preview.
            const closing = await Promise.allSettled([served?.close(), options.previews.close?.()])
            for (const result of closing)
              if (result.status === 'rejected')
                logger.warn(`previews: closing failed: ${String(result.reason)}`)
          }
          logger.info(
            `${drawn} preview images in ${Math.round((performance.now() - started) / 1000)}s`
          )
        }

        if (options.refuse === false) return
        const build = await readBuild(out)
        // A `_redirects` file in the build (Cloudflare's, Netlify's) moves paths too.
        const fileRedirects = build.files.has('/_redirects')
          ? redirectsFile(await readFile(join(out, '_redirects'), 'utf8'), base)
          : { sources: new Set<string>(), patterns: [] }
        const facts = {
          site,
          base,
          trailingSlash,
          files: build.files,
          redirects: new Set([...redirectSources, ...fileRedirects.sources]),
          onDemand: serverRoutes,
          served: [
            ...redirectPatterns,
            ...fileRedirects.patterns,
            // The sitemap integration writes its files after this hook.
            ...(options.sitemap === false ? [] : [SITEMAP_FILES])
          ]
        }
        // Only the pages Astro rendered: not public/ files or the site's own .html files.
        const rendered = new Set(pages.map(({ pathname }) => trimRoute(pathname)))
        const checked = build.pages.filter(page => rendered.has(trimRoute(page.route)))
        // A home page copied from public/ is still the home page.
        const home = build.pages.find(page => page.route === '/')
        if (home && !checked.includes(home)) checked.unshift(home)
        refuseWith(
          refusals(checked, facts, options.refuse ?? {}).concat(
            options.refuse?.deadLinks === false
              ? []
              : redirectTargetProblems(
                  allRedirects,
                  // A destination that `_redirects` moves on is a chain, not a page.
                  linkFacts(
                    {
                      ...facts,
                      redirects: redirectSources,
                      served: facts.served.filter(p => !fileRedirects.patterns.includes(p))
                    },
                    options.refuse?.deadLinks
                  ),
                  typeof options.refuse?.deadLinks === 'object'
                    ? (options.refuse.deadLinks.allow ?? [])
                    : []
                )
          ),
          logger
        )
      }
    }
  }
}

export { kithtown }
