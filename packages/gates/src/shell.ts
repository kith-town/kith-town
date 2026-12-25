/** What the deploy commands (`workers-builds.ts`) touch outside themselves. */

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

/** The build's variables (`process.env`, or a test's stand-in). */
export type BuildEnv = Record<string, string | undefined>

/** What the commands touch outside themselves, so a site's tests can stand in for it. */
export interface Shell {
  /** Run a command with the build's output; throws when it fails. */
  run(cmd: readonly string[], opts?: { cwd?: string; env?: BuildEnv }): void
  /** A command's output, or null when it fails. */
  read(cmd: readonly string[], cwd?: string): string | null
  /** A file's text. */
  file(path: string): string
}

/** The real shell: child processes run from `root`, their output the build's. */
export function nodeShell(root: string): Shell {
  return {
    run(cmd, opts = {}) {
      process.stdout.write(`$ ${cmd.join(' ')}\n`)
      const [bin = '', ...args] = cmd
      const proc = spawnSync(bin, args, {
        cwd: opts.cwd ?? root,
        env: { ...process.env, ...opts.env },
        stdio: 'inherit'
      })
      if (proc.status !== 0) throw new Error(`${cmd.join(' ')} ${why(proc)}`)
    },
    read(cmd, cwd = root) {
      const [bin = '', ...args] = cmd
      const proc = spawnSync(bin, args, { cwd, encoding: 'utf8' })
      if (proc.status === 0) return proc.stdout
      if (proc.error) process.stderr.write(`${cmd.join(' ')} ${why(proc)}\n`)
      return null
    },
    file: path => readFileSync(path, 'utf8')
  }
}

/** Why a process failed: its exit code, the signal that killed it, or why it never started. */
function why(proc: {
  status: number | null
  signal: NodeJS.Signals | null
  error?: Error
}): string {
  if (proc.error) return `could not run: ${proc.error.message}`
  if (proc.signal) return `was killed by ${proc.signal}`
  return `exited ${proc.status}`
}
