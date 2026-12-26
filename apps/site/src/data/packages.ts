// The framework's parts and the packages npm has, read from the workspace at build time,
// so the site never lists a hand-kept copy. Each one's card shows its README.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Astro bundles this module, so its import.meta.url moves. astro.config.mjs,
// which is not bundled, sets KITHTOWN_ROOT to apps/site wherever Astro starts.
const PACKAGES = resolve(process.env.KITHTOWN_ROOT ?? process.cwd(), '../../packages')
const REPO = 'https://github.com/kith-town/kith-town'

export interface KitPackage {
  /** The folder and the page slug: `ui` for @kithtown/ui. */
  readonly slug: string
  /** What a site imports it as (`kithtown/ui`), or a published package's own name. */
  readonly name: string
  /** Whether npm has it: the rest come inside `kithtown`. */
  readonly published: boolean
  readonly version: string
  readonly description: string
  readonly readme: string
  readonly source: string
}

interface Manifest {
  readonly name: string
  readonly version: string
  readonly description?: string
  readonly private?: boolean
}

function load(slug: string): KitPackage | undefined {
  const dir = join(PACKAGES, slug)
  if (!existsSync(join(dir, 'package.json'))) return undefined
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest
  const published = manifest.private !== true
  return {
    slug,
    name: published ? manifest.name : slug === 'core' ? 'kithtown' : `kithtown/${slug}`,
    published,
    version: manifest.version,
    description: manifest.description ?? '',
    readme: existsSync(join(dir, 'README.md')) ? readFileSync(join(dir, 'README.md'), 'utf8') : '',
    source: `${REPO}/tree/main/packages/${slug}`
  }
}

/** Every package in the repo, core first, then by name. */
export const packages: readonly KitPackage[] = readdirSync(PACKAGES, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => load(entry.name))
  .filter((pkg): pkg is KitPackage => pkg !== undefined)
  .sort((a, b) => (a.slug === 'core' ? -1 : b.slug === 'core' ? 1 : a.slug.localeCompare(b.slug)))

export const repo: string = REPO
