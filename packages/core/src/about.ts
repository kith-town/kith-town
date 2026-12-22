/**
 * Jrvs's "About the dev" bio, the one text every family site shows. Its source of truth is
 * `about.md` in github.com/alxjrvs/about; a site reads it at build with `loadAbout()` and
 * renders `heading` and `paragraphs` in its own look. When the fetch fails (offline, or the repo
 * is private and the build has no token), `loadAbout` uses `ABOUT_FALLBACK`, the copy shipped
 * here, so a build never breaks on it.
 *
 * The file's shape is a contract (that repo's `bun run check` holds it): one `# Heading` line,
 * then plain paragraphs separated by blank lines, whose only markup is `[label](https://…)`.
 */

/** Where `about.md` is read from: the raw file on alxjrvs/about's `main`. */
export const ABOUT_URL = 'https://raw.githubusercontent.com/alxjrvs/about/main/about.md'

/** The copy `loadAbout` falls back to. Keep it word for word with alxjrvs/about. */
export const ABOUT_FALLBACK = `# About the Dev

[Jrvs](https://alxjrvs.com/) is a third-generation Norman Rockwell painting. He enjoys TTRPGs, "Weird Al" Yankovic originals, and the 2010 DreamWorks Motion Picture Film "Megamind", among other things.
`

/** One run of a paragraph: plain text, or a link. */
export type AboutRun =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'link'; readonly text: string; readonly href: string }

/** The bio, parsed: the section's title and its paragraphs. */
export interface About {
  readonly heading: string
  readonly paragraphs: readonly (readonly AboutRun[])[]
  /** The markdown it was parsed from, for a site with its own renderer. */
  readonly markdown: string
  /** `live` when read from `ABOUT_URL`, `fallback` when it is the kit's copy. */
  readonly source: 'live' | 'fallback'
}

/** Characters that are markup outside a link: emphasis, code, HTML, brackets. */
const MARKUP = new Set(['*', '_', '`', '<', '>', '[', ']'])

/**
 * Splits one paragraph into text and link runs, scanning once (no backtracking regex: the
 * file is fetched, so it is input). Lines are joined with one space. Throws on markup other
 * than an `[label](https://…)` link.
 */
function runsOf(paragraph: string): AboutRun[] {
  const lines = paragraph.split('\n').map(line => line.trim())
  for (const line of lines) {
    if (
      line.startsWith('#') ||
      line.startsWith('>') ||
      /^[-+*] /.test(line) ||
      /^\d+\. /.test(line)
    ) {
      throw new Error(`about.md: only plain paragraphs and links: "${line.slice(0, 60)}"`)
    }
  }
  const text = lines.filter(line => line !== '').join(' ')
  const runs: AboutRun[] = []
  const broken = (): Error =>
    new Error(`about.md: only plain paragraphs and links: "${text.slice(0, 60)}"`)
  const pushText = (chunk: string): void => {
    if (chunk === '') return
    for (const ch of chunk) if (MARKUP.has(ch)) throw broken()
    const last = runs.at(-1)
    if (last?.kind === 'text') runs[runs.length - 1] = { kind: 'text', text: last.text + chunk }
    else runs.push({ kind: 'text', text: chunk })
  }
  const step = (from: number): void => {
    const open = text.indexOf('[', from)
    if (open === -1) {
      pushText(text.slice(from))
      return
    }
    pushText(text.slice(from, open))
    const close = text.indexOf('](', open + 1)
    const end = close === -1 ? -1 : text.indexOf(')', close + 2)
    if (close === -1 || end === -1) throw broken()
    const label = text.slice(open + 1, close)
    const href = text.slice(close + 2, end)
    if (label === '' || [...label].some(ch => MARKUP.has(ch))) throw broken()
    if (!href.startsWith('https://') || /\s/.test(href)) throw broken()
    runs.push({ kind: 'link', text: label, href })
    step(end + 1)
  }
  step(0)
  return runs
}

/**
 * Parses `about.md`. Throws when the text breaks the shape: no `# Heading` first, no
 * paragraph, or markup other than a link (HTML, comments included, is markup).
 */
export function parseAbout(markdown: string, source: About['source'] = 'live'): About {
  const blocks = markdown
    .split('\n')
    .reduce<string[][]>(
      (acc, line) => {
        if (line.trim() === '') acc.push([])
        else acc[acc.length - 1]?.push(line)
        return acc
      },
      [[]]
    )
    .filter(block => block.length > 0)
  const first = blocks[0] ?? []
  const heading = first.length === 1 && first[0]?.startsWith('# ') ? first[0].slice(2).trim() : ''
  if (heading === '') throw new Error('about.md must open with one `# Heading` line')
  const paragraphs = blocks.slice(1).map(block => block.join('\n'))
  if (paragraphs.length === 0) throw new Error('about.md has no paragraph under its heading')
  return { heading, paragraphs: paragraphs.map(runsOf), markdown, source }
}

/** What `loadAbout` may be given: a `fetch` to use, another address, a time limit. */
export interface LoadAboutOptions {
  readonly fetch?: (url: string, init?: { signal?: AbortSignal }) => Promise<Response>
  readonly url?: string
  /** Milliseconds before it gives up and falls back. Default 5000. */
  readonly timeoutMs?: number
  /** Told why it fell back. Default `console.warn`. */
  readonly warn?: (message: string) => void
}

/**
 * Reads the bio from alxjrvs/about, for a build. Never throws: on any failure (network,
 * HTTP status, a file that breaks the shape) it returns `ABOUT_FALLBACK`, parsed, and warns.
 */
export async function loadAbout(options: LoadAboutOptions = {}): Promise<About> {
  const url = options.url ?? ABOUT_URL
  const warn = options.warn ?? ((message: string) => console.warn(message))
  const get = options.fetch ?? ((u: string, init?: { signal?: AbortSignal }) => fetch(u, init))
  try {
    const response = await get(url, { signal: AbortSignal.timeout(options.timeoutMs ?? 5000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return parseAbout(await response.text(), 'live')
  } catch (error) {
    warn(
      `[about] ${url} not read (${error instanceof Error ? error.message : String(error)}); using the kit's copy`
    )
    return parseAbout(ABOUT_FALLBACK, 'fallback')
  }
}
