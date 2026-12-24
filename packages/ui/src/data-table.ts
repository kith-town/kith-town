// <st-data-table>: a table of records: rows people scan, sort and act on. The
// site's own <table> goes inside; it stays in the page (no shadow root), so
// links, buttons and server rendering work on it as anywhere. The element
// adopts @kithtown/ui/data-table.css into its document once (link that file too
// for server-rendered pages), scrolls the table sideways when it is wider than
// its box, and makes a column sortable when its header has `data-sort`
// (`text`, `number` or `date`): the header's words become a button, and a
// press sorts the body's rows by that column, the other way on a second press.
// A cell's `data-value` sorts in place of its text ("2026-12-18" for "Thu 18 Dec").
// Sorting moves the rows themselves, so leave `data-sort` off a table whose rows
// a framework re-renders (a keyed React list): sort that data instead.
// `label` names the table for a screen reader; without one its <caption> does.
// `cards` draws each row as a card on a phone: the first cell is its name, and
// every other cell has its column's words before it (a cell's own `data-label`
// wins, an empty one says nothing; an empty cell is left out).
import sheetText from '../css/data-table.css' with { type: 'text' }
import { define } from './internal/element'

export type SortKind = 'text' | 'number' | 'date'

let shared: CSSStyleSheet | undefined
const adopted = new WeakSet<Document | ShadowRoot>()

function sheet(): CSSStyleSheet {
  shared ??= new CSSStyleSheet()
  if (shared.cssRules.length === 0) shared.replaceSync(sheetText)
  return shared
}

/** The data table stylesheet's text, for a site that inlines it in a page's head. */
export const DATA_TABLE_CSS: string = sheetText

/** The value a cell sorts by: its `data-value`, else its text. */
function cellValue(row: Element, column: number): string {
  const cell = row.children[column] as HTMLElement | undefined
  if (cell === undefined) return ''
  return cell.dataset.value ?? cell.textContent?.trim() ?? ''
}

/** The header row's cells, read by selector so any DOM (and React's) works. */
function headerCells(table: Element): HTMLElement[] {
  return [...(table.querySelector(':scope > thead > tr')?.children ?? [])] as HTMLElement[]
}

/** A cell's value as a number or a date, or NaN when it is neither (a dash, "n/a"). */
function measure(value: string, kind: 'number' | 'date'): number {
  return kind === 'number' ? Number.parseFloat(value) : Date.parse(value)
}

/** An empty cell, or in a number or date column one that is neither. */
function sortsLast(value: string, kind: SortKind): boolean {
  return value === '' || (kind !== 'text' && Number.isNaN(measure(value, kind)))
}

/**
 * Compares two cell values of one kind. An empty value, and in a number or
 * date column one that is no number or date, sorts last either way.
 */
export function compareValues(a: string, b: string, kind: SortKind): number {
  if (kind === 'text') {
    if (a === '' || b === '') return a === b ? 0 : a === '' ? 1 : -1
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  }
  const x = a === '' ? Number.NaN : measure(a, kind)
  const y = b === '' ? Number.NaN : measure(b, kind)
  if (Number.isNaN(x) || Number.isNaN(y))
    return Number.isNaN(x) === Number.isNaN(y) ? 0 : Number.isNaN(x) ? 1 : -1
  return x - y
}

const Base: typeof HTMLElement =
  typeof HTMLElement === 'undefined' ? (class {} as unknown as typeof HTMLElement) : HTMLElement

let captions = 0

/** The roles a table loses where its rows are drawn as cards, said again. */
const ROLES: readonly (readonly [string, string])[] = [
  ['table', 'table'],
  ['thead, tbody', 'rowgroup'],
  ['tr', 'row'],
  ['td', 'cell'],
  ['tbody th', 'rowheader'],
  ['thead th', 'columnheader']
]

export class StDataTable extends Base {
  static readonly observedAttributes: readonly string[] = ['label', 'cards']

  get label(): string | null {
    return this.getAttribute('label')
  }

  set label(label: string | null | undefined) {
    if (label === null || label === undefined) this.removeAttribute('label')
    else this.setAttribute('label', label)
  }

  get cards(): boolean {
    return this.hasAttribute('cards')
  }

  set cards(on: boolean | null | undefined) {
    this.toggleAttribute('cards', Boolean(on))
  }

  attributeChangedCallback(): void {
    if (this.isConnected) this.#arm()
  }

  connectedCallback(): void {
    const root = this.getRootNode() as Document | ShadowRoot
    if (
      'adoptedStyleSheets' in root &&
      typeof CSSStyleSheet !== 'undefined' &&
      !adopted.has(root)
    ) {
      adopted.add(root)
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet()]
    }
    if (!this.hasAttribute('tabindex') && !this.hasAttribute('role')) {
      // A table wider than its box scrolls; a keyboard reaches the scroller.
      this.setAttribute('role', 'region')
      this.setAttribute('tabindex', '0')
    }
    this.#arm()
    this.addEventListener('click', this.#onClick)
    // Headers that arrive later (a streamed page, a framework's render) get theirs too.
    if (typeof MutationObserver !== 'undefined') {
      this.#observer ??= new MutationObserver(() => this.#arm())
      this.#observer.observe(this, { childList: true, subtree: true })
    }
  }

  disconnectedCallback(): void {
    this.removeEventListener('click', this.#onClick)
    this.#observer?.disconnect()
  }

  #observer: MutationObserver | undefined

  /** Puts a button in every sortable header that has none yet. */
  #arm(): void {
    this.#name()
    if (this.hasAttribute('cards')) this.#label()
    for (const th of this.querySelectorAll<HTMLElement>('thead th[data-sort]')) {
      if (th.querySelector(':scope > button') !== null) continue
      const button = document.createElement('button')
      button.type = 'button'
      button.append(...th.childNodes)
      th.append(button)
      if (!th.hasAttribute('aria-sort')) th.setAttribute('aria-sort', 'none')
    }
  }

  /** `aria-label` is `label`'s, not the site's own. */
  #labelled = false

  /** The region that scrolls says which table it is. */
  #name(): void {
    if (this.getAttribute('role') !== 'region') return
    const label = this.getAttribute('label')
    if (label === null && this.#labelled) {
      this.#labelled = false
      this.removeAttribute('aria-label')
    }
    if (label !== null) {
      this.#labelled = true
      // A caption's name would win over it.
      this.removeAttribute('aria-labelledby')
      if (this.getAttribute('aria-label') !== label) this.setAttribute('aria-label', label)
      return
    }
    if (this.hasAttribute('aria-label') || this.hasAttribute('aria-labelledby')) return
    const caption = this.querySelector('table > caption')
    if (caption === null) return
    if (caption.id === '') {
      captions += 1
      caption.id = `st-data-table-caption-${captions}`
    }
    this.setAttribute('aria-labelledby', caption.id)
  }

  /** `cards`: each cell carries its column's words, for the stylesheet to draw. */
  #label(): void {
    const table = this.querySelector('table')
    if (table === null) return
    const words = headerCells(table).map(th => th.textContent?.trim() ?? '')
    for (const row of table.querySelectorAll(':scope > tbody > tr')) {
      ;[...row.children].forEach((cell, column) => {
        if (!cell.hasAttribute('data-label')) cell.setAttribute('data-label', words[column] ?? '')
      })
    }
    for (const [parts, role] of ROLES) {
      const all = parts === 'table' ? [table] : table.querySelectorAll(parts)
      for (const part of all) if (!part.hasAttribute('role')) part.setAttribute('role', role)
    }
  }

  readonly #onClick = (event: Event): void => {
    const button = (event.target as Element | null)?.closest('thead th[data-sort] > button')
    const th = button?.parentElement
    const row = th?.parentElement
    if (th === null || th === undefined || row === null || row === undefined || !this.contains(th))
      return
    const column = [...row.children].indexOf(th)
    this.sort(column, th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending')
  }

  /** Sorts the first body's rows by `column`, and marks that header. */
  sort(column: number, direction: 'ascending' | 'descending'): void {
    const table = this.querySelector('table')
    const body = table?.querySelector(':scope > tbody')
    if (table === null || body === null || body === undefined) return
    const headers = headerCells(table)
    const th = headers[column]
    if (th === undefined) return
    const kind = (th.dataset.sort ?? 'text') as SortKind
    const sign = direction === 'ascending' ? 1 : -1
    const rows = [...body.children].sort((a, b) => {
      const x = cellValue(a, column)
      const y = cellValue(b, column)
      // Empty cells, and in a number or date column unreadable ones, stay last
      // whichever way the column runs.
      if (sortsLast(x, kind) || sortsLast(y, kind)) return compareValues(x, y, kind)
      return sign * compareValues(x, y, kind)
    })
    body.append(...rows)
    for (const header of headers)
      if (header.hasAttribute('data-sort')) header.setAttribute('aria-sort', 'none')
    th.setAttribute('aria-sort', direction)
  }
}

define('st-data-table', StDataTable)
