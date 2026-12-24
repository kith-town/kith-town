/**
 * A PDF SRD read as styled lines: each line with its box and its runs of one font, size,
 * weight and slant. A site's importer groups the lines into its own entities; the kit gives
 * it the reading and the Markdown.
 *
 * Needs the optional peer `mupdf` (AGPL-3.0, the engine PyMuPDF wraps): only this subpath
 * imports it, and a site that installs it takes on its licence for its build tools.
 */
import * as mupdf from 'mupdf'

// Whitespace as text tools mean it: JavaScript's `\s` counts U+FEFF and misses the
// information separators U+001C-U+001F and U+0085.
const WS =
  '\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'
const LEAD = new RegExp(`^[${WS}]+`)
const TRAIL = new RegExp(`[${WS}]+$`)
const trim = (s: string): string => s.replace(LEAD, '').replace(TRAIL, '')

/** A stretch of one line in one font, size, weight and slant. */
export interface PdfRun {
  text: string
  readonly font: string
  readonly size: number
  readonly bold: boolean
  readonly italic: boolean
}

/** One line of a page, top-left origin, in PDF points. */
export interface PdfLine {
  /** The page, counted from 1. */
  readonly page: number
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
  readonly runs: readonly PdfRun[]
}

export interface PdfOptions {
  /** Glyphs to read as other text, by code point: a font's private-use digits, say. */
  readonly chars?: Readonly<Record<number, string>>
  /** Leave out a line, such as a running footer. */
  readonly skip?: (line: PdfLine) => boolean
  /**
   * Whether a font is bold. Default: the font says so, or its name has Bold, Semibold, Demi,
   * Heavy or Black (any case) or ends in Bd.
   */
  readonly bold?: (font: string) => boolean
  /**
   * Whether a font is italic. Default: the font says so, or its name has Italic or Oblique
   * (any case) or ends in It or BoldIt.
   */
  readonly italic?: (font: string) => boolean
}

const LIGATURES: Readonly<Record<string, string>> = {
  ﬀ: 'ff',
  ﬁ: 'fi',
  ﬂ: 'fl',
  ﬃ: 'ffi',
  ﬄ: 'ffl'
}
const unligature = (t: string): string =>
  Object.entries(LIGATURES).reduce((text, [k, v]) => text.replaceAll(k, v), t)

/**
 * A ligature's letters, a gap and a lower-case word: a word the ligature may have broken.
 * PDFs give the ligature as its glyph or as plain letters, so both are spelled out first.
 */
const GAP = /([A-Za-z]*?)(ffi|ffl|ff|fi|fl)( +)([a-z]+)/g
/** The same across a line break, for counting words in the page's text. */
const PAGE_GAP = /[A-Za-z]*?(?:ffi|ffl|ff|fi|fl)\s+[a-z]+/g

/** How often each word of the document appears, words beside a gap after a ligature left out. */
function vocabulary(doc: mupdf.Document): Map<string, number> {
  const words = new Map<string, number>()
  for (let p = 0; p < doc.countPages(); p++) {
    const text = doc
      .loadPage(p)
      .toStructuredText('preserve-ligatures,preserve-whitespace,clip,use-cid-for-unknown-unicode')
      .asText()
    for (const w of unligature(text)
      .replace(PAGE_GAP, ' ')
      .match(/[A-Za-z]+/g) ?? []) {
      const k = w.toLowerCase()
      words.set(k, (words.get(k) ?? 0) + 1)
    }
  }
  return words
}

/**
 * Whether a gap after a ligature splits one word ("Diffi culty") or stands between two
 * ("off the"): the joined word wins when the document uses it elsewhere, the gap stays when
 * the document uses the part before it as a word of its own, and otherwise the gap is taken
 * for a break. So a document whose every "off" stands before a lower-case word reads
 * "offthe": PDFs set many more broken words than such phrases, which their own text rarely
 * leaves without a lone use of the word.
 */
function broken(words: ReadonlyMap<string, number>, before: string, whole: string): boolean {
  if ((words.get(whole.toLowerCase()) ?? 0) > 0) return true
  return (words.get(before.toLowerCase()) ?? 0) === 0
}

/**
 * A run's text made plain: tabs and line breaks to spaces, soft hyphens gone, `chars`
 * swapped in, ligatures spelled out, and a word a ligature broke ("Diffi  culty") joined
 * again (see `broken`).
 */
function plain(
  text: string,
  chars: Readonly<Record<number, string>>,
  words: ReadonlyMap<string, number>
): string {
  const swapped = [...text.replaceAll('\t', ' ').replaceAll('\n', ' ').replaceAll('­', '')]
    .map(c => chars[c.codePointAt(0) as number] ?? c)
    .join('')
  return unligature(swapped).replace(
    GAP,
    (_m, left: string, lig: string, _gap: string, right: string) =>
      broken(words, left + lig, left + lig + right) ? left + lig + right : `${left + lig} ${right}`
  )
}

/**
 * Python's `round(x, 1)`, so sizes match tools built on PyMuPDF: the nearest tenth to the
 * number as stored, and a true tie (only a number of quarters, such as 10.25) to even.
 */
function tenth(x: number): number {
  if (Number.isInteger(x * 4) && !Number.isInteger(x * 2)) {
    const scaled = x * 10 // exact: n.25 and n.75 times 10 end in .5
    const floor = Math.floor(scaled)
    return (floor % 2 === 0 ? floor : floor + 1) / 10
  }
  return Number(x.toFixed(1))
}

interface Span {
  text: string
  font: string
  size: number
  /** What the font itself says of its weight and slant. */
  bold: boolean
  italic: boolean
  /** Colour, bidi level and whether raised above the line: a new span starts when one changes. */
  style: string
}

interface Char {
  readonly c: string
  readonly font: string
  readonly bold: boolean
  readonly italic: boolean
  readonly size: number
  readonly y: number
  /** Colour and bidi level. */
  readonly look: string
}

/** A line's characters in runs of one font, size, colour, bidi level and height. */
function spansOf(chars: readonly Char[]): Span[] {
  // the baseline is where most of the line's characters sit, so a leading superscript
  // is still raised
  const seen = new Map<number, number>()
  for (const ch of chars) seen.set(ch.y, (seen.get(ch.y) ?? 0) + 1)
  let baseline = chars[0]?.y ?? 0
  for (const [y, count] of seen) if (count > (seen.get(baseline) ?? 0)) baseline = y
  const spans: Span[] = []
  for (const ch of chars) {
    const style = `${ch.look} ${ch.y < baseline - ch.size * 0.1}`
    const last = spans.at(-1)
    if (last && last.font === ch.font && last.size === ch.size && last.style === style)
      last.text += ch.c
    else
      spans.push({
        text: ch.c,
        font: ch.font,
        size: ch.size,
        bold: ch.bold,
        italic: ch.italic,
        style
      })
  }
  return spans
}

/**
 * Read a PDF into its pages of styled lines, blank lines left out. Lines and boxes are
 * MuPDF's, the same PyMuPDF gives, so layout rules written against either hold.
 */
export function readPdf(bytes: Uint8Array, options: PdfOptions = {}): PdfLine[][] {
  const swaps = options.chars ?? {}
  const isBold = (s: Span): boolean =>
    options.bold
      ? options.bold(s.font)
      : s.bold || /bold|demi|heavy|black/i.test(s.font) || /Bd$/.test(s.font)
  const isItalic = (s: Span): boolean =>
    options.italic
      ? options.italic(s.font)
      : s.italic || /italic|oblique/i.test(s.font) || /It$/.test(s.font)
  const doc = mupdf.Document.openDocument(bytes, 'application/pdf')
  const words = vocabulary(doc)
  const pages: PdfLine[][] = []
  for (let n = 0; n < doc.countPages(); n++) {
    const lines: PdfLine[] = []
    let chars: Char[] = []
    let box: number[] = []
    doc
      .loadPage(n)
      .toStructuredText(
        'preserve-ligatures,preserve-whitespace,preserve-images,clip,use-cid-for-unknown-unicode'
      )
      .walk({
        beginLine(bbox) {
          chars = []
          box = [...bbox]
        },
        onChar(c, origin, font, size, _quad, color, bidi) {
          // a subset font's name carries a tag ("ABCDEF+Name"): drop it
          const name = font.getName().replace(/^[A-Z]{6}\+/, '')
          chars.push({
            c,
            font: name,
            bold: font.isBold(),
            italic: font.isItalic(),
            size,
            y: origin[1],
            look: `${color.join(',')} ${bidi}`
          })
        },
        endLine() {
          const runs: PdfRun[] = []
          for (const s of spansOf(chars)) {
            const text = plain(s.text, swaps, words)
            if (!text) continue
            runs.push({
              text,
              font: s.font,
              size: tenth(s.size),
              bold: isBold(s),
              italic: isItalic(s)
            })
          }
          if (!trim(runs.map(r => r.text).join(''))) return
          const [x0, y0, x1, y1] = box as [number, number, number, number]
          const line: PdfLine = { page: n + 1, x0, y0, x1, y1, runs }
          if (!options.skip?.(line)) lines.push(line)
        }
      })
    pages.push(lines)
  }
  return pages
}

/** Lines of one paragraph to one run list: a hyphen or dash at a line end joins without a space. */
export function joinLines(lines: readonly PdfLine[]): PdfRun[] {
  const runs: PdfRun[] = []
  for (const [k, l] of lines.entries()) {
    const prev = runs.at(-1)
    if (k && prev) {
      const end = prev.text.replace(TRAIL, '')
      // "half-" + "way" joins; a dash set with spaces ("burns – " + "then") keeps one
      if (end === prev.text && /[^\s][-—–/]$/u.test(end)) prev.text = end
      else if (!prev.text.endsWith(' ')) prev.text += ' '
    }
    runs.push(...l.runs.map(r => ({ ...r })))
  }
  return runs
}

const WORD = /^[\p{L}\p{N}]$/u

/** Mark the core of text, keeping its outer whitespace outside the marks. */
function mark(text: string, marker: string, before = '', after = ''): string {
  let core = trim(text)
  if (!core || !marker) return text
  let lead = text.slice(0, text.length - text.replace(LEAD, '').length)
  let tail = text.slice(text.replace(TRAIL, '').length)
  // a mark between a word and punctuation ("see**(Fire)**now") neither opens nor closes:
  // leave the punctuation outside it when a word stands right beyond
  if (!lead && WORD.test(before)) {
    const [edge = ''] = /^[\p{P}\p{S}]+/u.exec(core) ?? []
    if (edge.length < core.length && !/[*\\]/.test(edge)) {
      lead = edge
      core = core.slice(edge.length)
    }
  }
  if (!tail && WORD.test(after)) {
    const [edge = ''] = /[\p{P}\p{S}]+$/u.exec(core) ?? []
    if (edge.length < core.length && !/[*\\]/.test(edge)) {
      tail = edge
      core = core.slice(0, core.length - edge.length)
    }
  }
  return lead + marker + core + marker + tail
}

/** Text that reads as itself in Markdown: its own `*`, `_` and backslash escaped. */
const literal = (text: string): string => text.replace(/[\\*_]/g, c => `\\${c}`)

type Styled = [text: string, bold: boolean, italic: boolean]

/**
 * Runs to Markdown with **bold** and *italic*, merging neighbours of one style.
 * Neighbours that share italic (or bold) nest inside one outer mark, so an italic run beside
 * a bold-italic one gives "*a **b** c*" rather than closing and opening marks.
 */
export function runsMarkdown(runs: readonly PdfRun[]): string {
  const merged: Styled[] = []
  for (const r of runs) {
    const last = merged.at(-1)
    const text = literal(r.text)
    if (last && last[1] === r.bold && last[2] === r.italic) last[0] += text
    else if (last && !trim(text)) last[0] += text
    else merged.push([text, r.bold, r.italic])
  }
  for (const [k, m] of merged.entries()) {
    // a mark around punctuation alone ("Fear*.*") cannot open: leave the punctuation plain
    if (trim(m[0]) && !/[\p{L}\p{N}_]/u.test(m[0])) {
      m[1] = false
      m[2] = false
    }
    // "**weapon.**Then": a PDF drops the space after a styled sentence end, and a mark
    // closing after punctuation must be followed by a space or punctuation to close
    const next = merged[k + 1]
    if ((m[1] || m[2]) && next && /[.,;:!?]$/.test(m[0]) && /^[\p{L}\p{N}_]/u.test(next[0]))
      m[0] += ' '
  }
  // merge again the neighbours the punctuation rule made one style
  const flat: Styled[] = []
  for (const m of merged) {
    const last = flat.at(-1)
    if (last && last[1] === m[1] && last[2] === m[2]) last[0] += m[0]
    else flat.push(m)
  }
  let out = ''
  let k = 0
  while (k < flat.length) {
    const [text, b, i] = flat[k] as Styled
    if (!trim(text)) {
      out += text
      k++
      continue
    }
    // the outer style: italic if this run is italic, else bold; a bold-italic run right
    // against a bold one shares bold with it, so their marks nest instead of touching
    const next = flat[k + 1]
    const boldNext =
      b && i && next?.[1] === true && !next[2] && !/\s$/u.test(text) && !/^\s/u.test(next[0])
    const [attr, outer, inner] = i && !boldNext ? [2, '*', '**'] : b ? [1, '**', '*'] : [0, '', '']
    let j = k + 1
    if (attr) while (j < flat.length && (flat[j] as Styled)[attr]) j++
    const span = flat.slice(k, j)
    const before = out.at(-1) ?? ''
    const after = flat[j]?.[0][0] ?? ''
    if (span.length === 1) out += mark(text, b && i ? '***' : outer, before, after)
    else {
      const other = 3 - attr // the style the span does not share
      const body = span.map(m => mark(m[0], m[other] ? inner : '')).join('')
      out += mark(body, outer, before, after)
    }
    k = j
  }
  return trim(out.replace(/[  ]+/g, ' '))
}
