import type { CheckContext, CheckSpec } from './registry'
import type { GateEntry } from './repo'
import { builtinCheck } from './repo'
import type { WorkflowContext, WorkflowFile, Yaml } from './workflow-yaml'
import { executable, isObject, loadWorkflowContext, needsOf, stepsOf } from './workflow-yaml'

/** One workflow invariant's verdict: `failures` empty means it holds. */
export interface WorkflowVerdict {
  readonly ok: string
  readonly failures: readonly string[]
}

/** The one job every other CI job feeds, and the ruleset that requires it. */
export interface AggregatorOptions {
  /** The workflow holding it. Default `.github/workflows/ci.yml`. */
  readonly workflow?: string
  /** Its job key (the required check's identity, not a fact of the graph). */
  readonly job: string
  /** The branch ruleset that requires it, as declared in the repo. */
  readonly ruleset?: {
    readonly name: string
    /** Every gate it waits on: required status checks and code-scanning tools. */
    readonly requires: readonly string[]
    /** The workflow behind each gate other than the aggregate job. */
    readonly workflows: Readonly<Record<string, string>>
    /** Where the ruleset is declared, for messages. */
    readonly declaredIn: string
  }
}

/** An Environment as declared: the branches it admits and the secrets it holds. */
export interface EnvironmentDeclaration {
  readonly name: string
  readonly branches: readonly string[]
  readonly secrets: readonly string[]
}

/** Which job may read which secret. */
export interface SecretsEnvOptions {
  readonly environments: readonly EnvironmentDeclaration[]
  /** Secret names no job may read: they live outside GitHub. */
  readonly retired?: readonly string[]
  /** Why a retired secret may not be read, for its message. */
  readonly retiredWhy?: string
  /** The one job that maps every watched secret with no Environment, proving no repository copy. */
  readonly sentinel?: { readonly file: string; readonly job: string }
  /** Where the declaration lives, for messages. */
  readonly declaredIn: string
}

/** How `workflows` reads `.github/`. Each invariant runs when its options are given. */
export interface WorkflowsOptions extends GateEntry {
  readonly aggregator?: AggregatorOptions
  /** `bunx`/`npx` pinning; on unless `false`. `floor`: the fewest files to scan (default 1). */
  readonly pinning?: false | { readonly floor?: number }
  readonly secretsEnv?: SecretsEnvOptions
  /** Workspaces whose dependencies don't count as pinned for `bunx` (a tools workspace). */
  readonly excludeWorkspaces?: readonly string[]
  /** More invariants a site keeps itself, run on the same parse. */
  readonly extra?: readonly {
    readonly id: string
    readonly label: string
    readonly run: (context: WorkflowContext) => WorkflowVerdict
  }[]
}

const file = (ctx: WorkflowContext, path: string): Yaml | undefined =>
  ctx.files.find(f => f.path === path)?.doc

/**
 * The aggregate job `needs:` every job in its workflow, since a job outside it can go red and
 * never block a merge; the ruleset requires it, and every other gate the ruleset waits on has its
 * workflow on disk.
 */
export function checkAggregator(ctx: WorkflowContext, options: AggregatorOptions): WorkflowVerdict {
  const ci = options.workflow ?? '.github/workflows/ci.yml'
  const aggregate = options.job
  const doc = file(ctx, ci)
  if (!doc) return { ok: '', failures: [`${ci} is missing`] }
  const jobs = isObject(doc.jobs) ? Object.keys(doc.jobs) : []
  if (jobs.length === 0) return { ok: '', failures: [`${ci} has no jobs`] }
  if (!isObject(doc.jobs) || !jobs.includes(aggregate)) {
    return {
      ok: '',
      failures: [
        `${ci} has no \`${aggregate}\` job. If the aggregate gate was renamed, update its job ` +
          'in gates.config.ts AND the branch ruleset: they are the same fact.'
      ]
    }
  }
  const needs = new Set(needsOf(doc.jobs[aggregate]))
  if (needs.size === 0) {
    return {
      ok: '',
      failures: [`\`${aggregate}\` has an empty \`needs:\`: the required check gates nothing.`]
    }
  }
  const failures: string[] = []
  for (const job of jobs) {
    if (job === aggregate || needs.has(job)) continue
    failures.push(
      `job \`${job}\` is NOT in \`${aggregate}.needs\`: it can never fail the required check. ` +
        `Add it to ${ci} → ${aggregate} → needs.`
    )
  }
  for (const name of needs) {
    if (!jobs.includes(name))
      failures.push(`\`${aggregate}.needs\` lists \`${name}\`, which is not a job.`)
  }
  const gate = doc.jobs[aggregate]
  const gateName = isObject(gate) && typeof gate.name === 'string' ? gate.name : aggregate
  const ruleset = options.ruleset
  if (!ruleset)
    return { ok: `\`${aggregate}\` gates all ${jobs.length - 1} jobs in ${ci}`, failures }
  if (!ruleset.requires.includes(gateName)) {
    failures.push(
      `the \`${ruleset.name}\` ruleset in ${ruleset.declaredIn} does not require \`${gateName}\`: ` +
        'the aggregate gate would block nothing.'
    )
  }
  const others = ruleset.requires.filter(c => c !== gateName)
  for (const other of others) {
    const workflow = ruleset.workflows[other]
    if (!workflow) {
      failures.push(
        `the \`${ruleset.name}\` ruleset waits on \`${other}\`, which no workflow is known to ` +
          "produce: add it to the aggregator's ruleset.workflows in gates.config.ts."
      )
    } else if (!ctx.exists(workflow)) {
      failures.push(
        `${workflow} is missing, but the \`${ruleset.name}\` ruleset still waits on \`${other}\`. ` +
          `Restore it, or drop the gate from ${ruleset.declaredIn} in the change that removes it from the ruleset.`
      )
    }
  }
  return {
    ok: `\`${aggregate}\` gates all ${jobs.length - 1} jobs in ${ci} (the ruleset also waits on: ${others.join(', ')})`,
    failures
  }
}

/** `bunx tool`, `npx tool` and `bun x tool` calls in one script. */
export function runnerCalls(script: string): { runner: string; tool: string }[] {
  const out: { runner: string; tool: string }[] = []
  for (const line of executable(script).split('\n')) {
    for (const m of line.matchAll(/\b(bunx|npx|bun\s+x)\s+(?:--[\w-]+\s+)*([@\w./-]+)/g)) {
      if (m[1] && m[2]) out.push({ runner: m[1].replace(/\s+/, ' '), tool: m[2] })
    }
  }
  return out
}

/** `tool@4.108.0` is pinned; `tool`, `tool@latest` and `tool@4` are not. */
export function toolIsPinned(tool: string): boolean {
  const at = tool.lastIndexOf('@')
  return at > 0 && /^\d+\.\d+\.\d+/.test(tool.slice(at + 1))
}

const toolName = (tool: string): string => {
  const at = tool.lastIndexOf('@')
  return at > 0 ? tool.slice(0, at) : tool
}

/** Every string a step can execute: `run`, and every `with:` input. */
function executableStrings(step: Yaml): string[] {
  const out: string[] = []
  if (typeof step.run === 'string') out.push(step.run)
  if (isObject(step.with)) {
    for (const v of Object.values(step.with)) if (typeof v === 'string') out.push(v)
  }
  return out
}

/**
 * Every `bunx`/`npx` tool with no manifest entry carries an exact version: it runs in jobs that
 * may hold deploy credentials. Names the lockfile resolves (exact dependency names and their bins)
 * need none.
 */
export function checkPinning(ctx: WorkflowContext, floor = 1): WorkflowVerdict {
  const failures: string[] = []
  const local = new Set<string>()
  for (const pkg of ctx.manifests.values()) {
    for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
      local.add(name)
      for (const bin of ctx.lockBins.get(name) ?? []) local.add(bin)
    }
  }
  let tools = 0
  if (ctx.files.length < floor) {
    failures.push(`only ${ctx.files.length} workflow file(s) scanned: expected at least ${floor}.`)
  }
  for (const f of ctx.files) {
    for (const { where, step } of stepsOf(f)) {
      for (const script of executableStrings(step)) {
        for (const { runner, tool } of runnerCalls(script)) {
          if (local.has(toolName(tool))) continue
          tools++
          if (!toolIsPinned(tool)) {
            failures.push(
              `${f.path} ${where}: \`${runner} ${tool}\` has no manifest entry and no exact ` +
                'version: it resolves whatever npm published last. Write `tool@X.Y.Z`, or add ' +
                'the tool to a manifest so the lockfile pins it.'
            )
          }
        }
      }
    }
  }
  return {
    ok: `${tools} one-off runner call(s) version-pinned across ${ctx.files.length} file(s)`,
    failures
  }
}

/** `environment: production` and `environment: { name: production }` both count. */
function environmentOf(job: Yaml): string | undefined {
  const env = job.environment
  if (typeof env === 'string') return env
  return isObject(env) && typeof env.name === 'string' ? env.name : undefined
}

const workflowsOnly = (ctx: WorkflowContext): readonly WorkflowFile[] =>
  ctx.files.filter(f => f.path.startsWith('.github/workflows/'))

/**
 * Every job that reads an Environment secret declares that Environment, and every Environment a
 * job names is declared. No job reads a retired secret. The sentinel, if any, stays outside every
 * Environment and maps every watched secret, so a value it can read proves a repository copy.
 */
export function checkSecretsEnv(ctx: WorkflowContext, decl: SecretsEnvOptions): WorkflowVerdict {
  const failures: string[] = []
  const retired = decl.retired ?? []
  const workflows = new Set<string>()
  // A name may live in more than one Environment; a job inside any of them may read it.
  const owner = new Map<string, string[]>()
  for (const e of decl.environments) {
    for (const s of e.secrets) owner.set(s, [...(owner.get(s) ?? []), e.name])
  }
  const declaredEnvs = new Set(decl.environments.map(e => e.name))
  const watched = [...owner.keys(), ...retired]
  const secretRef = new RegExp(`\\$\\{\\{\\s*secrets\\.(${watched.join('|')})\\b`, 'g')
  let readers = 0
  let sentinelSeen = false
  for (const f of workflowsOnly(ctx)) {
    const jobs = isObject(f.doc.jobs) ? f.doc.jobs : {}
    for (const [id, job] of Object.entries(jobs)) {
      if (!isObject(job)) continue
      const env = environmentOf(job)
      if (env !== undefined && !declaredEnvs.has(env)) {
        failures.push(
          `${f.path} job \`${id}\` names environment \`${env}\`, which ${decl.declaredIn} does not ` +
            'declare: declare it there (branches and secrets).'
        )
      }
      const names = watched.length
        ? [...new Set([...JSON.stringify(job).matchAll(secretRef)].map(m => m[1] as string))]
        : []
      if (decl.sentinel && f.path === decl.sentinel.file && id === decl.sentinel.job) {
        sentinelSeen = true
        const missing = watched.filter(s => !names.includes(s))
        if (env !== undefined) {
          failures.push(
            `${f.path} job \`${id}\` is the repository-secret sentinel and must declare no environment: ` +
              'inside one it reads the Environment copy and proves nothing.'
          )
        }
        if (missing.length) {
          failures.push(
            `${f.path} job \`${id}\` (the sentinel) does not map secrets.${missing.join(', secrets.')}: ` +
              'a repository-level copy of those would go unnoticed.'
          )
        }
        continue
      }
      for (const name of names.filter(n => retired.includes(n))) {
        failures.push(
          `${f.path} job \`${id}\` reads secrets.${name}, ${decl.retiredWhy ?? 'which lives outside GitHub: GitHub holds no copy'}.`
        )
      }
      const owned = names.filter(n => owner.has(n))
      if (owned.length === 0) continue
      readers++
      workflows.add(f.path)
      for (const name of owned) {
        const want = owner.get(name) ?? []
        if (env !== undefined && want.includes(env)) continue
        const admits = want
          .map(w => `${w} (${decl.environments.find(e => e.name === w)?.branches.join(', ')})`)
          .join(' or ')
        failures.push(
          `${f.path} job \`${id}\` reads secrets.${name} without \`environment: ${want.join('` or `')}\`: ` +
            `the secret lives only in ${admits}. Add the Environment under its \`runs-on:\`.`
        )
      }
    }
  }
  if (owner.size > 0 && readers === 0) {
    failures.push(
      `no job reads ${[...owner.keys()].join(', ')}: this would pass by doing nothing. ` +
        `If the secrets were renamed, update ${decl.declaredIn}.`
    )
  }
  if (decl.sentinel && !sentinelSeen) {
    failures.push(
      `the repository-secret sentinel (${decl.sentinel.file} job \`${decl.sentinel.job}\`) is missing: ` +
        `restore it or update the sentinel in ${decl.declaredIn}.`
    )
  }
  return {
    ok:
      `${readers} job(s) in ${workflows.size} workflow(s) read an Environment secret inside its ` +
      `declared Environment${decl.sentinel ? '; the sentinel stays outside' : ''}`,
    failures
  }
}

/** The invariants `options` turns on, by id. */
export function workflowInvariants(options: WorkflowsOptions): {
  readonly id: string
  readonly label: string
  readonly run: (context: WorkflowContext) => WorkflowVerdict
}[] {
  const { aggregator, pinning, secretsEnv } = options
  return [
    ...(aggregator
      ? [
          {
            id: 'aggregator',
            label: 'CI aggregate gate',
            run: (c: WorkflowContext) => checkAggregator(c, aggregator)
          }
        ]
      : []),
    ...(options.extra ?? []),
    ...(pinning === false
      ? []
      : [
          {
            id: 'pinning',
            label: 'runner pinning',
            run: (c: WorkflowContext) => checkPinning(c, pinning?.floor)
          }
        ]),
    ...(secretsEnv
      ? [
          {
            id: 'secrets-env',
            label: 'Environment secrets',
            run: (c: WorkflowContext) => checkSecretsEnv(c, secretsEnv)
          }
        ]
      : [])
  ]
}

/** Runs the workflow invariants over one parse of `.github/`. */
export function runWorkflows(
  context: CheckContext,
  options: WorkflowsOptions,
  load: () => WorkflowContext = () => loadWorkflowContext(context.root, options.excludeWorkspaces)
): number {
  const ctx = load()
  let failed = false
  for (const invariant of workflowInvariants(options)) {
    const { ok, failures } = invariant.run(ctx)
    if (failures.length === 0) {
      context.log(`✓ ${invariant.label}: ${ok}`)
      continue
    }
    failed = true
    context.error(`✗ ${invariant.label}:`)
    for (const f of failures) context.error(`    • ${f}`)
  }
  return failed ? 1 : 0
}

/**
 * What no workflow linter holds, from one real YAML parse of every workflow and composite action:
 * the aggregate job gates every CI job (`aggregator`), one-off `bunx`/`npx` tools are pinned
 * (`pinning`, on by default), and Environment secrets are read only inside their Environment
 * (`secretsEnv`). Each refuses to pass by absence. Runs under Bun.
 */
export function workflows(options: WorkflowsOptions): CheckSpec {
  const names = workflowInvariants(options).map(i => i.label)
  return builtinCheck(
    {
      id: 'workflows',
      guards: `workflow invariants: ${names.join(', ')}`,
      fix: 'each message names the file and the fix'
    },
    options,
    context => runWorkflows(context, options)
  )
}
