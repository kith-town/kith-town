/**
 * A list's filter: what its address keeps and which rows it leaves. Free of
 * any game's data and of the page, so a list page ships only this.
 */

/** The chips pressed, by group: `tier` to `{'2', '3'}`. */
export type PickedChips = ReadonlyMap<string, ReadonlySet<string>>

/** A list's filter, as its address keeps it: `?q=bow&tier=2&tier=3`. */
export interface ListFilter {
  readonly q: string
  readonly picked: PickedChips
}

/** Reads a filter from an address's query. Only the page's own `chips` count: anything else is ignored. */
export function readListFilter(search: string, chips: PickedChips): ListFilter {
  const params = new URLSearchParams(search)
  const picked = new Map<string, ReadonlySet<string>>()
  for (const [group, values] of chips) {
    const on = params.getAll(group).filter(value => values.has(value))
    if (on.length > 0) picked.set(group, new Set(on))
  }
  return { q: params.get('q') ?? '', picked }
}

/** The address's query with this filter in it, whatever else it held (`view`) kept. `groups` are the page's own. */
export function writeListFilter(
  search: string,
  groups: Iterable<string>,
  filter: ListFilter
): string {
  const params = new URLSearchParams(search)
  params.delete('q')
  for (const group of groups) params.delete(group)
  if (filter.q.trim() !== '') params.set('q', filter.q.trim())
  for (const [group, values] of filter.picked)
    for (const value of values) params.append(group, value)
  const query = params.toString()
  return query === '' ? '' : `?${query}`
}

/** A row shows when, for every group with a chip pressed, it carries one of those values (`tier:2`). */
export function hasPicked(tokens: readonly string[], picked: PickedChips): boolean {
  return [...picked].every(
    ([group, values]) =>
      values.size === 0 || [...values].some(value => tokens.includes(`${group}:${value}`))
  )
}

/** Text as a filter compares it: one case, straight apostrophes, hyphens and dashes as spaces. */
function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\s\u2010-\u2015-]+/g, ' ')
    .trim()
}

/**
 * Whether a row's words hold what was typed, together: "two handed" finds
 * "Two-Handed", and "long bow" finds "Longbow" by its `name`.
 */
export function holdsWords(text: string, name: string, query: string): boolean {
  const typed = plain(query)
  if (typed === '') return true
  return (
    plain(text).includes(typed) ||
    plain(name).replaceAll(' ', '').includes(typed.replaceAll(' ', ''))
  )
}
