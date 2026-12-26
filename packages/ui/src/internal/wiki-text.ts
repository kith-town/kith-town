// <st-wiki-text>: a text area of <st-wiki>'s editor, where `[[` offers the wiki's pages, and to
// add one that isn't there yet. The words keep the keyboard throughout: arrows choose, Enter or
// Tab takes, Escape puts the list away. With `marks`, buttons over it write the wiki's symbols.
// Not a public entry.
import { WIKI_KINDS, WIKI_MARKS, kindOne, nameKey, sameName, wikiMark } from '@kithtown/core/kith'
import type { WikiList, WikiMark, WikiRow } from '@kithtown/core/kith'
import { css, html, nothing } from 'lit'
import { live } from 'lit/directives/live.js'
import { repeat } from 'lit/directives/repeat.js'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { caretAt } from '../caret'
import { StElement, define } from './element'
import { tokens } from './styles'
import { bits, gmOnly, pictureOf } from './wiki-bits'
import { whyOf } from './wiki-door'
import type { WikiDoor } from './wiki-door'
import '../button'

const MOST = 6
/** The menu's width, which it keeps inside the box. */
const WIDE = 300
/** A link begun and not closed, up to where the keyboard is. */
const BEGUN = /\[\[([^[\]|\n]{0,80})$/
/** What is left of a link from there: more of its title, then words of its own. */
const REST = /^[^[\]|\n]*(\|[^[\]\n]*)?\]\]/

interface Offer {
  readonly key: string
  readonly page?: WikiRow
  readonly words: string
  readonly note?: string
  readonly take: () => void
}

export class StWikiText extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    bits,
    css`
      :host {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--_space-1);
      }
      .linking {
        position: relative;
      }
      textarea {
        display: block;
        min-block-size: 6rem;
        resize: vertical;
      }
      textarea.tall {
        min-block-size: 15rem;
      }
      .menu {
        position: absolute;
        z-index: 3;
        inline-size: ${WIDE}px;
        max-inline-size: 100%;
        padding: var(--_space-1);
        border: var(--_border) solid var(--_line-strong);
        border-radius: var(--_radius);
        background: var(--_raised);
        box-shadow: var(--_shadow);
      }
      .menu > p {
        padding: var(--_space-1) var(--_space-2);
        font-weight: 600;
      }
      [role='option'] {
        display: flex;
        align-items: center;
        gap: var(--_space-2);
        min-block-size: var(--_tap);
        padding: var(--_space-1) var(--_space-2);
        border-radius: var(--_radius);
        overflow-wrap: anywhere;
        cursor: pointer;
      }
      [aria-selected='true'] {
        background: var(--_sunken);
        font-weight: 600;
      }
      [role='option'] small {
        margin-inline-start: auto;
        color: var(--_ink-muted);
        font-weight: 400;
      }
      .menu .pic {
        inline-size: 28px;
        block-size: 28px;
      }
      .menu .pic svg {
        inline-size: 16px;
        block-size: 16px;
      }
      @media (forced-colors: active) {
        [aria-selected='true'] {
          outline: 2px solid Highlight;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    label: { type: String },
    marks: { type: Boolean },
    value: { attribute: false },
    most: { type: Number },
    tall: { type: Boolean },
    secret: { type: Boolean },
    notes: { type: Boolean },
    locked: { type: Boolean },
    self: { type: String },
    list: { attribute: false },
    door: { attribute: false },
    says: { attribute: false },
    added: { attribute: false },
    menu: { state: true },
    on: { state: true },
    adding: { state: true },
    sending: { state: true },
    failed: { state: true }
  }

  declare label: string
  /** Draws the buttons that write bold, italic, a heading, a list and a link. */
  declare marks: boolean
  declare value: string
  declare most: number
  declare tall: boolean
  /** Only the GM reads these words: a page added from them starts hidden, as its name may tell. */
  declare secret: boolean
  /** These are the GM's notes, marked so. */
  declare notes: boolean
  /** On its way to be saved: it can be read, not changed. */
  declare locked: boolean
  /** The address of the page being written, which has no need of a link to itself. */
  declare self: string | undefined
  declare list: WikiList | undefined
  declare door: WikiDoor | undefined
  /** Hears every change to the words. */
  declare says: ((text: string) => void) | undefined
  /** Told when a page was added from here. */
  declare added: (() => void) | undefined

  declare menu:
    | { readonly from: number; readonly to: number; readonly x: number; readonly y: number }
    | undefined
  declare on: number
  /** A page to add, whose kind is asked for next. */
  declare adding: string | undefined
  declare sending: boolean
  declare failed: string | undefined

  constructor() {
    super()
    this.label = ''
    this.marks = false
    this.value = ''
    this.most = 0
    this.tall = false
    this.secret = false
    this.notes = false
    this.locked = false
    this.on = 0
    this.sending = false
  }

  get #box(): HTMLTextAreaElement {
    return this.renderRoot.querySelector('textarea')!
  }

  readonly #close = (): void => {
    this.menu = undefined
    this.adding = undefined
  }

  readonly #look = (): void => {
    const box = this.#box
    if (!this.list || box.readOnly) return
    const { selectionStart: to, selectionEnd } = box
    const begun = to === selectionEnd ? BEGUN.exec(box.value.slice(0, to)) : null
    if (!begun) {
      this.#close()
      return
    }
    if (this.menu?.to === to && this.menu.from === begun.index) return
    const { x, y } = caretAt(box, begun.index)
    // Near the box's far edge it stays inside it.
    this.menu = {
      from: begun.index,
      to,
      x: Math.max(0, Math.min(x, box.offsetWidth - WIDE)),
      y
    }
    this.adding = undefined
    this.on = 0
  }

  /** One of the buttons over the words. */
  async #mark(mark: WikiMark): Promise<void> {
    const box = this.#box
    if (box.readOnly) return
    const now = wikiMark(mark, {
      text: this.value,
      from: box.selectionStart,
      to: box.selectionEnd
    })
    if (this.most && now.text.length > this.most) return
    this.value = now.text
    this.says?.(this.value)
    await this.updateComplete
    box.focus()
    box.setSelectionRange(now.from, now.to)
    if (mark === 'link') this.#look()
  }

  /** Puts the link where `menu` was opened: it may have been put away while a page was added. */
  async #put(title: string, menu = this.menu): Promise<void> {
    const { value } = this
    if (!menu) return
    // Inside a link already there, that one is changed, and keeps words of its own.
    const rest = value.slice(menu.to)
    const tail = REST.exec(rest)
    const link = `[[${title}${tail?.[1] ?? ''}]]`
    this.value = value.slice(0, menu.from) + link + rest.slice(tail?.[0].length ?? 0)
    this.says?.(this.value)
    this.#close()
    await this.updateComplete
    const at = menu.from + link.length
    this.#box.focus()
    this.#box.setSelectionRange(at, at)
  }

  async #add(title: string, kind: string): Promise<void> {
    const { menu } = this
    if (!this.door || this.sending) return
    this.sending = true
    this.failed = undefined
    const words = { title, kind, summary: '', body: '', pictureUrl: null }
    try {
      await this.door.ask({
        act: 'add',
        words: this.secret ? { ...words, hidden: true } : words
      })
      this.added?.()
      await this.#put(title, menu)
    } catch (error) {
      this.failed = whyOf(error)
    } finally {
      this.sending = false
    }
  }

  #offers(): Offer[] {
    const { list, menu, adding } = this
    if (!list || !menu) return []
    if (adding !== undefined)
      // A character's page comes with them, from the party.
      return WIKI_KINDS.filter(kind => kind.id !== 'character').map(kind => ({
        key: kind.id,
        words: kind.one,
        take: () => void this.#add(adding, kind.id)
      }))
    const typed = this.value
      .slice(menu.from + 2, menu.to)
      .trim()
      .replace(/\s+/g, ' ')
    const key = nameKey(typed)
    const starts = (page: WikiRow): number => Number(nameKey(page.title).startsWith(key))
    const rows: Offer[] = list.pages
      .filter(page => page.slug !== this.self && nameKey(page.title).includes(key))
      .sort((a, b) => starts(b) - starts(a))
      .slice(0, MOST)
      .map(page => ({
        key: page.slug,
        page,
        words: page.title,
        note: page.hidden ? 'Hidden' : kindOne(page.kind),
        take: () => void this.#put(page.title)
      }))
    if (typed && !list.pages.some(page => sameName(page.title, typed)))
      rows.push({
        key: '+',
        words: `+ New page “${typed}”`,
        ...(this.secret ? { note: 'Hidden' } : {}),
        take: () => {
          this.failed = undefined
          this.adding = typed
          this.on = 0
        }
      })
    return rows
  }

  #press(event: KeyboardEvent, offers: readonly Offer[], at: number): void {
    // Letters still being put together are the keyboard's own.
    if (offers.length === 0 || event.isComposing) return
    const move = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (move) this.on = (at + move + offers.length) % offers.length
    else if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) offers[at]?.take()
    else if (event.key === 'Escape') this.#close()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  protected override render(): TemplateResult {
    const offers = this.#offers()
    const { menu, adding } = this
    const at = Math.min(this.on, offers.length - 1)
    const open = menu !== undefined && offers.length > 0
    const ask = adding === undefined ? '' : `What is ${adding}?`
    return html`<label for="words">${this.notes ? gmOnly(this.label) : this.label}</label>
      ${
        this.marks
          ? html`<div class="acts" role="group" aria-label="Format">
              ${WIKI_MARKS.map(
                ({ id, name }) =>
                  html`<st-button
                    size="sm"
                    ?disabled=${this.locked || this.sending}
                    @mousedown=${(event: Event) => event.preventDefault()}
                    @click=${() => void this.#mark(id)}
                    >${name}</st-button
                  >`
              )}
            </div>`
          : nothing
      }
      <div class="linking">
        <textarea
          id="words"
          class=${this.tall ? 'tall' : nothing}
          maxlength=${this.most || nothing}
          .value=${live(this.value)}
          ?readonly=${this.locked || this.sending}
          aria-autocomplete=${this.list ? 'list' : nothing}
          aria-controls=${open ? 'offers' : nothing}
          aria-activedescendant=${open ? `offer-${at}` : nothing}
          @input=${() => {
            this.value = this.#box.value
            this.says?.(this.value)
            this.#look()
          }}
          @click=${this.#look}
          @keyup=${(event: KeyboardEvent) => {
            // Moved without typing: into a link begun, or out of it.
            if (/^(Arrow|Home|End|Page)/.test(event.key)) this.#look()
          }}
          @keydown=${(event: KeyboardEvent) => this.#press(event, offers, at)}
          @blur=${this.#close}
        ></textarea>
        ${
          open
            ? html`<div class="menu" style="left:${menu.x}px;top:${menu.y}px">
                ${ask ? html`<p id="ask">${ask}</p>` : nothing}
                <div role="listbox" id="offers" aria-label=${ask || 'Pages to link to'}>
                  ${repeat(
                    offers,
                    offer => offer.key,
                    (offer, i) => html`<div
                      id="offer-${i}"
                      role="option"
                      aria-selected=${i === at ? 'true' : 'false'}
                      @mousedown=${(event: Event) => event.preventDefault()}
                      @mousemove=${() => {
                        this.on = i
                      }}
                      @click=${offer.take}
                    >
                      ${offer.page ? pictureOf(offer.page) : nothing}<span>${offer.words}</span>${
                        offer.note ? html`<small>${offer.note}</small>` : nothing
                      }
                    </div>`
                  )}
                </div>
              </div>`
            : nothing
        }
      </div>
      <span class="visually-hidden" role="status"
        >${open ? `${ask || `${offers.length} to choose from.`} ${offers[at]?.words}` : ''}</span
      >
      ${this.failed ? html`<p class="error" role="alert">${this.failed}</p>` : nothing}`
  }
}

define('st-wiki-text', StWikiText)
