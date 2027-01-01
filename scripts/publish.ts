#!/usr/bin/env bun
/**
 * Publishes `kithtown` and `create-kithtown`, the packages under packages/ that are not private,
 * when npm does not have their version yet.
 *
 *   bun scripts/publish.ts            # publish (CI only: npm Trusted Publishing, no token)
 *   bun scripts/publish.ts --dry-run  # pack and check each tarball, publish nothing
 *
 * `bun pm pack` resolves `workspace:` ranges; the tarball is refused if one survives. In CI,
 * npm authenticates by OIDC (the job needs `id-token: write`) and `--provenance` attests the
 * build. Each publish is reported to changesets/action through CHANGESETS_OUTPUT so it tags
 * and releases it. Never run `npm publish` or `bun publish` in a package directory.
 */
import { $ } from 'bun'
import { appendFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const dryRun = process.argv.includes('--dry-run')
/**
 * Packages that write a new site pinned to `kithtown` at their own version (`bun create kithtown`).
 * Frozen, it keeps the version npm has, so a release skips it.
 */
const STARTERS: ReadonlySet<string> = new Set(['create-kithtown'])

interface Pkg {
  readonly name: string
  readonly version: string
  readonly private?: boolean
}

async function readPackages(): Promise<{ pkg: Pkg; dir: string }[]> {
  const found: { pkg: Pkg; dir: string }[] = []
  for (const entry of readdirSync(join(ROOT, 'packages'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(ROOT, 'packages', entry.name)
    const file = Bun.file(join(dir, 'package.json'))
    if (!(await file.exists())) continue
    const pkg = (await file.json()) as Pkg
    if (!pkg.private) found.push({ pkg, dir })
  }
  // Starters last: they pin `kithtown` at their own version, so it must be on npm first.
  return found.sort((a, b) => Number(STARTERS.has(a.pkg.name)) - Number(STARTERS.has(b.pkg.name)))
}

async function onNpm(name: string, version: string): Promise<boolean> {
  const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}/${version}`)
  return response.ok
}

/** npm takes minutes to serve a version it just accepted: poll until it does. */
async function waitForNpm(name: string, version: string): Promise<boolean> {
  for (let attempt = 1; attempt <= 40; attempt++) {
    // A network blip counts as not there yet, so one bad fetch does not end the release.
    if (await onNpm(name, version).catch(() => false)) return true
    console.log(`waiting for ${name}@${version} on npm (${attempt}/40)`)
    await Bun.sleep(15_000)
  }
  return false
}

async function assertNoWorkspaceProtocol(tgz: string, name: string): Promise<void> {
  const manifest = JSON.parse(await $`tar -xzOf ${tgz} package/package.json`.text()) as Record<
    string,
    unknown
  >
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    const deps = manifest[field]
    if (deps && typeof deps === 'object') {
      for (const [dep, range] of Object.entries(deps)) {
        if (typeof range === 'string' && range.startsWith('workspace:')) {
          throw new Error(`${name}: ${field}.${dep} is still ${range}; refusing to publish`)
        }
      }
    }
  }
}

const packDir = mkdtempSync(join(tmpdir(), 'kithtown-publish-'))
const failed: string[] = []
try {
  await $`bun run build`.cwd(ROOT)
  for (const { pkg, dir } of await readPackages()) {
    if (!dryRun && (await onNpm(pkg.name, pkg.version))) {
      console.log(`skip ${pkg.name}@${pkg.version}: already on npm`)
      continue
    }
    if (
      STARTERS.has(pkg.name) &&
      !dryRun &&
      (failed.length > 0 || !(await waitForNpm('kithtown', pkg.version)))
    ) {
      console.error(
        `hold ${pkg.name}@${pkg.version}: kithtown@${pkg.version} is not on npm, so its sites could not install`
      )
      failed.push(pkg.name)
      continue
    }
    try {
      const tgz = (await $`bun pm pack --destination ${packDir} --quiet`.cwd(dir).text()).trim()
      await assertNoWorkspaceProtocol(tgz, pkg.name)
      if (dryRun) {
        console.log(`packed ${pkg.name}@${pkg.version} (dry run)`)
        continue
      }
      const provenance = process.env['GITHUB_ACTIONS'] ? ['--provenance'] : []
      await $`npm publish ${tgz} --access public ${provenance}`
      console.log(`published ${pkg.name}@${pkg.version}`)
      const output = process.env['CHANGESETS_OUTPUT']
      if (output) {
        const event = { type: 'git-tag', tag: `${pkg.name}@${pkg.version}`, packageName: pkg.name }
        appendFileSync(output, `${JSON.stringify(event)}\n`)
      }
    } catch (error) {
      console.error(`failed ${pkg.name}@${pkg.version}:`, error)
      failed.push(pkg.name)
    }
  }
} finally {
  rmSync(packDir, { recursive: true, force: true })
}
if (failed.length > 0) {
  console.error(`\n${failed.length} package(s) failed: ${failed.join(', ')}`)
  process.exit(1)
}
