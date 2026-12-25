// The little Markdown people write a code of conduct in, drawn as templates:
// headings, paragraphs, lists, quotes, rules, **bold**, *italic*, `code` and
// links. Kith.town's own pages read the same (`apps/kith/web/src/markdown.tsx`).
// It never sets HTML, so whatever somebody typed is text, and a link is kept
// only when it is http(s) or mailto. A wiki's `[[links]]` are drawn by whoever
// knows where they lead. Not a public entry.
import { linksIn } from '@kithtown/core/kith'
import { html } from 'lit'
import type { TemplateResult } from 'lit'

const BULLET = /^\s*[-*]\s+/
const NUMBER = /^\s*\d+[.)]\s+/
const HEADING = /^(#{1,3})\s+(.*)$/
const RULE = /^(-{3,}|\*{3,})$/

// `_emphasis_` only counts at a word boundary, so snake_case stays snake_case.
const TOKEN =
  /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*|(?<![\w])_[^_\s][^_]*_(?![\w]))|(\[\[[^[\]\n]+\]\])|(\[[^\]]+\]\([^)\s]+\))/g

export type Piece = string | TemplateResult
/** Draws a `[[Title|words]]`. */
export type WikiLinker = (title: string, words: string) => Piece

function inline(text: string, linker?: WikiLinker): Piece[] {
  const out: Piece[] = []
  let last = 0
  for (const match of text.matchAll(TOKEN)) {
    const [token, code, bold, italic, wiki] = match
    if (match.index > last) out.push(text.slice(last, match.index))
    if (code) out.push(html`<code>${token.slice(1, -1)}</code>`)
    else if (bold) out.push(html`<strong>${inline(token.slice(2, -2), linker)}</strong>`)
    else if (italic) out.push(html`<em>${inline(token.slice(1, -1), linker)}</em>`)
    else if (wiki) {
      const [link] = linksIn(token)
      out.push(link && linker ? linker(link.title, link.words) : token)
    } else {
      const cut = token.indexOf('](')
      const label = token.slice(1, cut)
      const href = token.slice(cut + 2, -1)
      out.push(
        /^(https?:|mailto:)/i.test(href)
          ? html`<a href=${href} target="_blank" rel="noopener noreferrer">${label}</a>`
          : label
      )
    }
    last = match.index + token.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** `source` drawn, its headings starting at h3, under a box's own. `linker` draws its `[[links]]`. */
export function markdown(source: string, linker?: WikiLinker): TemplateResult[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const blocks: TemplateResult[] = []
  let at = 0
  /** The lines from here on that `fits`, less what `mark` takes off each. */
  const take = (fits: (line: string) => boolean, mark?: RegExp): string[] => {
    const from = at
    while (at < lines.length && fits(lines[at] ?? '')) at += 1
    return lines.slice(from, at).map(line => (mark ? line.replace(mark, '') : line))
  }
  const isRule = (line: string): boolean => RULE.test(line.trim())
  const isText = (line: string): boolean =>
    line.trim() !== '' &&
    !HEADING.test(line) &&
    !isRule(line) &&
    !line.startsWith('>') &&
    !BULLET.test(line) &&
    !NUMBER.test(line)

  while (at < lines.length) {
    const line = lines[at] ?? ''
    const heading = line.match(HEADING)
    if (line.trim() === '') at += 1
    else if (heading) {
      const words = inline(heading[2] ?? '', linker)
      blocks.push(heading[1] === '###' ? html`<h4>${words}</h4>` : html`<h3>${words}</h3>`)
      at += 1
    } else if (isRule(line)) {
      blocks.push(html`<hr />`)
      at += 1
    } else if (BULLET.test(line)) {
      const items = take(one => BULLET.test(one) && !isRule(one), BULLET)
      blocks.push(html`<ul>${items.map(item => html`<li>${inline(item, linker)}</li>`)}</ul>`)
    } else if (NUMBER.test(line)) {
      const items = take(one => NUMBER.test(one), NUMBER)
      blocks.push(html`<ol>${items.map(item => html`<li>${inline(item, linker)}</li>`)}</ol>`)
    } else if (line.startsWith('>')) {
      const quoted = take(one => one.startsWith('>'), /^>\s?/)
      blocks.push(html`<blockquote>${inline(quoted.join(' '), linker)}</blockquote>`)
    } else blocks.push(html`<p>${inline(take(isText).join(' '), linker)}</p>`)
  }
  return blocks
}
