#!/usr/bin/env node
/**
 * `bun create kithtown <folder> [--name <display name>] [--domain <domain>] [--rules-repo <repo>] [--kith]`
 *
 * The folder's name is the domain unless --domain says otherwise, and the display name is
 * the domain unless --name says otherwise. --kith keeps its accounts and campaigns on Kith.town.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs, scaffold } from './index'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string
}
const parsed = parseArgs(process.argv.slice(2), pkg.version)
if ('error' in parsed) {
  console.error(`create-kithtown: ${parsed.error}`)
  process.exit(1)
}
const { options } = parsed
try {
  const files = scaffold(fileURLToPath(new URL('../template', import.meta.url)), options)
  console.log(`Wrote ${options.name} (${files.length} files) to ${options.dir}, on kithtown ${pkg.version}.

Next:
  cd ${options.dir}
  git init
  bun install
  bun run dev

README.md says what to fill in first; AGENTS.md holds the rules every agent here follows.`)
} catch (error) {
  console.error(`create-kithtown: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
