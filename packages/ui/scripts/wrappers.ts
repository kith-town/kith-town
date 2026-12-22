// Writes every element's framework wrappers from elements.json, the one list of
// the elements, their properties and their events:
//
//   src/react/<module>.ts   src/vue/<module>.ts   astro/<Name>.astro   src/svelte.ts
//
// Kith.town's own elements (a module under `kith/`) keep all four in the opt-in
// area: src/kith/react/, src/kith/vue/, astro/kith/ and src/kith/svelte.ts.
//
// and the element subpaths in package.json's exports (bunup.config.ts reads
// elements.json itself). An Astro wrapper marked `"astro": "custom"` keeps its
// own body below its props; the rest of every file is written here.
//
//   bun scripts/wrappers.ts           write them
//   bun scripts/wrappers.ts --check   exit 1, naming each file that differs
//
// A new element: add it to elements.json, run this, then `bun --filter kithtown exports`.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'

const root = join(import.meta.dir, '..')
const repo = join(root, '../..')

interface Prop {
  readonly name: string
  readonly type: string
  readonly doc?: string
  /** The attribute Svelte's markup names, where it is not the property's name. */
  readonly attribute?: string
  /** `false`: not passed through Astro (a function or an element, which cannot be server-rendered). */
  readonly astro?: false
}

interface ElementEvent {
  /** The React handler: `onStSelect`. */
  readonly name: string
  /** The DOM event: `st-select`. */
  readonly event: string
  /** The event's type: `StSelectEvent`. */
  readonly type: string
  readonly doc?: string
}

export interface ElementSpec {
  /** Its entry in src/, without `.ts`; `kith/<name>` for one of Kith.town's own. */
  readonly module: string
  readonly name: string
  readonly tag: string
  /** `custom`: its Astro body is its own (slots, styles); only its props are written. */
  readonly astro?: 'custom'
  /** Types the props and events name, by the module (an element entry) that exports them. */
  readonly types?: Readonly<Record<string, readonly string[]>>
  /** The types each wrapper passes on, where not every type it names. */
  readonly reexports?: Readonly<Record<string, readonly string[]>>
  /** Pass on every type in `types`. */
  readonly reexportTypes?: boolean
  /** Values the React wrapper passes on (a helper made for it), by module. */
  readonly reexportValues?: Readonly<Record<string, readonly string[]>>
  readonly props: readonly Prop[]
  readonly events: readonly ElementEvent[]
}

export const ELEMENTS: readonly ElementSpec[] = JSON.parse(
  readFileSync(join(root, 'elements.json'), 'utf8')
)

const GENERATED =
  '// Written by scripts/wrappers.ts from elements.json: edit those, never this file.'

/** The element's area as a path prefix, `kith/` or none, and its module's own name. */
const place = (el: ElementSpec): { area: 'kith/' | ''; base: string } =>
  el.module.startsWith('kith/')
    ? { area: 'kith/', base: el.module.slice('kith/'.length) }
    : { area: '', base: el.module }

/** `to` as an import from a file in `dir`, both paths in the package. */
const from = (dir: string, to: string): string => {
  const path = posix.relative(dir, to)
  return path.startsWith('.') ? path : `./${path}`
}

const key = (name: string): string => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : `'${name}'`)

/** The type with `| undefined`, a function type in parentheses so it is the prop that may be undefined. */
const orUndefined = (type: string): string =>
  `${type.includes('=>') ? `(${type})` : type} | undefined`

const docLines = (doc: string | undefined, indent: string): string[] =>
  doc === undefined ? [] : [`${indent}/** ${doc} */`]

/** The imported names a set of types mentions, by module. */
function usedTypes(el: ElementSpec, text: string): [string, string[]][] {
  return Object.entries(el.types ?? {})
    .map(([module, names]): [string, string[]] => [
      module,
      names.filter(name => new RegExp(`\\b${name}\\b`).test(text))
    ])
    .filter(([, names]) => names.length > 0)
}

const importLine = (names: readonly string[], module: string): string =>
  `import type { ${names.join(', ')} } from '${module}'`

function propsBlock(el: ElementSpec, props: readonly Prop[], withEvents: boolean): string[] {
  const lines: string[] = []
  for (const prop of props) {
    lines.push(...docLines(prop.doc, '  '))
    lines.push(`  readonly ${key(prop.name)}?: ${orUndefined(prop.type)}`)
  }
  if (withEvents)
    for (const event of el.events) {
      lines.push(...docLines(event.doc, '  '))
      lines.push(`  readonly ${event.name}?: ((event: ${event.type}) => void) | undefined`)
    }
  return lines
}

export function reactWrapper(el: ElementSpec): string {
  const at = (module: string): string => from(`src/${place(el).area}react`, `src/${module}`)
  const body = propsBlock(el, el.props, true)
  const reexports = el.reexports ?? (el.reexportTypes ? el.types : undefined) ?? {}
  const events = el.events.map(event => `  ${event.name}: '${event.event}'`)
  return [
    `// <${el.name}>: <${el.tag}> for React. Props are the element's properties; see ${at(el.module)}.ts.`,
    GENERATED,
    `import { wrap } from '${at('internal/react')}'`,
    `import type { Wrapper } from '${at('internal/react')}'`,
    ...usedTypes(el, body.join('\n')).map(([module, names]) => importLine(names, at(module))),
    `import '${at(el.module)}'`,
    '',
    ...Object.entries(el.reexportValues ?? {}).map(
      ([module, names]) => `export { ${names.join(', ')} } from '${at(module)}'`
    ),
    ...Object.entries(reexports).map(
      ([module, names]) => `export type { ${names.join(', ')} } from '${at(module)}'`
    ),
    ...(Object.keys(reexports).length + Object.keys(el.reexportValues ?? {}).length > 0
      ? ['']
      : []),
    body.length > 0
      ? `export interface ${el.name}Props {\n${body.join('\n')}\n}`
      : `export type ${el.name}Props = Record<never, never>`,
    '',
    `export const ${el.name}: Wrapper<${el.name}Props> = wrap<${el.name}Props>('${el.tag}'${
      events.length > 0 ? `, {\n${events.join(',\n')}\n}` : ''
    })`,
    ''
  ].join('\n')
}

export function vueWrapper(el: ElementSpec): string {
  const at = (module: string): string => from(`src/${place(el).area}vue`, `src/${module}`)
  const body = propsBlock(el, el.props, false)
  return [
    `// <${el.name}>: <${el.tag}> for Vue. Props are the element's properties; listen with \`@st-…\`.`,
    GENERATED,
    `import { wrapVue } from '${at('internal/vue')}'`,
    `import type { VueWrapper } from '${at('internal/vue')}'`,
    ...usedTypes(el, body.join('\n')).map(([module, names]) => importLine(names, at(module))),
    `import '${at(el.module)}'`,
    '',
    body.length > 0
      ? `export type ${el.name}Props = {\n${body.join('\n')}\n}`
      : `export type ${el.name}Props = Record<never, never>`,
    '',
    // A hyphenated name (aria-label) stays out of the list: Vue would camelize it, and as a
    // fallthrough attribute it reaches the element as written.
    `export const ${el.name}: VueWrapper<${el.name}Props> = wrapVue<${el.name}Props>('St${el.name}', '${el.tag}', [${el.props
      .filter(prop => !prop.name.includes('-'))
      .map(prop => `'${prop.name}'`)
      .join(', ')}])`,
    ''
  ].join('\n')
}

/** A built module as an Astro wrapper imports it. */
const astroDist = (el: ElementSpec, module: string): string =>
  `${from(posix.dirname(astroPath(el)), `dist/${module}`)}.js`

const ASTRO_BODY = (
  el: ElementSpec
): string => `const { class: className, ...properties } = Astro.props
let inner = Astro.slots.has('default') ? await Astro.slots.render('default') : ''
const html = await renderElement('${el.tag}', { ...properties, class: className }, inner)
---

<Fragment set:html={html} />

<script>
import '${astroDist(el, el.module)}'
</script>
`

/** An Astro wrapper: its head written here, its body the standard one or its own (`custom`). */
export function astroWrapper(el: ElementSpec, current: string | null): string {
  const props = propsBlock(
    el,
    el.props.filter(prop => prop.astro !== false),
    false
  )
  let body = ASTRO_BODY(el)
  if (el.astro === 'custom') {
    if (current === null) throw new Error(`${el.name}.astro is custom but missing`)
    const at = current.indexOf('\n}\n\n', current.indexOf('interface Props {'))
    if (at < 0) throw new Error(`${el.name}.astro: no Props interface to keep the body after`)
    body = current.slice(at + '\n}\n\n'.length)
  }
  return [
    '---',
    `// <${el.tag}> for Astro, server-rendered with its shadow root filled in, then`,
    '// upgraded in the browser by the element itself. Props are its properties.',
    el.astro === 'custom'
      ? '// Written by scripts/wrappers.ts from elements.json down to Props; the rest is its own.'
      : GENERATED,
    `import { renderElement } from '${astroDist(el, `${place(el).area}ssr`)}'`,
    ...usedTypes(el, props.join('\n')).map(([module, names]) =>
      importLine(names, astroDist(el, module))
    ),
    '',
    'interface Props {',
    ...props,
    '  readonly class?: string | undefined',
    '  readonly id?: string | undefined',
    '  readonly slot?: string | undefined',
    '}',
    '',
    body
  ].join('\n')
}

export function svelteTypes(all: readonly ElementSpec[], area: 'kith/' | ''): string {
  const elements = all.filter(el => place(el).area === area)
  const imports = new Map<string, Set<string>>()
  const imported = new Set<string>()
  const blocks: string[] = []
  for (const el of elements) {
    const lines: string[] = []
    for (const prop of el.props) {
      lines.push(...docLines(prop.doc, '      '))
      lines.push(`      readonly ${key(prop.attribute ?? prop.name)}?: ${orUndefined(prop.type)}`)
    }
    // A DOM event (click, change) is typed by HTMLAttributes already.
    for (const event of el.events.filter(event => event.event.startsWith('st-'))) {
      lines.push(...docLines(event.doc, '      '))
      lines.push(`      readonly 'on${event.event}'?: (event: ${event.type}) => void`)
    }
    for (const [module, names] of usedTypes(el, lines.join('\n'))) {
      const set = imports.get(module) ?? new Set<string>()
      // A name two elements export (Space) is imported once, from the first.
      for (const name of names) if (!imported.has(name)) set.add(name)
      for (const name of names) imported.add(name)
      if (set.size > 0) imports.set(module, set)
    }
    blocks.push(
      lines.length > 0
        ? `    '${el.tag}': Base & {\n${lines.join('\n')}\n    }`
        : `    '${el.tag}': Base`
    )
  }
  return [
    "// Svelte needs no wrapper: Svelte 5 sets a custom element's properties and",
    "// listens for its events directly. This entry adds the elements' types to",
    "// Svelte's markup. Import it once for types, and each element for its tag:",
    '//',
    '//   <script>',
    `//     import '@kithtown/ui/${area === '' ? 'search' : 'kith/managed-by'}'`,
    `//     import type {} from '@kithtown/ui/${area}svelte'`,
    '//   </script>',
    area === ''
      ? '//   <st-search filter results={items} onst-select={e => go(e.detail.result)} />'
      : '//   <st-managed-by name={table.name} href={table.url} />',
    GENERATED,
    "import type { HTMLAttributes } from 'svelte/elements'",
    ...[...imports].map(([module, names]) =>
      importLine([...names], from(`src/${area}`, `src/${module}`))
    ),
    '',
    '/** What every element takes: the attributes any HTML element does. */',
    'type Base = HTMLAttributes<HTMLElement>',
    '',
    "declare module 'svelte/elements' {",
    '  interface SvelteHTMLElements {',
    ...blocks,
    '  }',
    '}',
    ''
  ].join('\n')
}

const astroPath = (el: ElementSpec): string => `astro/${place(el).area}${el.name}.astro`

/** Every file this writes, by its path in the package, unformatted. */
export function wrapperFiles(read: (path: string) => string | null): Map<string, string> {
  const files = new Map<string, string>()
  for (const el of ELEMENTS) {
    const { area, base } = place(el)
    files.set(`src/${area}react/${base}.ts`, reactWrapper(el))
    files.set(`src/${area}vue/${base}.ts`, vueWrapper(el))
    files.set(astroPath(el), astroWrapper(el, read(astroPath(el))))
  }
  files.set('src/svelte.ts', svelteTypes(ELEMENTS, ''))
  files.set('src/kith/svelte.ts', svelteTypes(ELEMENTS, 'kith/'))
  return files
}

/** package.json's exports with every element's four subpaths, in place where they were. */
export function withElementExports(
  exports: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  const entry = (path: string) => ({
    import: { types: `./dist/${path}.d.ts`, default: `./dist/${path}.js` }
  })
  const wanted = new Map<string, unknown>()
  for (const el of ELEMENTS) {
    wanted.set(`./${el.module}`, entry(el.module))
    const { area, base } = place(el)
    for (const framework of ['react', 'vue'])
      wanted.set(`./${area}${framework}/${base}`, entry(`${area}${framework}/${base}`))
    wanted.set(`./${area}astro/${base}`, `./${astroPath(el)}`)
  }
  const elementKey = /^\.\/(kith\/)?(react|vue|astro)\/[\w-]+$/
  const out: Record<string, unknown> = {}
  for (const [path, target] of Object.entries(exports)) {
    if (wanted.has(path)) {
      out[path] = wanted.get(path)
      wanted.delete(path)
    } else if (!elementKey.test(path)) out[path] = target
  }
  for (const [path, target] of wanted) out[path] = target
  return out
}

/** Biome's format of each file, as the repo's config writes it. */
async function formatted(files: Map<string, string>): Promise<Map<string, string>> {
  const dir = mkdtempSync(join(tmpdir(), 'kithtown-wrappers-'))
  try {
    for (const [path, text] of files) await Bun.write(join(dir, path), text)
    const run = Bun.spawnSync(
      ['bunx', 'biome', 'format', '--write', `--config-path=${join(repo, 'biome.json')}`, dir],
      { cwd: repo, stdout: 'pipe', stderr: 'pipe' }
    )
    if (run.exitCode !== 0) throw new Error(`biome format failed:\n${run.stderr.toString()}`)
    const out = new Map<string, string>()
    for (const path of files.keys()) out.set(path, await Bun.file(join(dir, path)).text())
    return out
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const readText = (path: string): string | null => {
  try {
    return readFileSync(join(root, path), 'utf8')
  } catch {
    return null
  }
}

/** Each path whose committed text differs from what this writes. */
export async function staleWrappers(): Promise<string[]> {
  const files = await formatted(wrapperFiles(readText))
  const stale = [...files].filter(([path, text]) => readText(path) !== text).map(([path]) => path)
  const pkg = JSON.parse(readText('package.json') ?? '{}')
  if (JSON.stringify(withElementExports(pkg.exports)) !== JSON.stringify(pkg.exports))
    stale.push('package.json')
  return stale
}

if (import.meta.main) {
  if (process.argv.includes('--check')) {
    const stale = await staleWrappers()
    for (const path of stale) console.error(`✗ ${path} differs from elements.json`)
    if (stale.length > 0) {
      console.error('Run bun scripts/wrappers.ts in packages/ui.')
      process.exit(1)
    }
  } else {
    for (const [path, text] of await formatted(wrapperFiles(readText))) {
      await Bun.write(join(root, path), text)
    }
    const pkg = JSON.parse(readText('package.json') ?? '{}')
    pkg.exports = withElementExports(pkg.exports)
    await Bun.write(join(root, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`)
  }
}
