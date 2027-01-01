#!/usr/bin/env bun
/**
 * New sites, as `bun create kithtown` writes them, pass their own gates on this kit. Not a gate
 * while the starter is frozen (packages/create-kithtown/README.md). Packs `kithtown` and `create-kithtown`, makes a site with `--kith` and one without from the
 * packed starter, installs each over the packed kit, runs `bun run check` in it, then builds its
 * staging.
 *
 *   bun scripts/starter.ts                # both, in a folder that is removed again
 *   bun scripts/starter.ts --keep <dir>   # leaves them in <dir>, to look at
 */
import { $ } from 'bun'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const SITES: readonly { readonly domain: string; readonly flags: readonly string[] }[] = [
  { domain: 'moves.town', flags: ['--name', 'Moves Town', '--rules-repo', 'moves-rules'] },
  { domain: 'tables.town', flags: ['--name', 'Tables Town', '--kith'] }
]

/** A package, packed as Release publishes it. */
async function packed(name: string, into: string): Promise<string> {
  const from = join(ROOT, 'packages', name)
  const tgz = (await $`bun pm pack --destination ${into} --quiet`.cwd(from).text()).trim()
  return resolve(from, tgz)
}

const at = process.argv.indexOf('--keep')
const keep = at === -1 ? undefined : process.argv[at + 1]
const dir = keep === undefined ? mkdtempSync(join(tmpdir(), 'kithtown-starter-')) : resolve(keep)
let failed = 0
try {
  mkdirSync(dir, { recursive: true })
  const kit = await packed('kithtown', dir)
  await $`tar -xzf ${await packed('create-kithtown', dir)} -C ${dir}`
  const create = join(dir, 'package', 'dist', 'bin.js')
  for (const { domain, flags } of SITES) {
    console.log(`\n${domain} ${flags.join(' ')}`)
    const site = join(dir, domain)
    await $`bun ${create} ${site} --domain ${domain} ${flags}`.quiet()
    // The kit as it is here, which npm doesn't have yet.
    const manifest = join(site, 'package.json')
    const pkg = (await Bun.file(manifest).json()) as {
      workspaces: { catalog: Record<string, string> }
    }
    pkg.workspaces.catalog['kithtown'] = `file:${kit}`
    await Bun.write(manifest, `${JSON.stringify(pkg, null, 2)}\n`)
    // Its gates read what git tracks, and the migrations one compares with what GitHub's main has.
    await $`git init -q -b main && git add -A`.cwd(site).quiet()
    await $`git -c user.name=starter -c user.email=starter@localhost commit -q --no-verify -m new && git update-ref refs/remotes/origin/main HEAD`
      .cwd(site)
      .quiet()
    const { exitCode } = await $`bun install && bun run check`.cwd(site).nothrow()
    if (exitCode !== 0) {
      console.error(`FAIL ${domain}: a new site does not pass its own gates`)
      failed += 1
      continue
    }
    // As the shared Deploy runs it for a green main.
    const staging = await $`bun tools/workers-builds.ts build`
      .cwd(site)
      .env({
        ...process.env,
        TARGET: 'staging',
        WORKERS_CI_BRANCH: 'main',
        WORKERS_CI_COMMIT_SHA: 'a'.repeat(40)
      })
      .quiet()
      .nothrow()
    const output = join(site, 'apps/web/.cloudflare/output/v1/workers/default')
    const built = await Bun.file(join(output, 'worker.config.json')).text()
    const home = await Bun.file(join(output, 'assets/index.html')).text()
    if (
      staging.exitCode !== 0 ||
      !built.includes(`"${domain.replaceAll('.', '-')}-staging"`) ||
      !home.includes(`https://staging.${domain}/`)
    ) {
      console.error(staging.stderr.toString())
      console.error(`FAIL ${domain}: its staging build is not staging's`)
      failed += 1
    }
  }
} finally {
  if (keep === undefined) rmSync(dir, { recursive: true, force: true })
}
process.exit(failed === 0 ? 0 : 1)
