import {
  checkAggregator,
  checkPinning,
  checkSecretsEnv,
  runnerCalls,
  toolIsPinned
} from '../src/workflows'
import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  type CheckContext,
  loadWorkflowContext,
  type WorkflowContext,
  type WorkflowFile,
  workflows
} from '../src/index'

const ctx = (files: WorkflowFile[], extra: Partial<WorkflowContext> = {}): WorkflowContext => ({
  files,
  manifests: new Map(),
  lockBins: new Map(),
  exists: () => true,
  ...extra
})
const ci = (jobs: Record<string, unknown>): WorkflowFile => ({
  path: '.github/workflows/ci.yml',
  doc: { jobs }
})

describe('aggregator', () => {
  const ruleset = {
    name: 'main',
    requires: ['CI Success', 'CodeQL'],
    workflows: { CodeQL: '.github/workflows/codeql.yml' },
    declaredIn: 'ruleset.ts'
  }

  test('passes when the aggregate job needs every job and the ruleset requires it', () => {
    const files = [ci({ a: {}, b: {}, gate: { name: 'CI Success', needs: ['a', 'b'] } })]
    expect(checkAggregator(ctx(files), { job: 'gate', ruleset }).failures).toEqual([])
  })

  test('names an ungated job, a stray need, a stale exemption, a missing requirement and workflow', () => {
    const files = [ci({ a: {}, b: {}, c: {}, gate: { needs: ['a', 'ghost', 'c'] } })]
    const { failures } = checkAggregator(ctx(files, { exists: () => false }), {
      job: 'gate',
      ungated: { c: 'why' },
      ruleset: { ...ruleset, requires: ['CodeQL', 'Other'] }
    })
    expect(failures).toEqual([
      'job `b` is NOT in `gate.needs`: it can never fail the required check. Add it to .github/workflows/ci.yml → gate → needs.',
      '`gate.needs` lists `ghost`, which is not a job.',
      '`c` is exempted as ungated but IS gated: drop the exemption.',
      'the `main` ruleset in ruleset.ts does not require `gate`: the aggregate gate would block nothing.',
      '.github/workflows/codeql.yml is missing, but the `main` ruleset still waits on `CodeQL`. Restore it, or drop the gate from ruleset.ts in the change that removes it from the ruleset.',
      "the `main` ruleset waits on `Other`, which no workflow is known to produce: add it to the aggregator's ruleset.workflows in gates.config.ts."
    ])
  })

  test('refuses to pass by absence', () => {
    expect(checkAggregator(ctx([]), { job: 'gate' }).failures).toEqual([
      '.github/workflows/ci.yml is missing'
    ])
    expect(checkAggregator(ctx([ci({ gate: {} })]), { job: 'gate' }).failures[0]).toContain(
      'empty `needs:`'
    )
  })
})

describe('pinning', () => {
  test('reads bunx, npx and bun x calls, never comments', () => {
    expect(
      runnerCalls('# bunx nope\nbunx --bun wrangler@4.1.0 deploy && npx foo\nbun x bar')
    ).toEqual([
      { runner: 'bunx', tool: 'wrangler@4.1.0' },
      { runner: 'npx', tool: 'foo' },
      { runner: 'bun x', tool: 'bar' }
    ])
    expect([
      toolIsPinned('a@1.2.3'),
      toolIsPinned('a@latest'),
      toolIsPinned('@s/a'),
      toolIsPinned('a@4')
    ]).toEqual([true, false, false, false])
  })

  test('a tool the lockfile resolves needs no version; any other must carry one', () => {
    const files: WorkflowFile[] = [
      {
        path: '.github/workflows/a.yml',
        doc: {
          jobs: { j: { steps: [{ run: 'bunx biome ci && bunx playwright test && bunx cowsay' }] } }
        }
      },
      {
        path: '.github/actions/x/action.yml',
        doc: { runs: { steps: [{ with: { cmd: 'npx zx@8.0.0' } }] } }
      }
    ]
    const result = checkPinning(
      ctx(files, {
        manifests: new Map([
          [
            'package.json',
            { devDependencies: { '@biomejs/biome': '2', biome: '1', '@playwright/test': '1' } }
          ]
        ]),
        lockBins: new Map([['@playwright/test', ['playwright']]])
      }),
      3
    )
    expect(result.failures).toHaveLength(2)
    expect(result.failures[0]).toBe('only 2 workflow file(s) scanned: expected at least 3.')
    expect(result.failures[1]).toContain('`bunx cowsay` has no manifest entry')
  })
})

/** A workflow's secret reference, built so no source string looks like a template. */
const ref = (name: string): string => `$${'{{'} secrets.${name} }}`

describe('secrets-env', () => {
  const decl = {
    environments: [{ name: 'production', branches: ['main'], secrets: ['DEPLOY'] }],
    retired: ['OLD'],
    sentinel: { file: '.github/workflows/nightly.yml', job: 'sentinel' },
    declaredIn: 'environments.ts'
  }
  const wf = (path: string, jobs: Record<string, unknown>): WorkflowFile => ({
    path: `.github/workflows/${path}`,
    doc: { jobs }
  })

  test('passes a reader inside its Environment and a sentinel outside every one', () => {
    const files = [
      wf('deploy.yml', {
        ship: { environment: 'production', steps: [{ run: ref('DEPLOY') }] }
      }),
      wf('nightly.yml', {
        sentinel: { env: { a: ref('DEPLOY'), b: ref('OLD') } }
      })
    ]
    expect(checkSecretsEnv(ctx(files), decl).failures).toEqual([])
  })

  test('names a reader outside, an undeclared Environment, a retired secret and a broken sentinel', () => {
    const files = [
      wf('deploy.yml', {
        ship: { steps: [{ run: ref('DEPLOY') }] },
        odd: { environment: { name: 'staging' }, steps: [{ run: ref('OLD') }] }
      }),
      wf('nightly.yml', {
        sentinel: { environment: 'production', env: { a: ref('DEPLOY') } }
      })
    ]
    const { failures } = checkSecretsEnv(ctx(files), decl)
    expect(failures).toEqual([
      '.github/workflows/deploy.yml job `ship` reads secrets.DEPLOY without `environment: production`: the secret lives only in production (main). Add the Environment under its `runs-on:`.',
      '.github/workflows/deploy.yml job `odd` names environment `staging`, which environments.ts does not declare: declare it there (branches and secrets).',
      '.github/workflows/deploy.yml job `odd` reads secrets.OLD, which lives outside GitHub: GitHub holds no copy.',
      '.github/workflows/nightly.yml job `sentinel` is the repository-secret sentinel and must declare no environment: inside one it reads the Environment copy and proves nothing.',
      '.github/workflows/nightly.yml job `sentinel` (the sentinel) does not map secrets.OLD: a repository-level copy of those would go unnoticed.'
    ])
  })

  test('refuses to pass when no job reads a declared secret, or the sentinel is gone', () => {
    const { failures } = checkSecretsEnv(ctx([]), decl)
    expect(failures).toHaveLength(2)
  })
})

describe('workflows', () => {
  test('parses .github/ and the manifests, and reports each invariant', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gates-workflows-'))
    const files: Record<string, string> = {
      'package.json': JSON.stringify({ workspaces: ['tools'], devDependencies: { wrangler: '4' } }),
      'tools/package.json': JSON.stringify({ devDependencies: { cowsay: '1' } }),
      '.github/workflows/ci.yml':
        'jobs:\n  a:\n    steps:\n      - run: |\n          bunx wrangler deploy\n          bunx cowsay hi\n  gate:\n    needs: [a]\n'
    }
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    const lines: string[] = []
    const context: CheckContext = { root, log: l => lines.push(l), error: l => lines.push(l) }
    const spec = workflows({
      aggregator: { job: 'gate' },
      excludeWorkspaces: ['tools'],
      profiles: []
    })
    expect(spec.guards).toBe('workflow invariants: CI aggregate gate, runner pinning')
    expect(await spec.run?.(context)).toBe(1)
    expect(lines[0]).toBe(
      '✓ CI aggregate gate: `gate` gates all 1 jobs in .github/workflows/ci.yml'
    )
    expect(lines[1]).toBe('✗ runner pinning:')
    expect(lines[2]).toContain('`bunx cowsay`')
    expect(loadWorkflowContext(root).manifests.has('tools/package.json')).toBe(true)
  })
})
