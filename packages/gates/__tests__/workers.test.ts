import { loadWorkers, workersProblems } from '../src/workers'
import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { type CheckContext, workers } from '../src/index'

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'gates-workers-'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

const WRANGLER = `{
  // commented, as real ones are
  "main": "src/worker/index.ts",
  "workers_dev": false,
  "compatibility_date": "2026-12-01",
  "observability": { "enabled": true, "issues": { "enabled": true } },
  "upload_source_maps": true,
}
`

const SCRIPTS = JSON.stringify({
  scripts: { dev: 'x', test: 'x', typecheck: 'x', deploy: 'wrangler deploy' }
})

/** One healthy Worker app under `apps/<name>`. */
const app = (name: string, overrides: Record<string, string> = {}): Record<string, string> => ({
  [`apps/${name}/wrangler.jsonc`]: WRANGLER,
  [`apps/${name}/package.json`]: SCRIPTS,
  [`apps/${name}/src/worker/index.ts`]: 'export default {}\n',
  [`apps/${name}/worker-configuration.d.ts`]: '',
  ...Object.fromEntries(Object.entries(overrides).map(([k, v]) => [`apps/${name}/${k}`, v]))
})

const OPTIONS = { workers: ['apps/bot', 'apps/web'], profiles: ['default'] }

const problems = (files: Record<string, string>, options = OPTIONS): string[] => {
  const root = tree(files)
  return workersProblems(loadWorkers(root, options), options)
}

describe('workers', () => {
  test('two Workers of one shape pass', () => {
    expect(problems({ ...app('web'), ...app('bot'), 'apps/docs/package.json': '{}' })).toEqual([])
  })

  test('every Worker is listed, and every listed one exists', () => {
    expect(problems({ ...app('web'), ...app('new') })).toEqual([
      "apps/new: has a Worker's config but is not one of the gate's workers",
      "apps/bot: is one of the gate's workers but has no cloudflare.config.ts or wrangler.jsonc"
    ])
  })

  test('names a wrong or missing entry, an unset workers_dev and a missing script', () => {
    const bare = WRANGLER.replace('"workers_dev": false,', '')
    const found = problems({
      ...app('web', { 'wrangler.jsonc': bare.replace('src/worker/index.ts', 'src/worker.ts') }),
      ...app('bot', { 'package.json': JSON.stringify({ scripts: { deploy: 'wrangler deploy' } }) })
    })
    expect(found).toContain('apps/web: main is "src/worker.ts", not "src/worker/index.ts"')
    expect(found).toContain('apps/web: workers_dev is unset; set it to true or false')
    expect(found).toContain('apps/bot: no "dev" script')
    const gone = { ...app('web'), ...app('bot') }
    delete gone['apps/web/src/worker/index.ts']
    expect(problems(gone)).toEqual(['apps/web: main src/worker/index.ts does not exist'])
  })

  test('the shared keys and same scripts read alike, printed as a diff', () => {
    const found = problems({
      ...app('web'),
      ...app('bot', {
        'wrangler.jsonc': WRANGLER.replace('2026-12-01', '2026-01-01'),
        'package.json': SCRIPTS.replace('wrangler deploy', 'wrangler deploy --minify')
      })
    })
    expect(found).toEqual([
      'config "compatibility_date" differs:\n      apps/bot: "2026-01-01"\n      apps/web: "2026-12-01"',
      'script "deploy" differs:\n      apps/bot: "wrangler deploy --minify"\n      apps/web: "wrangler deploy"'
    ])
  })

  test('Workers Logs, Issues and source maps are on, unless observability is off', () => {
    const blind = WRANGLER.replace(
      '"issues": { "enabled": true }',
      '"issues": { "enabled": false }'
    )
    const files = { ...app('web', { 'wrangler.jsonc': blind }) }
    const options = { workers: ['apps/web'], profiles: ['default'] }
    expect(problems(files, options)).toEqual([
      'apps/web: wrangler.jsonc does not turn on "observability.issues", so its errors are grouped by nothing'
    ])
    expect(problems(files, { ...options, observability: false } as typeof options)).toEqual([])
  })

  test('reads a cloudflare.config.ts, for its production mode, over a wrangler.jsonc', () => {
    const cf = (worker: string): Record<string, string> => ({
      'vite.config.ts': '',
      'cloudflare.config.ts': `export default ({ mode }: { mode: string }) => ({ worker: {
        entrypoint: 'src/worker/index.ts',
        workersDev: mode === 'production',
        compatibilityDate: '2026-12-01',
        observability: { enabled: true, issues: { enabled: true } },
        ${worker}
      } })`
    })
    // One Worker built by Vite, one bundled by wrangler, and one still on wrangler.jsonc.
    const bot = {
      ...app('bot', {
        ...cf(''),
        'wrangler.config.ts': 'export default { uploadSourceMaps: true }'
      })
    }
    delete bot['apps/bot/wrangler.jsonc']
    delete bot['apps/bot/worker-configuration.d.ts'] // cf writes none to commit
    expect(problems({ ...app('web', { ...cf(''), 'wrangler.jsonc': '{}' }), ...bot })).toEqual([])
    expect(problems({ ...app('web'), ...bot })).toEqual([])

    const wrong = cf(
      "entrypoint: 'src/worker.ts', workersDev: undefined, compatibilityDate: '2026-01-01', observability: { enabled: true },"
    )
    const found = problems({ ...app('web', wrong), ...bot })
    expect(found).toEqual([
      'apps/web: entrypoint is "src/worker.ts", not "src/worker/index.ts"',
      'apps/web: workersDev is unset; set it to true or false',
      'apps/web: cloudflare.config.ts does not turn on "observability.issues", so its errors are grouped by nothing',
      'config "compatibility_date" differs:\n      apps/bot: "2026-12-01"\n      apps/web: "2026-01-01"',
      'config "observability" differs:\n      apps/bot: {"enabled":true,"issues":{"enabled":true}}\n      apps/web: {"enabled":true}'
    ])
  })

  test('a cloudflare.config.ts setting compares under its wrangler.jsonc name', () => {
    const cf = `export default { worker: { entrypoint: 'src/worker/index.ts', workersDev: false,
      compatibilityDate: '2026-12-01', logpush: true, limits: { cpuMs: 50 },
      observability: { enabled: true, headSamplingRate: 0.5, issues: { enabled: true } } } }`
    const jsonc = WRANGLER.replace(
      '"observability": { "enabled": true,',
      '"limits": { "cpu_ms": 50 }, "observability": { "enabled": true, "head_sampling_rate": 0.5,'
    )
    const files = {
      ...app('web', { 'cloudflare.config.ts': cf, 'vite.config.ts': '' }),
      ...app('bot', { 'wrangler.jsonc': jsonc })
    }
    expect(problems(files)).toEqual([])
    expect(
      problems(files, { ...OPTIONS, sharedKeys: ['logpush', 'limits'] } as typeof OPTIONS)
    ).toEqual(['config "logpush" differs:\n      apps/bot: unset\n      apps/web: true'])
  })

  test('the types file can be named or left out', () => {
    const files = { ...app('web') }
    delete files['apps/web/worker-configuration.d.ts']
    const options = { workers: ['apps/web'], profiles: ['default'] }
    expect(problems(files, options)).toEqual([
      'apps/web: no worker-configuration.d.ts; generate it with `wrangler types`'
    ])
    expect(problems(files, { ...options, types: false } as typeof options)).toEqual([])
  })

  test('the gate fails when it finds no Workers, and reports in one line when they agree', async () => {
    const lines: string[] = []
    const context = (root: string): CheckContext => ({
      root,
      log: line => lines.push(line),
      error: line => lines.push(line)
    })
    const spec = workers(OPTIONS)
    expect(spec.id).toBe('workers')
    expect(await spec.run?.(context(tree({ 'README.md': '' })))).toBe(1)
    expect(await spec.run?.(context(tree({ ...app('web'), ...app('bot') })))).toBe(0)
    expect(lines.at(-1)).toBe('workers: 2 Workers share one shape (src/worker/index.ts)')
  })
})
