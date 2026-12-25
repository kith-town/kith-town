/** What each page reads from the address after its `?`. */

/** The lists on Campaigns. */
export type Show = 'yours' | 'run' | 'others' | 'concluded'
export const SHOWS: readonly unknown[] = ['yours', 'run', 'others', 'concluded'] satisfies Show[]

/**
 * Which campaigns, and what brought somebody there: `gone`, a page that isn't there for them. For
 * those you run, the circle a new one goes in; `new`, a new circle first; `connect`, a server link
 * that ran out.
 */
export interface GamesSearch {
  show?: Show
  gone?: true
  circle?: string
  new?: true
  connect?: 'expired'
}
export const runSearch = (search: Record<string, unknown>): Omit<GamesSearch, 'show' | 'gone'> => ({
  ...(typeof search.circle === 'string' || typeof search.circle === 'number'
    ? { circle: String(search.circle) }
    : {}),
  ...('new' in search ? { new: true as const } : {}),
  ...(search.connect === 'expired' ? { connect: 'expired' as const } : {})
})

/** The wiki: all of it, a kind, what is hidden or what a search finds; `new`, a page to write, by the title it starts with. */
export interface WikiSearch {
  kind?: string
  hidden?: true
  q?: string
  new?: string
}
const text = (value: unknown): value is string | number =>
  typeof value === 'string' || typeof value === 'number'
export const wikiSearch = (search: Record<string, unknown>): WikiSearch => ({
  ...(text(search.kind) ? { kind: String(search.kind) } : {}),
  ...(search.hidden === true ? { hidden: true as const } : {}),
  ...(text(search.q) && search.q !== '' ? { q: String(search.q) } : {}),
  ...(text(search.new) ? { new: String(search.new) } : {})
})

/** The agenda as a list or a month; `month` is YYYY-MM. Anything else reads as the list. */
export interface AgendaSearch {
  view?: 'list' | 'month'
  month?: string
  /** Everything you can see, not your campaigns alone. */
  all?: true
}
export const agendaSearch = (search: Record<string, unknown>): AgendaSearch => ({
  ...(search.view === 'month' ? { view: 'month' as const } : {}),
  ...(typeof search.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(search.month)
    ? { month: search.month }
    : {}),
  ...(search.all === true ? { all: true as const } : {})
})
