import { joinWraps } from './fold'
import { splitPages } from './pages'

/** Characters of context either side of a hit. */
export const DEFAULT_CONTEXT = 110

/**
 * A search term as a pattern: case-insensitive, anchored at a word start (so "eat" misses
 * "Wheat"), any run of space in it matching any run of space, and a prefix match ("Ember Di"
 * finds "Ember Dice"). Throws on a term with nothing left once folded.
 */
export function termPattern(term: string): RegExp {
  const words = joinWraps(term)
    .split(' ')
    .filter(Boolean)
    .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (words.length === 0) throw new RangeError('A search term needs at least one character')
  // A word start in any script: no letter, digit or underscore just before the term.
  const start = /^[\p{L}\p{N}_]/u.test(words[0] ?? '') ? '(?<![\\p{L}\\p{N}_])' : ''
  return new RegExp(start + words.join('\\s+'), 'giu')
}

/**
 * One snippet per cluster of hits in `text` (hits whose context overlaps share one), widened to
 * whole words, with `…` where it was cut.
 */
export function snippets(
  text: string,
  pattern: RegExp,
  context: number = DEFAULT_CONTEXT
): string[] {
  const spans: [number, number][] = []
  const global = pattern.global ? pattern : new RegExp(pattern.source, `${pattern.flags}g`)
  for (const match of text.matchAll(global)) {
    const lo = Math.max(0, match.index - context)
    const hi = Math.min(text.length, match.index + match[0].length + context)
    const last = spans.at(-1)
    if (last && lo <= last[1]) last[1] = hi
    else spans.push([lo, hi])
  }
  return spans.map(([lo, hi]) => {
    const a = lo > 0 ? text.lastIndexOf(' ', lo - 1) + 1 : 0
    const end = text.indexOf(' ', hi)
    const b = end < 0 ? text.length : end
    return `${a > 0 ? '…' : ''}${text.slice(a, b).trim()}${b < text.length ? '…' : ''}`
  })
}

/** One extract to search, and the label its hits cite: "Core Book", "Errata". */
export interface SearchText {
  readonly label: string
  /** The extract's whole text, page markers included. */
  readonly text: string
}

/** One hit: the book, the page, and the words around it. */
export interface Hit {
  readonly label: string
  readonly page: number
  readonly snippet: string
}

/**
 * A word split by a hyphen across a blank line (a column or frame break), rejoined, since
 * `joinWraps` joins a wrap across one line end only: "compen-\n\nsates" is "compensates",
 * "Wick-\n\nKeeper" is "Wick-Keeper". A page marker is never pulled in.
 */
export function joinBrokenHyphens(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/(\p{Ll})-[ \t]*\n\s*\n\s*(\p{Ll})/gu, '$1$2')
    .replace(/([\p{L}\p{N}])-[ \t]*\n\s*\n\s*(?!<!-- page)(?=\S)/gu, '$1-')
}

/**
 * Every hit for `term`, in text order then page order. Text before a text's first page marker
 * is no page a reader can cite, so it is not searched.
 */
export function findHits(texts: readonly SearchText[], term: string): Hit[] {
  const pattern = termPattern(term)
  const hits: Hit[] = []
  for (const { label, text } of texts) {
    for (const [page, body] of splitPages(joinBrokenHyphens(text))) {
      if (page === 0) continue
      for (const snippet of snippets(joinWraps(body), pattern)) hits.push({ label, page, snippet })
    }
  }
  return hits
}

/** A hit as `Book p.N: …snippet…`, the line a reader cites. */
export function formatHit(hit: Hit): string {
  return `${hit.label} p.${hit.page}: ${hit.snippet}`
}
