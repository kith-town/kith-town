import { codeOf } from '../src/observability'
import { observabilityProblems } from '../src/observability'
import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { type CheckContext, observability } from '../src/index'

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'gates-observability-'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

const HEADERS = `/*
  Content-Security-Policy: default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com
`

const WIRED = {
  'src/observability.ts':
    "import { ERROR_REPORT_PATH } from 'x'\nexport const post = () => fetch(ERROR_REPORT_PATH)\n",
  'src/main.tsx':
    "import { initBrowserObservability } from './observability'\ninitBrowserObservability()\n",
  'src/Base.astro':
    '---\n---\n<html><script>\nimport { initBrowserObservability } from "./observability"\ninitBrowserObservability()\n</script></html>\n',
  'src/worker.ts': 'if (path === ERROR_REPORT_PATH) return handleErrorReport(request)\n',
  'public/_headers': HEADERS,
  'wrangler.jsonc':
    '{ // the site\n "observability": { "enabled": true, "issues": { "enabled": true }, "traces": { "enabled": true } },\n "upload_source_maps": true,\n}\n'
}

const OPTIONS = {
  module: 'src/observability.ts',
  entries: ['src/main.tsx', 'src/Base.astro'],
  worker: 'src/worker.ts',
  headers: 'public/_headers',
  wranglers: { web: 'wrangler.jsonc' },
  traces: true,
  routesReportPath: true,
  profiles: []
}

describe('observability', () => {
  test('passes a site whose every link is wired', async () => {
    const lines: string[] = []
    const context: CheckContext = {
      root: tree(WIRED),
      log: l => lines.push(l),
      error: l => lines.push(l)
    }
    expect(await observability(OPTIONS).run?.(context)).toBe(0)
    expect(lines).toEqual(['observability: wiring OK (module, entries, Worker, CSP, wrangler)'])
  })

  test('an init commented out, or only in an .astro frontmatter, does not count', () => {
    const root = tree({
      ...WIRED,
      'src/main.tsx': '// initBrowserObservability()\n',
      'src/Base.astro': '---\ninitBrowserObservability()\n---\n<html></html>\n'
    })
    expect(observabilityProblems(root, OPTIONS)).toEqual([
      'src/main.tsx never calls initBrowserObservability()',
      'src/Base.astro never calls initBrowserObservability()'
    ])
  })

  test('reads a cloudflare.config.ts, and the wrangler.config.ts that bundles it', () => {
    const config = (traces: boolean) =>
      `export default (ctx: { mode: string }) => ({ worker: { name: ctx.mode, observability: { enabled: true, issues: { enabled: true }, traces: { enabled: ${traces} } } } })\n`
    const options = { ...OPTIONS, wranglers: { web: 'cloudflare.config.ts' } }
    // Vite, which Astro builds with, writes source maps; wrangler, the bundler otherwise, doesn't.
    const astro = { 'astro.config.ts': '' }
    const vite = tree({ ...WIRED, ...astro, 'cloudflare.config.ts': config(true) })
    expect(observabilityProblems(vite, options)).toEqual([])
    // `worker` may be a function of its own (`defineWorker`).
    const nested = `const { worker } = (${config(true).replace('export default ', '').trim()})({ mode: '' })\nexport default { worker: () => worker }\n`
    const defined = tree({ ...WIRED, ...astro, 'cloudflare.config.ts': nested })
    expect(observabilityProblems(defined, options)).toEqual([])
    const bare = tree({ ...WIRED, 'cloudflare.config.ts': config(true) })
    expect(observabilityProblems(bare, options)).toEqual([
      'web: cloudflare.config.ts does not set "upload_source_maps", so its issues point at the bundle'
    ])
    const blind = tree({
      ...WIRED,
      'cloudflare.config.ts': config(false),
      'wrangler.config.ts': 'export default { uploadSourceMaps: false }\n'
    })
    expect(observabilityProblems(blind, options)).toEqual([
      'web: cloudflare.config.ts does not set "upload_source_maps", so its issues point at the bundle',
      'web: cloudflare.config.ts does not turn on "observability.traces", so a slow request can\'t be followed'
    ])
  })

  test('names a missing route, CSP, wrangler setting and file', () => {
    const root = tree({
      ...WIRED,
      'src/worker.ts': 'return handleErrorReport(request)\n',
      'public/_headers':
        "/*\n  Content-Security-Policy: default-src 'self'; connect-src https://a.test\n",
      'wrangler.jsonc':
        '{ "observability": { "enabled": true, "issues": { "enabled": true } }, "upload_source_maps": true }'
    })
    const problems = observabilityProblems(root, {
      ...OPTIONS,
      entries: [...OPTIONS.entries, 'src/gone.ts']
    })
    expect(problems).toContain(
      'web: wrangler.jsonc does not turn on "observability.traces", so a slow request can\'t be followed'
    )
    expect(problems).toContain('entry missing at src/gone.ts')
    expect(problems).toContain(
      'src/worker.ts never routes ERROR_REPORT_PATH: reports would reach a 404'
    )
    expect(problems.some(p => p.startsWith('public/_headers'))).toBe(true)
  })

  test('checks only what it is given', () => {
    const root = tree({ ...WIRED, 'public/_headers': '', 'wrangler.jsonc': '{}' })
    const { headers: _h, wranglers: _w, ...bare } = OPTIONS
    expect(observabilityProblems(root, bare)).toEqual([])
  })

  test('codeOf reads past a script that closes itself', () => {
    const root = tree({
      'a.astro': '<head><script is:inline set:html={first()} /></head>\n<script>\nh()\n</script>\n'
    })
    expect(codeOf(root, 'a.astro')).toBe('h();\n')
  })

  test('codeOf drops comments, reads an .astro file by its scripts, and is null when absent', () => {
    const root = tree({
      'a.ts': '/* f() */ g()\n',
      'b.astro':
        '<p>f()</p><script type="application/ld+json">{"a": 1}</script><script type="module">h()</script>'
    })
    expect(codeOf(root, 'a.ts')).toBe('g();\n')
    expect(codeOf(root, 'b.astro')).toBe('h();\n')
    expect(codeOf(root, 'none.ts')).toBeNull()
  })
})
