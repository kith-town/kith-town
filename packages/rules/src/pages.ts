/** The marker the extractor writes before each page: `<!-- page 12 -->`. */
export const PAGE_MARKER: RegExp = /<!-- page (\d+) -->/

/** Options for `splitPages`. */
export interface PageOptions {
  /**
   * Lines to drop from every page, such as page numbers or a book's layout glyphs. Prose reads
   * better without them; a stat block needs its digits, so leave this out to read one.
   */
  readonly dropLines?: RegExp
}

/**
 * An extract split at its page markers: page number to text. A text with no marker (a
 * transcribed errata list) is one page, page 1. CRLF line ends are read as LF. Text before the first marker is page 0, and a
 * page number that repeats (two extracts joined) adds to that page rather than replacing it.
 */
export function splitPages(text: string, options: PageOptions = {}): Map<number, string> {
  const parts = text.replace(/\r\n?/g, '\n').split(new RegExp(PAGE_MARKER.source))
  if (parts.length === 1) parts.unshift('', '1')
  // A stateless copy: a global or sticky pattern would carry lastIndex from one line to the next.
  const drop = options.dropLines
    ? new RegExp(options.dropLines.source, options.dropLines.flags.replace(/[gy]/g, ''))
    : undefined
  const pages = new Map<number, string>()
  const add = (page: number, body: string): void => {
    const kept = drop
      ? body
          .split('\n')
          .filter(line => !drop.test(line))
          .join('\n')
      : body
    const before = pages.get(page)
    pages.set(page, before === undefined ? kept : `${before}\n${kept}`)
  }
  if ((parts[0] ?? '').trim() !== '') add(0, parts[0] ?? '')
  for (let i = 1; i < parts.length; i += 2) add(Number(parts[i]), parts[i + 1] ?? '')
  return pages
}

/**
 * `pdftotext` output with a page marker before each page. pdftotext ends every page with a form
 * feed, the last one too, so no page follows the final one.
 */
export function withPageMarkers(text: string): string {
  return text
    .replace(/\f$/, '')
    .split('\f')
    .map((page, i) => `<!-- page ${i + 1} -->\n${page.trimEnd()}`)
    .join('\n\n')
}
