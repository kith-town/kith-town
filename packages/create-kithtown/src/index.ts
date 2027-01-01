/**
 * Writes a new Kith Framework game site from `template/`. Every file is copied as it is, with
 * two renames and the site's values filled in:
 *
 * - `_gitignore`, `_bun-version`, `_github/` and `_claude/` gain their dot back,
 *   because npm drops or renames some dotfiles from a tarball (`.gitignore` above all). Only
 *   those: `public/_headers` and an Astro `_partial` keep their underscore;
 * - a trailing `.tmpl` is dropped (`package.json.tmpl`), so the monorepo's own tools never
 *   read a template file as one of its own;
 * - `{{key}}` is replaced by the value `placeholders()` gives it. An unknown key is an error,
 *   so a typo never ships;
 * - lines between `{{#section}}` and `{{/section}}` lines are kept only when the site has
 *   that section (`rules`: a private rules repo; `noRules`: none; `kith`: its campaigns are kept
 *   on Kith.town; `noKith`: they are not), and the marker lines go either way.
 *
 * A site kept on Kith.town also gets `template-kith/`, whose files are added to `template/`'s or
 * take their place.
 *
 * Node >= 20 APIs only: `bun create` runs it under Bun, `npm create` under Node.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'

/** What one new site is called and where it lives. */
export interface SiteOptions {
  /** The folder to write, created if missing. It must be empty. */
  readonly dir: string
  /** The site's display name, as its header and page titles read: `moves.town`. */
  readonly name: string
  /** The site's apex domain, with no scheme: `moves.town`. */
  readonly domain: string
  /** The `kithtown` version the site pins: this package's own, as both share one version. */
  readonly kithtownVersion: string
  /**
   * The private repo that holds the game's rules text (`dh-rules`), checked out beside the
   * site. Given, the site gets `rules:find` and `rules:extract` and a gitignored `rules/`.
   */
  readonly rulesRepo?: string | undefined
  /** Whether it signs in through Kith.town and keeps its campaigns there, as Kith.town's game sites do. */
  readonly kith?: boolean | undefined
}

/** The optional parts a template file may mark, by name. */
export function sections(options: SiteOptions): ReadonlySet<string> {
  return new Set([
    options.rulesRepo === undefined ? 'noRules' : 'rules',
    options.kith ? 'kith' : 'noKith'
  ])
}

/** A domain as the CLI accepts it: lowercase labels joined by dots, no scheme or path. */
const DOMAIN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/**
 * A display name that reads the same everywhere it is written: a TS string, an HTML
 * attribute, Astro text, SVG (XML) and a JS or CSS comment.
 */
const SAFE_NAME = /^[^'"`\\<>{}&*/\n]+$/

/** Whether `value` is a bare domain such as `moves.town`. */
export function isDomain(value: string): boolean {
  return DOMAIN.test(value)
}

/** The Worker and npm package name for a domain: `moves.town` is `moves-town`. */
export function workerName(domain: string): string {
  return domain.replaceAll('.', '-')
}

/**
 * A rate limit's `namespace_id` for a domain: the family's sites share one Cloudflare account,
 * where two limits with one id would share a count, so each site's comes from its domain.
 */
export function rateLimitId(domain: string): string {
  let hash = 0
  for (const char of domain) hash = (hash * 31 + char.charCodeAt(0)) % 1_000_000
  return String(100_000 + hash)
}

/** What a site's own keys in the shared 1Password Environment start with: a shell variable name. */
export function keyPrefix(domain: string): string {
  const name = workerName(domain).replaceAll('-', '_').toUpperCase()
  return /^\d/.test(name) ? `SITE_${name}` : name
}

/** Every `{{key}}` a template file may use, and its value for these options. */
export function placeholders(options: SiteOptions): Readonly<Record<string, string>> {
  return {
    name: options.name,
    domain: options.domain,
    worker: workerName(options.domain),
    // A game's id is a slug, which has no double hyphen; a punycode domain does.
    gameId: workerName(options.domain).replace(/-+/g, '-'),
    kithtownVersion: options.kithtownVersion,
    rulesRepo: options.rulesRepo ?? '',
    rateLimitId: rateLimitId(options.domain),
    stagingRateLimitId: rateLimitId(`staging.${options.domain}`),
    keyPrefix: keyPrefix(options.domain),
    year: String(new Date().getUTCFullYear())
  }
}

/** Template names that stand for a dotfile or dot-folder at the site's root. */
const DOTTED: ReadonlySet<string> = new Set(['_gitignore', '_github', '_claude', '_bun-version'])

/** Where a template path lands in the new site. */
export function outputPath(templatePath: string): string {
  const [first = '', ...rest] = templatePath.split(/[\\/]/)
  const top = DOTTED.has(first) ? `.${first.slice(1)}` : first
  return [top, ...rest].join(sep).replace(/\.tmpl$/, '')
}

/** `text` with every `{{key}}` filled in. Throws on a key `values` lacks. */
export function fill(
  text: string,
  values: Readonly<Record<string, string>>,
  file = 'template',
  kept: ReadonlySet<string> = new Set()
): string {
  const known = new Set(['rules', 'noRules', 'kith', 'noKith'])
  const sectioned = text.replace(
    /^\{\{#([a-zA-Z]+)\}\}\n([\s\S]*?)^\{\{\/\1\}\}\n/gm,
    (_match, name: string, body: string) => {
      if (!known.has(name)) throw new Error(`${file}: unknown section {{#${name}}}`)
      return kept.has(name) ? body : ''
    }
  )
  if (/\{\{[#/]/.test(sectioned)) throw new Error(`${file}: a section marker without its pair`)
  return sectioned.replace(/\{\{([a-zA-Z]+)\}\}/g, (_match, key: string) => {
    const value = values[key]
    if (value === undefined) throw new Error(`${file}: unknown placeholder {{${key}}}`)
    return value
  })
}

function listFiles(root: string, dir = root): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...listFiles(root, path))
    else if (entry.isFile()) files.push(relative(root, path))
  }
  return files.sort()
}

/** Text files are filled in; anything with a NUL byte (an image) is copied as it is. */
function isText(bytes: Buffer): boolean {
  return !bytes.subarray(0, 8000).includes(0)
}

/**
 * The template's files for these options, by where each lands: `template-kith/`, beside
 * `templateDir`, is laid over it for a site on Kith.town.
 */
function templateFiles(templateDir: string, kith: boolean): Map<string, string> {
  const files = new Map<string, string>()
  for (const root of [templateDir, ...(kith ? [`${templateDir}-kith`] : [])])
    for (const file of listFiles(root)) files.set(outputPath(file), join(root, file))
  return files
}

/**
 * Writes the site from `templateDir` into `options.dir` and returns the paths it wrote,
 * relative to it. Refuses a folder that already holds anything.
 */
export function scaffold(templateDir: string, options: SiteOptions): string[] {
  const target = resolve(options.dir)
  if (existsSync(target) && (!statSync(target).isDirectory() || readdirSync(target).length > 0)) {
    throw new Error(`${options.dir} already exists and is not empty`)
  }
  const values = placeholders(options)
  const kept = sections(options)
  const written: string[] = []
  for (const [out, file] of templateFiles(resolve(templateDir), options.kith === true)) {
    const bytes = readFileSync(file)
    const content = isText(bytes) ? fill(bytes.toString('utf8'), values, file, kept) : bytes
    mkdirSync(dirname(join(target, out)), { recursive: true })
    writeFileSync(join(target, out), content)
    written.push(out)
  }
  if (kept.has('rules')) {
    // The rules text is copied in by `rules:extract` and never committed; the folder stays.
    const keep = join('rules', '.gitkeep')
    mkdirSync(join(target, 'rules'), { recursive: true })
    writeFileSync(join(target, keep), '')
    written.push(keep)
  }
  return written
}

/** The options from a command line, or the problem with it. */
export function parseArgs(
  argv: readonly string[],
  kithtownVersion: string
): { readonly options: SiteOptions } | { readonly error: string } {
  const positional: string[] = []
  const flags: Record<string, string> = {}
  let kith = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? ''
    if (!arg.startsWith('--')) {
      positional.push(arg)
      continue
    }
    if (arg === '--kith') {
      kith = true
      continue
    }
    const [key = '', inline] = arg.slice(2).split('=', 2)
    const value = inline ?? argv[++i]
    if (value === undefined) return { error: `--${key} needs a value` }
    flags[key] = value
  }
  const unknown = Object.keys(flags).filter(key => !['name', 'domain', 'rules-repo'].includes(key))
  if (unknown.length > 0) return { error: `unknown option --${unknown[0]}` }
  const [dir, ...extra] = positional
  if (dir === undefined)
    return { error: 'name the folder to create: bun create kithtown moves.town' }
  if (extra.length > 0) return { error: `one folder at a time, not ${positional.join(' ')}` }
  const folder = basename(resolve(dir))
  const domain = flags['domain'] ?? (isDomain(folder) ? folder : undefined)
  if (domain === undefined) {
    return { error: `${folder} is not a domain: pass the site's one with --domain moves.town` }
  }
  if (!isDomain(domain))
    return { error: `--domain ${domain} is not a bare domain such as moves.town` }
  const name = flags['name'] ?? domain
  if (!SAFE_NAME.test(name)) {
    return { error: `--name ${name} may not hold quotes, slashes, braces, angle brackets, & or *` }
  }
  const rulesRepo = flags['rules-repo']
  if (rulesRepo !== undefined && !/^[A-Za-z0-9._-]+$/.test(rulesRepo)) {
    return { error: `--rules-repo ${rulesRepo} is not a repo name such as dh-rules` }
  }
  return {
    options: {
      dir,
      name,
      domain,
      kithtownVersion,
      ...(rulesRepo === undefined ? {} : { rulesRepo }),
      ...(kith ? { kith } : {})
    }
  }
}
