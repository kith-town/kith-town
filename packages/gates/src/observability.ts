import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { WranglerObservability } from '@kithtown/worker/errors/check'
import { cspProblems, wiringProblems, wranglerProblems } from '@kithtown/worker/errors/check'
import type { CheckContext, CheckSpec } from './registry'
import type { GateEntry } from './repo'
import { builtinCheck, report } from './repo'

/** Where a site's error reporting is wired, every path relative to the root. */
export interface ObservabilityOptions extends GateEntry {
  /** The browser module that posts reports (`apps/web/src/lib/observability.ts`). */
  readonly module: string
  /** Every entry that must call the init: TypeScript modules, or `.astro` files (their `<script>`s). */
  readonly entries: readonly string[]
  /** The Worker module that routes the report to `handleErrorReport`. */
  readonly worker: string
  /** The call each entry makes. Default `initBrowserObservability`. */
  readonly initCall?: string
  /** Also require the Worker to name `ERROR_REPORT_PATH`, so the report's own path is routed. */
  readonly routesReportPath?: boolean
  /** The `_headers` file whose CSP must let the report and Web Analytics through. Absent: no CSP check. */
  readonly headers?: string
  /**
   * Each Worker's `wrangler.jsonc` or `cloudflare.config.ts` (name to path): Logs, Issues and
   * source maps on. A `cloudflare.config.ts` is run, for its production mode, so it names its
   * entrypoint by path (importing the Worker would load it here). Without a `wrangler.config.ts`
   * beside it, it is Vite's, which writes source maps unless `build.sourcemap` is turned off.
   */
  readonly wranglers?: Readonly<Record<string, string>>
  /** With `wranglers`: also require traces. */
  readonly traces?: boolean
}

interface BunRuntime {
  readonly Transpiler: new (options: {
    loader: 'ts' | 'tsx'
  }) => {
    transformSync(code: string): string
  }
  readonly JSONC: { parse(text: string): unknown }
}

/** Bun, which parses TypeScript (comments dropped) and JSONC; the gate refuses to run without it. */
function bun(): BunRuntime {
  const runtime = (globalThis as { Bun?: BunRuntime }).Bun
  if (!runtime) throw new Error('observability: this gate reads TypeScript and runs under Bun only')
  return runtime
}

/** The code a file runs, comments stripped; an `.astro` file's `<script>` blocks (JavaScript ones); null when absent. */
export function codeOf(root: string, path: string): string | null {
  const full = join(root, path)
  if (!existsSync(full)) return null
  const text = readFileSync(full, 'utf8')
  const { Transpiler } = bun()
  if (path.endsWith('.astro')) {
    const ts = new Transpiler({ loader: 'ts' })
    return [...text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
      .filter(([, attrs]) => {
        const type = (attrs ?? '').match(/\btype\s*=\s*["']?([^"'\s>]+)/i)?.[1]?.toLowerCase()
        return type === undefined || type === 'module' || type === 'text/javascript'
      })
      .map(([, , body]) => ts.transformSync(body ?? ''))
      .join('\n')
  }
  return new Transpiler({ loader: path.endsWith('.tsx') ? 'tsx' : 'ts' }).transformSync(text)
}

/** A config, or the function that makes it, called with production's context. */
function resolveConfig(path: string, input: unknown): unknown {
  const config: unknown =
    typeof input === 'function' ? input({ mode: 'production', isPreview: false }) : input
  if (config instanceof Promise) throw new Error(`observability: ${path} is async; make it sync`)
  return config
}

/** A config module's default export, resolved. */
function runConfig(path: string): unknown {
  return resolveConfig(path, (createRequire(path)(path) as { default?: unknown }).default)
}

/**
 * A `cloudflare.config.ts` as the `wrangler.jsonc` it stands for. Source maps are the bundler's:
 * a `wrangler.config.ts` beside it sets them, and Cloudflare's Vite plugin writes them by default.
 */
function readCloudflareConfig(path: string): WranglerObservability {
  const input = (runConfig(path) as { worker?: unknown }).worker
  const worker = resolveConfig(path, input) as WranglerObservability | undefined
  const bundler = join(dirname(path), 'wrangler.config.ts')
  const maps =
    !existsSync(bundler) ||
    (runConfig(bundler) as { uploadSourceMaps?: boolean }).uploadSourceMaps === true
  return {
    ...(worker?.observability ? { observability: worker.observability } : {}),
    upload_source_maps: maps
  }
}

/** Every way the site could go blind to its own errors, one per line. */
export function observabilityProblems(root: string, options: ObservabilityOptions): string[] {
  const read = (path: string): string | null => {
    const full = join(root, path)
    return existsSync(full) ? readFileSync(full, 'utf8') : null
  }
  const problems: string[] = []
  for (const [app, path] of Object.entries(options.wranglers ?? {})) {
    const text = read(path)
    if (text === null) {
      problems.push(`${path} is missing`)
      continue
    }
    const isCf = path.endsWith('.ts')
    const config = isCf
      ? readCloudflareConfig(join(root, path))
      : (bun().JSONC.parse(text) as WranglerObservability)
    problems.push(
      ...wranglerProblems(app, config, {
        traces: options.traces === true,
        ...(isCf ? { file: 'cloudflare.config.ts' } : {})
      })
    )
  }
  const worker = codeOf(root, options.worker)
  problems.push(
    ...wiringProblems({
      module: { path: options.module, code: codeOf(root, options.module) },
      entries: options.entries.map(path => ({ path, code: codeOf(root, path) })),
      worker: { path: options.worker, code: worker },
      initCall: options.initCall
    })
  )
  if (options.routesReportPath && worker !== null && !/\bERROR_REPORT_PATH\b/.test(worker)) {
    problems.push(`${options.worker} never routes ERROR_REPORT_PATH: reports would reach a 404`)
  }
  if (options.headers !== undefined) {
    const headers = read(options.headers)
    problems.push(
      ...(headers === null
        ? [`no CSP source found at ${options.headers}: the error report is unguarded`]
        : cspProblems(options.headers, headers))
    )
  }
  return problems
}

/** Runs the observability gate at `context.root`. */
export function runObservability(context: CheckContext, options: ObservabilityOptions): number {
  return report(
    context,
    'observability',
    observabilityProblems(context.root, options),
    'wiring OK (module, entries, Worker' +
      (options.headers === undefined ? '' : ', CSP') +
      (options.wranglers === undefined ? '' : ', wrangler') +
      ')'
  )
}

/**
 * Can an error be seen at all? Workers Issues needs nothing in code, so every way to go blind is
 * wiring, and each looks exactly like a healthy site with no errors: a module that never posts, an
 * entry that never starts it, a Worker that never routes the report, a CSP that blocks it, a
 * Worker with Issues off. TypeScript is read parsed, so an init commented out does not pass.
 * Runs under Bun.
 */
export function observability(options: ObservabilityOptions): CheckSpec {
  return builtinCheck(
    {
      id: 'observability',
      guards:
        'browser errors reach Workers Issues: reporters started and routed' +
        (options.headers === undefined ? '' : ', CSP and its Web Analytics origins') +
        (options.wranglers === undefined ? '' : ', Logs, Issues and source maps on'),
      fix: 'restore the wiring the failure names: the init call, the Worker route, the CSP or the wrangler setting'
    },
    options,
    context => runObservability(context, options)
  )
}
