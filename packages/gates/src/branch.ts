// Which branch and commit a build is of (see ./workers-builds.ts).
import type { BuildEnv, Shell } from './shell'

function git(sh: Shell, args: readonly string[]): string {
  const out = sh.read(['git', ...args])
  if (out === null) throw new Error(`git ${args.join(' ')} failed`)
  return out.trim()
}

/** The branch being built: Workers Builds names it (`WORKERS_CI_BRANCH`), else git does. */
export function branchOf(env: BuildEnv, sh: Shell): string {
  return env.WORKERS_CI_BRANCH || git(sh, ['rev-parse', '--abbrev-ref', 'HEAD'])
}

/** The commit being built: Workers Builds names it (`WORKERS_CI_COMMIT_SHA`), else git does. */
export function commitOf(env: BuildEnv, sh: Shell): string {
  return env.WORKERS_CI_COMMIT_SHA || git(sh, ['rev-parse', 'HEAD'])
}

/**
 * Refuse a command on the wrong branch: `want` true runs it only on the
 * production branch (a deploy), false never on it (a Preview).
 */
export function onlyOn(branch: string, production: string, want: boolean, what: string): void {
  if ((branch === production) !== want) {
    throw new Error(
      `${what} runs ${want ? 'only on' : 'never on'} ${production} (this is ${branch})`
    )
  }
}
