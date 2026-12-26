/**
 * The wiki's own small language, for the site and the server alike. What a game site needs of it
 * too is the kit's (`@kithtown/core/kith`); here is what only the server does with a text's links.
 */
import { wikiLinks, withoutLinks } from '@kithtown/core/kith'

export {
  WIKI_KINDS as KINDS,
  WIKI_LIMITS,
  WIKI_MARKS,
  WIKI_PICTURE_BYTES,
  WIKI_PICTURE_TYPES,
  kindNamed,
  linksIn,
  nameKey,
  sameName,
  wikiLinks,
  wikiMark,
  withoutLinks
} from '@kithtown/core/kith'

/**
 * A text as somebody may have it who can open only the pages `known` says. A link anywhere else
 * keeps its words and loses the title behind them, whether that page is hidden from them or was
 * never written: they can't tell which. `[[Title]]` has no other words to lose, so it stays.
 */
export function forReader(text: string, known: (title: string) => boolean): string {
  return cut(text, known).text
}

interface Cut {
  /** Where the link's words are in the text without it. */
  at: number
  end: number
  link: string
}

function cut(
  text: string,
  known: (title: string, link: string) => boolean
): { text: string; cuts: Cut[] } {
  const cuts: Cut[] = []
  let out = ''
  let last = 0
  for (const match of text.matchAll(wikiLinks())) {
    const [link, title = '', words] = match
    if (words === undefined || known(title, link)) continue
    out += text.slice(last, match.index)
    cuts.push({ at: out.length, end: out.length + words.length, link })
    out += words
    last = match.index + link.length
  }
  return { text: out + text.slice(last), cuts }
}

/**
 * What somebody saves who was given `forReader(before)`, with the links they were not told of put
 * back: on every line they left alone, and on one they changed wherever the words were not. `known`
 * is as it was when they were given it.
 */
export function withLinksBack(
  before: string,
  known: (title: string, link: string) => boolean,
  next: string
): string {
  const lines = before.split('\n').flatMap(line => {
    const { text, cuts } = cut(line, known)
    return cuts.length ? [{ line, text, cuts }] : []
  })
  if (lines.length === 0) return next
  const out = next.split('\n')
  // A line left alone first, so a changed one is never taken for it.
  const changed = lines.filter(({ line, text }) => {
    const at = out.indexOf(text)
    if (at >= 0) out[at] = line
    return at < 0
  })
  const kept = new Set(before.split('\n'))
  let from = 0
  for (const { text, cuts } of changed) {
    // The line it became: the next one that is new and still has some of the words.
    const at = out.findIndex(
      (line, i) =>
        i >= from && !kept.has(line) && cuts.some(one => line.includes(wordsOf(text, one)))
    )
    if (at < 0) continue
    out[at] = putBack(text, cuts, out[at]!)
    from = at + 1
  }
  return out.join('\n')
}

const wordsOf = (text: string, { at, end }: Cut): string => text.slice(at, end)

function putBack(given: string, cuts: Cut[], next: string): string {
  const moved = keptWords(given, next)
  let out = next
  // Last first, so what is put back moves nothing still to come.
  for (const { at, end, link } of [...cuts].reverse()) {
    const to = moved(at, end)
    if (to !== null) out = out.slice(0, to) + link + out.slice(to + end - at)
  }
  return out
}

/** Past this many pairs of words to compare, only a line's unchanged start and end are found. */
const MOST_PAIRS = 1_000_000

/** Where a stretch of `given` is in `next`, or null when any word of it was changed. */
function keptWords(given: string, next: string): (at: number, end: number) => number | null {
  const words = (text: string) =>
    [...text.matchAll(/[\p{L}\p{N}]+|\s+|./gsu)].map(({ 0: word, index }) => ({ word, index }))
  const a = words(given)
  const b = words(next)
  // By the place of each word in `a`, its place in `b`.
  const kept = new Map<number, number>()
  let head = 0
  while (head < a.length && head < b.length && a[head]!.word === b[head]!.word)
    kept.set(head, head++)
  let [aEnd, bEnd] = [a.length, b.length]
  while (aEnd > head && bEnd > head && a[aEnd - 1]!.word === b[bEnd - 1]!.word)
    kept.set(--aEnd, --bEnd)
  const [n, m] = [aEnd - head, bEnd - head]
  if (n * m <= MOST_PAIRS) {
    // The longest run of words both have in the same order, from each place on.
    const longest = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
    const isSame = (i: number, j: number) => a[head + i]!.word === b[head + j]!.word
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        longest[i]![j] = isSame(i, j)
          ? longest[i + 1]![j + 1]! + 1
          : Math.max(longest[i + 1]![j]!, longest[i]![j + 1]!)
    for (let i = 0, j = 0; i < n && j < m; )
      if (isSame(i, j)) kept.set(head + i++, head + j++)
      else if (longest[i + 1]![j]! >= longest[i]![j + 1]!) i++
      else j++
  }
  return (at, end) => {
    const after = a.findIndex(({ index }) => index > at)
    const first = (after < 0 ? a.length : after) - 1
    const to = kept.get(first)
    if (to === undefined) return null
    for (let i = first + 1; i < a.length && a[i]!.index < end; i++)
      if (kept.get(i) !== to + i - first) return null
    return b[to]!.index + at - a[first]!.index
  }
}

/** The sentence a link to one page is in, as plain words, to say what was said there. */
export function quoteOf(text: string, isIt: (title: string) => boolean): string | null {
  for (const line of text.split('\n')) {
    const links = [...line.matchAll(wikiLinks())]
    const link = links.find(([, title = '']) => isIt(title))
    if (!link) continue
    const end = link.index + link[0].length
    // A stop inside a link's own title ends no sentence.
    const masked = links.reduce(
      (all, one) =>
        all.slice(0, one.index) + 'x'.repeat(one[0].length) + all.slice(one.index + one[0].length),
      line
    )
    const stops = [...masked.matchAll(/[.!?]+["”’)]*(?=\s|$)/g)].map(m => m.index + m[0].length)
    const said = withoutLinks(
      line.slice(
        stops.filter(stop => stop <= link.index).at(-1) ?? 0,
        stops.find(stop => stop >= end) ?? line.length
      )
    )
      .replace(/^\s*(?:#{1,3}|>|[-*]|\d+[.)])\s+/, '')
      .replace(/[*`]/g, '')
      .trim()
    return said.length > 160 ? `${said.slice(0, 159).replace(/\s+\S*$/, '')}…` : said
  }
  return null
}
