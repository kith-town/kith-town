// A campaign's wiki, which Kith.town keeps and its game sites show too (`@kithtown/core/kith`):
// the wiki's own small language, and what a site's page asks for and is answered.

/** Every campaign's kinds, in order: what one page of it is, and what many are. */
export const WIKI_KINDS: readonly WikiKind[] = [
  { id: 'character', one: 'Character', many: 'Characters' },
  { id: 'npc', one: 'NPC', many: 'NPCs' },
  { id: 'place', one: 'Place', many: 'Places' },
  { id: 'item', one: 'Item', many: 'Items' },
  { id: 'lore', one: 'Lore', many: 'Lore' }
]

/** A kind of page. */
export interface WikiKind {
  readonly id: string
  readonly one: string
  readonly many: string
}

export const WIKI_LIMITS = {
  title: 120,
  kind: 40,
  summary: 160,
  body: 50_000,
  gmNotes: 20_000,
  pages: 1000
} as const

/** The biggest picture a wiki page takes. */
export const WIKI_PICTURE_BYTES: number = 10 * 1024 * 1024
export const WIKI_PICTURE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif'
] as const

export const kindNamed = (kind: string): WikiKind | undefined =>
  WIKI_KINDS.find(one => one.id === kind)
/** "NPC": a kind of page, for one of them. One of the campaign's own is its own name. */
export const kindOne = (kind: string): string => kindNamed(kind)?.one ?? kind

export const nameKey = (name: string): string =>
  name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
/** Whether two titles, or two kinds, are the same name. */
export const sameName = (a: string, b: string): boolean => nameKey(a) === nameKey(b)

/** `[[Title]]` or `[[Title|other words]]`: a link to the page with that title. */
export const wikiLinks = (): RegExp => /\[\[([^[\]|\n]{1,160})(?:\|([^[\]\n]{1,300}))?\]\]/g

export interface WikiLink {
  title: string
  words: string
}

/** Every link in a text, in order. */
export const linksIn = (text: string): WikiLink[] =>
  [...text.matchAll(wikiLinks())].map(([, title = '', words]) => ({
    title: title.trim(),
    words: (words ?? title).trim()
  }))

/** The words of a text with its links read as plain words, for wherever a link can't go. */
export const withoutLinks = (text: string): string =>
  text.replace(wikiLinks(), (_, title: string, words?: string) => (words ?? title).trim())

/** The kinds that have a page, in their order, the campaign's own last: each with its pages. */
export function byKind<Page extends { readonly kind: string }>(
  pages: readonly Page[]
): { id: string; many: string; pages: Page[] }[] {
  const own = [...new Set(pages.map(page => page.kind))]
    .filter(kind => !kindNamed(kind))
    .sort((a, b) => a.localeCompare(b))
    .map(kind => ({ id: kind, many: kind }))
  return [...WIKI_KINDS, ...own]
    .map(({ id, many }) => ({ id, many, pages: pages.filter(page => page.kind === id) }))
    .filter(kind => kind.pages.length > 0)
}

interface Titled {
  readonly title: string
  readonly oldTitles: readonly string[]
  readonly hidden: boolean
}

/** The page a title in `[[ ]]` leads to: what one is called now before what another was. */
export function finder<Page extends Titled>(
  pages: readonly Page[]
): (title: string) => Page | undefined {
  const byTitle = new Map<string, Page>()
  const add = (title: string, page: Page): void => {
    const key = nameKey(title)
    if (!byTitle.has(key)) byTitle.set(key, page)
  }
  for (const page of [...pages].sort((a, b) => Number(a.hidden) - Number(b.hidden)))
    add(page.title, page)
  for (const page of pages) for (const old of page.oldTitles) add(old, page)
  return title => byTitle.get(nameKey(title))
}

/** Which part of the wiki is open: what a site keeps in its page's address. */
export interface WikiView {
  /** One page, by its address in the wiki. */
  readonly page?: string
  /** That page's history, open over it. */
  readonly history?: true
  /** Of the list, one kind, only what is hidden from players, or what a search finds. */
  readonly kind?: string
  readonly hidden?: true
  readonly q?: string
  /** A page being started: its title so far. */
  readonly new?: string
}

const WORDS = ['page', 'kind', 'q', 'new'] as const
const FLAGS = ['history', 'hidden'] as const

/** The view an address's query names (a router's own reading of one, or `Object.fromEntries` of it). */
export function wikiViewOf(query: Readonly<Record<string, unknown>>): WikiView {
  const view: Record<string, string | true> = {}
  for (const key of WORDS) {
    const value = query[key]
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
      if (key === 'new' || value !== '') view[key] = String(value).slice(0, WIKI_LIMITS.title)
  }
  for (const key of FLAGS) if (['true', '1'].includes(String(query[key]))) view[key] = true
  return view
}

/** What the editor's buttons write, in the order they stand. */
export const WIKI_MARKS = [
  { id: 'bold', name: 'Bold' },
  { id: 'italic', name: 'Italic' },
  { id: 'heading', name: 'Heading' },
  { id: 'list', name: 'List' },
  { id: 'link', name: 'Link a page' }
] as const
export type WikiMark = (typeof WIKI_MARKS)[number]['id']

/** A text with something selected in it, or the keyboard at one place (`from` is `to`). */
export interface WikiSelection {
  readonly text: string
  readonly from: number
  readonly to: number
}

const STARS = { bold: '**', italic: '*' } as const
const LINE_STARTS = { heading: '# ', list: '- ' } as const

/**
 * The text once a button is pressed, and what is selected then. Pressed again it takes back what
 * it wrote. A link leaves the keyboard inside its brackets, where the editor offers the pages.
 */
export function wikiMark(mark: WikiMark, { text, ...chosen }: WikiSelection): WikiSelection {
  if (mark === 'heading' || mark === 'list')
    return startLines(LINE_STARTS[mark], text, chosen.from, chosen.to)
  const { from, to } = withoutEdges(text, chosen.from, chosen.to)
  if (mark === 'link') {
    const words = text.slice(from, to)
    const title = /[[\]|\n]/.test(words) ? '' : words
    const at = title ? from : to
    const inside = at + 2 + title.length
    return { text: `${text.slice(0, at)}[[${title}]]${text.slice(to)}`, from: inside, to: inside }
  }
  const stars = STARS[mark]
  const before = /\*{0,3}$/.exec(text.slice(0, from))![0].length
  const after = /^\*{0,3}/.exec(text.slice(to))![0].length
  const worn = Math.min(before, after)
  const n = stars.length
  // One star is italic, two are bold, three are both.
  if (mark === 'bold' ? worn >= 2 : worn % 2 === 1)
    return {
      text: text.slice(0, from - n) + text.slice(from, to) + text.slice(to + n),
      from: from - n,
      to: to - n
    }
  return {
    text: text.slice(0, from) + stars + text.slice(from, to) + stars + text.slice(to),
    from: from + n,
    to: to + n
  }
}

/** The selection without the spaces at its ends: a double click on a word can take the one after it. */
function withoutEdges(text: string, from: number, to: number): { from: number; to: number } {
  const chosen = text.slice(from, to)
  if (!chosen.trim()) return { from, to }
  return {
    from: from + chosen.length - chosen.trimStart().length,
    to: to - chosen.length + chosen.trimEnd().length
  }
}

/** Every line the selection touches begins with `start`, or none does when all of them did. */
function startLines(start: string, text: string, from: number, to: number): WikiSelection {
  const first = from === 0 ? 0 : text.lastIndexOf('\n', from - 1) + 1
  // A line picked whole takes its own break, not the line after it.
  const end = text.indexOf('\n', to > from && text[to - 1] === '\n' ? to - 1 : to)
  const last = end < 0 ? text.length : end
  const lines = text.slice(first, last).split('\n')
  const off = lines.every(line => line.startsWith(start))
  const now = lines
    .map(line => {
      if (off) return line.slice(start.length)
      return line.startsWith(start) ? line : start + line
    })
    .join('\n')
  const at = first + now.length
  return { text: text.slice(0, first) + now + text.slice(last), from: at, to: at }
}

/** A view as an address's query, with no `?`: empty for the whole list. */
export function wikiQuery(view: WikiView): string {
  const query = new URLSearchParams()
  for (const key of WORDS) if (view[key] !== undefined) query.set(key, view[key])
  for (const key of FLAGS) if (view[key]) query.set(key, 'true')
  return query.toString()
}

interface Named {
  readonly name: string
}

/** A page as a list has it. */
export interface WikiRow extends Titled {
  readonly slug: string
  readonly kind: string
  readonly summary: string
  /** Where its picture is, whole. */
  readonly pictureUrl: string | null
  /** On a character's page, who plays them. */
  readonly player: Named | null
  /** That player has no character yet, so the page has their own name. */
  readonly noCharacter?: boolean | undefined
  /** The game site that couldn't say whom that player plays just now, by its name. */
  readonly characterAway?: string | undefined
}

export interface WikiList {
  readonly pages: readonly WikiRow[]
  /** The reader runs the campaign: they may hide and delete. */
  readonly mayRun: boolean
  /** For its GM: hidden pages whose title a player has since used, by address. */
  readonly namesakes: readonly {
    readonly title: string
    readonly hidden: string
    readonly shown: string
  }[]
}

export type WikiMention =
  | {
      readonly in: 'page'
      readonly slug: string
      readonly title: string
      readonly kind: string
      readonly hidden: boolean
    }
  | {
      readonly in: 'recap'
      readonly sessionId: string
      readonly title: string
      readonly quote: string
      /** The recap, on Kith.town. */
      readonly url: string
    }

/** One page, as the reader may have it. */
export interface WikiPage extends WikiRow {
  /** What a change names: its address can go to another page, its id never does. */
  readonly id: string
  readonly body: string
  /** Null for anybody but the GM. */
  readonly gmNotes: string | null
  readonly version: string
  readonly notesVersion: string | null
  readonly changedBy: Named | null
  /** Unix seconds. */
  readonly changedAt: number | null
  readonly sheetUrl: string | null
  /** A player's in the party now, which says what it is called. */
  readonly played: boolean
  readonly mayWrite: boolean
  readonly mayRun: boolean
  readonly mentions: readonly WikiMention[]
}

/** One save of a page. */
export interface WikiEdit {
  readonly id: number
  readonly by: Named | null
  readonly at: number
  readonly gmOnly: boolean
  readonly current: boolean
}

/** What a page says, as it is written. `gmNotes` and `hidden` are the GM's alone to send. */
export interface WikiWriting {
  readonly title: string
  readonly kind: string
  readonly summary: string
  readonly body: string
  readonly pictureUrl: string | null
  readonly gmNotes?: string
  readonly hidden?: boolean
}

/** The save a change began from. */
export interface WikiFrom {
  readonly id: string
  readonly version: string
  readonly notesVersion?: string
}

/** Each thing a site's page asks of the wiki. */
export interface WikiAsks {
  readonly list: { readonly q?: string }
  readonly page: { readonly page: string }
  readonly history: { readonly page: string }
  /** The page as one save left it. */
  readonly edit: { readonly page: string; readonly edit: number }
  readonly add: { readonly words: WikiWriting }
  /** `given`: the body as the writer was given it, which says what links they were not told of. */
  readonly save: {
    readonly page: string
    readonly words: WikiWriting
    readonly from: WikiFrom
    readonly given: string
  }
  readonly hide: { readonly page: string; readonly hidden: boolean }
  readonly remove: { readonly page: string; readonly from: WikiFrom }
  /** Puts the page back as one save left it. */
  readonly back: { readonly page: string; readonly edit: number; readonly from: WikiFrom }
}

/** What each is answered. A write answers the address its page has now. */
export interface WikiAnswers {
  /** Null for a campaign that isn't on Kith.town. */
  readonly list: WikiList | null
  readonly page: WikiPage
  readonly history: { readonly edits: readonly WikiEdit[] }
  readonly edit: Pick<WikiPage, 'title' | 'kind' | 'summary' | 'body' | 'gmNotes' | 'pictureUrl'>
  readonly add: { readonly slug: string }
  readonly save: { readonly slug: string }
  readonly hide: { readonly slug: string }
  readonly remove: { readonly ok: true }
  readonly back: { readonly slug: string }
}

export type WikiAct = keyof WikiAsks
/** An ask as it is sent: `{ act: 'page', page: 'oda-marrow' }`. */
export type WikiAsk = { [Act in WikiAct]: { readonly act: Act } & WikiAsks[Act] }[WikiAct]
