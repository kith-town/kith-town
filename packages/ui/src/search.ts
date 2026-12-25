// <st-search>: a search box that suggests as you type (the combobox
// pattern). Each keystroke fires `st-search` with `{ query }`, so the site can
// look up results (from its search index) and set `results`; with `filter`
// the element narrows the `results` it already has by itself. Arrow keys move
// through suggestions, Enter picks one: that fires `st-select` with
// `{ result }` and, unless a listener cancels it, goes to the result's `href`.
// `variant="hero"` is the big landing-page box. With `autoactive` the first
// suggestion is highlighted as soon as there is one, so Enter goes there (a
// command palette). Enter that picks nothing fires `st-submit` with
// `{ query }` (a page of every result); cancel it to keep the key.
//
// With `own`, the site draws the field and the list itself, in the light DOM
// (an `<input>` and a `role="listbox"` of `role="option"` rows, shown while
// the list is open), and the element drives them: the combobox's ARIA, the
// arrow keys over the options (`aria-selected`, scrolled into view), and
// Enter, which fires `st-option` with `{ option, index }` and, unless a
// listener cancels it, clicks the option. New options reset the highlight.
// Opening (the list, or a wrapper of it here, not `hidden`), closing, Escape
// and the field's value stay the site's: `query` only reports what is typed.
// The options are whatever the list shows, so a site whose answers arrive
// late hides or empties its list while it is out of date (rows are told
// apart by element, so one that keeps its element for a new answer keeps
// its highlight).
// Set `own` before the element first renders; it is not meant to change. Parts: input, results, result
// (the highlighted one is also `active`), kicker, description, starters, none.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, emit, nextId } from './internal/element'
import { type SearchResult, filterResults } from './internal/search-results'
import { ringInside, tokens } from './internal/styles'

export type { SearchResult } from './internal/search-results'
export { filterResults } from './internal/search-results'

export type StSearchEvent = CustomEvent<{ readonly query: string }>
export type StSelectEvent = CustomEvent<{ readonly result: SearchResult }>
export type StSubmitEvent = CustomEvent<{ readonly query: string }>
export type StOptionEvent = CustomEvent<{ readonly option: HTMLElement; readonly index: number }>

/** How long the list is still before its count is said, so typing is not talked over. */
const SETTLE_MS = 500

/** The input types a reader types a search into. */
const TEXT_TYPES: ReadonlySet<string> = new Set(['text', 'search'])

/**
 * The highlight one step on from `active` (-1: none, the field itself). Past
 * either end it goes back to the field, so what is typed can be sent again
 * (`st-submit`); from the field, down is the first and up the last.
 */
function nextActive(active: number, step: 1 | -1, count: number): number {
  if (active < 0) return step > 0 ? 0 : count - 1
  const next = active + step
  return next < 0 || next >= count ? -1 : next
}

/** Sets (or, with no value, removes) an attribute only when it changes. */
function set(element: Element, name: string, value: string | undefined): void {
  if (value === undefined) element.removeAttribute(name)
  else if (element.getAttribute(name) !== value) element.setAttribute(name, value)
}

export class StSearch extends StElement {
  static override shadowRootOptions: ShadowRootInit = { mode: 'open', delegatesFocus: true }

  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        position: relative;
        display: block;
      }
      input {
        inline-size: 100%;
        min-block-size: var(--_tap);
        padding: var(--_space-2) var(--_space-3);
        border: var(--_border) solid var(--_line-strong);
        border-radius: var(--_radius);
        background: var(--_raised);
        color: var(--_ink);
        font: var(--_text-input) / 1.3 var(--_font-body);
      }
      input:focus-visible {
        ${ringInside}
      }
      :host([variant='hero']) input {
        min-block-size: 3.5rem;
        padding-inline: var(--_space-4);
        border-width: 2px;
        border-radius: var(--_radius-lg);
        font-size: var(--_text-lg);
      }
      [role='listbox'],
      .none {
        position: absolute;
        inset-inline: 0;
        inset-block-start: calc(100% + var(--_space-1));
        z-index: 30;
        max-block-size: min(24rem, 60dvh);
        margin: 0;
        padding: var(--_space-1);
        overflow: auto;
        list-style: none;
        border: var(--_border) solid var(--_line);
        border-radius: var(--_radius-lg);
        background: var(--_raised);
        box-shadow: var(--_shadow);
      }
      [role='listbox'][hidden],
      .none[hidden] {
        display: none;
      }
      [role='option'] {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        justify-content: space-between;
        gap: 0 var(--_space-3);
        min-block-size: var(--_tap);
        padding: var(--_space-2) var(--_space-3);
        border-radius: var(--_radius);
        cursor: pointer;
      }
      [role='option'][aria-selected='true'] {
        background: var(--_sunken);
        ${ringInside}
      }
      /* The name keeps its words; what it is gives way, cut with an ellipsis. */
      .name {
        min-inline-size: 0;
      }
      .about {
        flex: 0 0 100%;
        color: var(--_ink-muted);
        font-size: var(--_text-sm);
      }
      .starters {
        padding: var(--_space-2) var(--_space-3) 0;
        color: var(--_ink-muted);
        font-size: var(--_text-sm);
      }
      .kicker {
        flex: 1 1 0;
        min-inline-size: 5rem;
        overflow: hidden;
        font-size: var(--_text-sm);
        color: var(--_ink-subtle);
        text-align: end;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .none {
        padding: var(--_space-3);
        color: var(--_ink-muted);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    label: { type: String },
    placeholder: { type: String },
    query: { type: String },
    // Every assignment counts, even of the same array: it answers the latest query.
    results: { type: Array, hasChanged: () => true },
    starters: { type: Array },
    startersLabel: { type: String, attribute: 'starters-label' },
    filter: { type: Boolean },
    autoactive: { type: Boolean },
    own: { type: Boolean, reflect: true },
    variant: { type: String, reflect: true },
    emptyLabel: { type: String, attribute: 'empty-label' },
    active: { state: true },
    expanded: { state: true },
    said: { state: true }
  }

  /** The box's accessible name. Defaults to "Search". */
  declare label: string
  declare placeholder: string | undefined
  /** What is typed. */
  declare query: string
  /** The suggestions; as an attribute, JSON. */
  declare results: readonly SearchResult[]
  /** Shown in the field before anything is typed: the lookups people make most. As an attribute, JSON. */
  declare starters: readonly SearchResult[] | undefined
  /** Over them: "Looked up often". */
  declare startersLabel: string | undefined
  /** Narrow `results` by the query here, instead of waiting for the site to. */
  declare filter: boolean
  /** `inline` (the default) or `hero`. */
  declare variant: 'inline' | 'hero'
  /** Said when a query has no results. Defaults to "No matches". */
  declare emptyLabel: string
  /** Highlight the first suggestion as soon as there is one, so Enter picks it. */
  declare autoactive: boolean
  /** The site draws the field and the list in the light DOM; the element drives them. */
  declare own: boolean
  declare active: number
  declare expanded: boolean
  /** What a screen reader is told of the list, once typing rests. */
  declare said: string

  constructor() {
    super()
    this.label = 'Search'
    this.query = ''
    this.results = []
    this.filter = false
    this.autoactive = false
    this.own = false
    this.variant = 'inline'
    this.emptyLabel = 'No matches'
    this.active = -1
    this.expanded = false
    this.said = ''
  }

  #saying: ReturnType<typeof setTimeout> | undefined

  /** Says how many there are, or that there are none, once the list has been still a moment. */
  #say(): void {
    clearTimeout(this.#saying)
    this.#saying = setTimeout(() => {
      const count = this.own
        ? this.#options.filter(option => option.getAttribute('aria-disabled') !== 'true').length
        : this.shown.length
      const showing = this.own ? this.#list !== null : this.#open && !this.#stale
      this.said =
        !showing || this.query.trim() === ''
          ? ''
          : count === 0
            ? this.emptyLabel
            : `${count} ${count === 1 ? 'result' : 'results'}`
    }, SETTLE_MS)
  }

  /** `own`: the options last seen, to tell a new list from the same one. */
  #options: readonly HTMLElement[] = []
  #stopWatching: (() => void) | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.addEventListener('input', this.#ownInput)
    this.addEventListener('keydown', this.#ownKey)
    this.#watch()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.removeEventListener('input', this.#ownInput)
    this.removeEventListener('keydown', this.#ownKey)
    this.#stopWatching?.()
    this.#stopWatching = undefined
    clearTimeout(this.#saying)
  }

  /** `own`: follows the site's field and list as they change; otherwise nothing. */
  #watch(): void {
    if (!this.own || !this.isConnected) {
      this.#stopWatching?.()
      this.#stopWatching = undefined
      return
    }
    if (this.#stopWatching === undefined && typeof MutationObserver !== 'undefined') {
      const observer = new MutationObserver(() => this.#sync())
      // Any `hidden` from the list up to here: a wrapper that hides the list closes it too.
      observer.observe(this, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden']
      })
      this.#stopWatching = () => observer.disconnect()
    }
    this.#sync()
  }

  /** `own` turned off: takes back what it wrote on the site's field and rows. */
  #unwire(): void {
    const field = this.#field
    for (const name of [
      'role',
      'aria-autocomplete',
      'aria-expanded',
      'aria-controls',
      'aria-activedescendant'
    ]) {
      field?.removeAttribute(name)
    }
    for (const option of this.#options) option.removeAttribute('aria-selected')
    this.#options = []
    this.active = -1
  }

  /** `own`: the site's field, the first text input outside its list. */
  get #field(): HTMLInputElement | null {
    for (const input of this.querySelectorAll('input')) {
      if (
        TEXT_TYPES.has(input.type) &&
        !input.disabled &&
        input.closest('[role="listbox"]') === null
      ) {
        return input
      }
    }
    return null
  }

  /** `own`: the site's list, while it is shown (neither it nor a wrapper inside here is `hidden`). */
  get #list(): HTMLElement | null {
    const list = this.querySelector<HTMLElement>('[role="listbox"]')
    const hidden = list?.closest('[hidden]')
    return list === null || (hidden != null && this.contains(hidden)) ? null : list
  }

  /** `own`: wires the field to the list as it now stands. */
  #sync(): void {
    if (!this.own) return
    const field = this.#field
    const list = this.#list
    // A row the site hid (it or a wrapper inside the list) is not an option.
    const options =
      list === null
        ? []
        : [...list.querySelectorAll<HTMLElement>('[role="option"]')].filter(option => {
            const hidden = option.closest('[hidden]')
            return hidden === null || !list.contains(hidden)
          })
    const same =
      options.length === this.#options.length &&
      options.every((option, index) => option === this.#options[index])
    // A row that left the list is no longer highlighted, should it come back as it was.
    for (const option of this.#options) {
      if (!options.includes(option)) option.removeAttribute('aria-selected')
    }
    this.#options = options
    if (!same) {
      this.active = -1
      this.#say()
    }
    // `autoactive`: the first option is highlighted whenever there is one and none is.
    if (this.autoactive && this.active < 0 && options.length > 0) this.active = 0
    if (field !== null) {
      set(field, 'role', 'combobox')
      set(field, 'aria-autocomplete', 'list')
      if (!field.hasAttribute('autocomplete')) field.setAttribute('autocomplete', 'off')
      set(field, 'aria-expanded', String(list !== null))
      if (list !== null && list.id === '') list.id = nextId('st-search-results')
      set(field, 'aria-controls', list?.id)
    }
    this.#mark()
  }

  /** `own`: shows the highlight on the options and the field. */
  #mark(scroll = false): void {
    const field = this.#field
    this.#options.forEach((option, index) => {
      set(option, 'aria-selected', String(index === this.active))
    })
    const option = this.#options[this.active]
    if (option !== undefined && option.id === '') option.id = nextId('st-search-option')
    if (field !== null) set(field, 'aria-activedescendant', option?.id)
    if (option === undefined || !scroll) return
    // Inside the list's scroller only: the page never moves under the reader's typing.
    const scroller = this.#scroller(option)
    if (scroller === null) return
    const box = scroller.getBoundingClientRect()
    const row = option.getBoundingClientRect()
    if (row.top < box.top) scroller.scrollTop -= box.top - row.top
    else if (row.bottom > box.bottom) scroller.scrollTop += row.bottom - box.bottom
  }

  /** The nearest element around `option`, inside here, that scrolls (the list or a wrapper of it). */
  #scroller(option: HTMLElement): HTMLElement | null {
    if (typeof getComputedStyle !== 'function') return null
    for (
      let node = option.parentElement;
      node !== null && node !== this;
      node = node.parentElement
    ) {
      const overflow = getComputedStyle(node).overflowY
      if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) {
        return node
      }
    }
    return null
  }

  readonly #ownInput = (event: Event): void => {
    if (!this.own || event.target !== this.#field) return
    this.query = (event.target as HTMLInputElement).value
    this.active = this.autoactive && this.#list !== null && this.#options.length > 0 ? 0 : -1
    this.#mark()
    emit(this, 'st-search', { query: this.query })
  }

  readonly #ownKey = (event: KeyboardEvent): void => {
    // A key the site's own field already handled is not the element's.
    if (!this.own || event.isComposing || event.defaultPrevented) return
    const field = this.#field
    if (field === null || event.target !== field) return
    const options = this.#options
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (this.#list === null || options.length === 0) return
      event.preventDefault()
      this.active = nextActive(this.active, event.key === 'ArrowDown' ? 1 : -1, options.length)
      this.#mark(true)
    } else if (event.key === 'Enter') {
      // A modified Enter is left alone: it is the site's to handle, if it wants one.
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      const index = this.active >= 0 ? this.active : options.length === 1 ? 0 : -1
      const option = this.#list === null ? undefined : options[index]
      if (option !== undefined) {
        event.preventDefault()
        if (emit(this, 'st-option', { option, index }, true)) option.click()
        return
      }
      if (field.value.trim() === '') return
      if (!emit(this, 'st-submit', { query: field.value }, true)) event.preventDefault()
    }
  }

  /** Nothing is typed, and the site has something to offer. */
  get #starting(): boolean {
    return this.query.trim() === '' && (this.starters?.length ?? 0) > 0
  }

  /** What the list shows now. */
  get shown(): readonly SearchResult[] {
    if (this.#starting) return this.starters ?? []
    const results = this.results ?? []
    return this.filter ? filterResults(results, this.query) : results
  }

  /**
   * True from a keystroke until the site sets `results` again: the list is
   * for an older query, so Enter must not pick from it. Never stale with
   * `filter`, which narrows the list on every keystroke itself.
   */
  #stale = false

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (this.own) return
    if (changed.has('results')) {
      // A new list: nothing in it is highlighted yet, or its first with `autoactive`.
      this.#stale = false
      this.active = -1
    }
    // A query set by the page, not typed, leaves the list for an older one.
    if (changed.has('query') && !changed.has('results') && !this.filter) this.#stale = true
    if (
      this.autoactive &&
      (changed.has('results') || changed.has('query') || changed.has('autoactive')) &&
      !this.#stale &&
      !this.#starting &&
      this.active < 0 &&
      this.shown.length > 0
    ) {
      this.active = 0
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('own')) {
      if (!this.own && changed.get('own') === true) this.#unwire()
      this.#watch()
    } else if (this.own && changed.has('autoactive')) this.#sync()
    if (changed.has('query') || changed.has('results') || changed.has('expanded')) this.#say()
    if (this.own) return
    // Arrowing past the fold brings the highlighted suggestion with it, inside
    // the list only: the page never moves under the reader's typing.
    if (changed.has('active') && this.active >= 0) {
      const list = this.renderRoot.querySelector<HTMLElement>('[role="listbox"]')
      const row = this.renderRoot.querySelector<HTMLElement>(`#result-${this.active}`)
      if (list !== null && row !== null) {
        const top = row.offsetTop
        const bottom = top + row.offsetHeight
        if (top < list.scrollTop) list.scrollTop = top
        else if (bottom > list.scrollTop + list.clientHeight) {
          list.scrollTop = bottom - list.clientHeight
        }
      }
    }
  }

  /** Whether the list is on screen, as `render` decides it. */
  get #open(): boolean {
    return this.expanded && (this.query.trim() !== '' || this.#starting)
  }

  #input(event: Event): void {
    this.query = (event.target as HTMLInputElement).value
    // The starters are never for an older query.
    this.#stale = !this.filter && !this.#starting
    this.active = -1
    this.expanded = this.query.trim() !== '' || this.#starting
    emit(this, 'st-search', { query: this.query })
  }

  /** Picks `result`: fires `st-select`, then follows its `href` unless a listener cancelled. */
  pick(result: SearchResult): void {
    this.expanded = false
    const go = emit(this, 'st-select', { result }, true)
    if (go && result.href !== undefined) location.assign(result.href)
  }

  #key(event: KeyboardEvent): void {
    if (event.isComposing) return
    const shown = this.shown
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (shown.length === 0 || (this.#stale && !this.#starting)) return
      if (this.query.trim() === '' && !this.#starting) return
      // Reopening a closed list shows the highlighted suggestion before moving on.
      if (!this.expanded && this.active >= 0) {
        this.expanded = true
        return
      }
      this.expanded = true
      this.active = nextActive(this.active, event.key === 'ArrowDown' ? 1 : -1, shown.length)
    } else if (event.key === 'Enter') {
      const chosen =
        !this.#open || (this.#stale && !this.#starting)
          ? undefined
          : (shown[this.active] ?? (shown.length === 1 && !this.#starting ? shown[0] : undefined))
      if (chosen !== undefined) {
        event.preventDefault()
        this.pick(chosen)
        return
      }
      if (this.query.trim() === '') return
      if (!emit(this, 'st-submit', { query: this.query }, true)) event.preventDefault()
    } else if (event.key === 'Escape') {
      if (this.expanded) {
        event.preventDefault()
        this.expanded = false
      }
    }
  }

  protected override render(): TemplateResult {
    const said = html`<span class="visually-hidden" role="status">${this.said}</span>`
    if (this.own) return html`<slot></slot>${said}`
    const shown = this.shown
    const open = this.#open && shown.length > 0
    return html`<input
        part="input"
        type="search"
        role="combobox"
        aria-label=${this.label}
        aria-expanded=${String(open)}
        aria-controls="results"
        aria-autocomplete="list"
        aria-activedescendant=${open && this.active >= 0 ? `result-${this.active}` : nothing}
        autocomplete="off"
        spellcheck="false"
        placeholder=${this.placeholder ?? nothing}
        .value=${this.query}
        @input=${this.#input}
        @keydown=${this.#key}
        @blur=${() => {
          this.expanded = false
        }}
        @focus=${() => {
          this.expanded = this.query.trim() !== '' || this.#starting
        }}
        @click=${() => {
          if (this.#starting) this.expanded = true
        }}
      />
      <ul id="results" role="listbox" part="results" aria-label=${this.label} ?hidden=${!open}>
        ${this.#starting && this.startersLabel ? html`<li class="starters" part="starters" role="presentation">${this.startersLabel}</li>` : nothing}
        ${shown.map(
          (result, index) =>
            html`<li
                  id=${`result-${index}`}
                  role="option"
                  part=${index === this.active ? 'result active' : 'result'}
                  aria-selected=${index === this.active ? 'true' : 'false'}
                  @mousedown=${(event: Event) => event.preventDefault()}
                  @click=${() => this.pick(result)}
                >
                  <span class="name">${result.label}</span>${
                    result.kicker
                      ? html`<span class="kicker" part="kicker">${result.kicker}</span>`
                      : nothing
                  }${
                    result.description
                      ? html`<span class="about" part="description">${result.description}</span>`
                      : nothing
                  }
                </li>`
        )}
      </ul>
      <div class="none" part="none" aria-hidden="true" ?hidden=${!this.#open || shown.length > 0}>${this.emptyLabel}</div>
      ${said}`
  }
}

define('st-search', StSearch)
