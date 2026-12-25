// <st-wiki>: a campaign's wiki on a game site's Wiki tab, the same on every site: its pages by
// kind, one page, its history, and its editor. Kith.town keeps all of it and says who may do
// what, so the element asks the site and the site asks Kith.town.
//
//   element.door = wikiDoor('/campaigns/42/wiki')   // answerKithWiki, `kithtown/kith/worker`
//   element.view = wikiViewOf(query)                // which page is open, from the address
//   element.to = view => `?tab=wiki&${wikiQuery(view)}`
//   <st-wiki drafts="ada/42" runner="Mediator"></st-wiki>
//
// Every way about it is a real link, to where `to` says. A plain press opens it here and fires
// `st-wiki-go`, so the site can put it in the address; without a listener it keeps its own place.
//
// What is being written is kept in this tab until it is saved, under `drafts`: a name of the
// site's for this reader and this campaign. `signOutHere` (`../sign-out`) removes it.
// `startWikiPage` begins a page from something the site has, an NPC, for its GM to look over.
// It is read again every minute while the page is in sight, but never under somebody writing.
//
// Parts: section, heading, nav.
import { byKind, finder, wikiQuery } from '@kithtown/core/kith'
import type {
  WikiAnswers,
  WikiAsks,
  WikiList,
  WikiPage,
  WikiRow,
  WikiView
} from '@kithtown/core/kith'
import { html, nothing } from 'lit'
import { keyed } from 'lit/directives/keyed.js'
import { live } from 'lit/directives/live.js'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { readDraft } from '../internal/drafts'
import { StElement, define, emit } from '../internal/element'
import { markdown } from '../internal/markdown'
import type { WikiLinker } from '../internal/markdown'
import { tokens } from '../internal/styles'
import { bits, gmOnly, mentionsOf, pictureOf, tryAgain } from '../internal/wiki-bits'
import { WikiRefusal, dateOf, draftOf, sameWords, whyOf, wordsOf } from '../internal/wiki-door'
import type { WikiDoor, WikiDraft } from '../internal/wiki-door'
import { look } from '../internal/wiki-look'
import '../button'
import '../ghost'
import '../internal/wiki-editor'
import '../internal/wiki-history'

export { wikiDoor } from '../internal/wiki-door'
export { startWikiPage } from '../internal/wiki-start'
export type { WikiStart } from '../internal/wiki-start'
export type { WikiDoor } from '../internal/wiki-door'
export type { WikiView } from '@kithtown/core/kith'

/** Where a press in the wiki leads: `replace` where Back should skip where it was. */
export interface WikiGo {
  readonly view: WikiView
  readonly href: string
  readonly replace: boolean
}

/** How often it is read again while the page is in sight. */
const READ_EVERY_MS = 60_000
/** How long a search waits for the next letter. */
const TYPING_MS = 250

type Where = 'list' | 'found' | 'page'

export class StWiki extends StElement {
  static override styles: CSSResultGroup = [tokens, bits, look]

  static override properties: PropertyDeclarations = {
    door: { attribute: false },
    view: {
      attribute: false,
      hasChanged: (now?: WikiView, was?: WikiView) => wikiQuery(now ?? {}) !== wikiQuery(was ?? {})
    },
    to: { attribute: false },
    runner: { type: String },
    drafts: { type: String },
    list: { state: true },
    found: { state: true },
    page: { state: true },
    failed: { state: true },
    busy: { state: true },
    editing: { state: true },
    typed: { state: true }
  }

  /** The site's way to Kith.town (`wikiDoor`). Give it the same one while the campaign is the same: a new one reads again. */
  declare door: WikiDoor | undefined
  /** What is open. Nothing is the whole list. */
  declare view: WikiView | undefined
  /** The address of a view on the site. Defaults to its query on this page. */
  declare to: ((view: WikiView) => string) | undefined
  /** What the game calls whoever runs it. Defaults to "GM". */
  declare runner: string
  /** The site's name for this reader in this campaign, which words not saved yet are kept under. */
  declare drafts: string
  /** Every page; null for a campaign Kith.town doesn't have, undefined until read. */
  declare list: WikiList | null | undefined
  declare found: { readonly q: string; readonly pages: readonly WikiRow[] } | undefined
  /** The page last read, and the address it was asked by. */
  declare page: { readonly at: string; readonly page: WikiPage } | undefined
  /** Why the last ask of each kind failed. */
  declare failed: ReadonlyMap<Where | 'hide', string>
  declare busy: 'hide' | undefined
  declare editing: boolean
  /** What the search box holds. */
  declare typed: string

  constructor() {
    super()
    this.runner = 'GM'
    this.drafts = ''
    this.editing = false
    this.failed = new Map()
    this.typed = ''
  }

  get #view(): WikiView {
    return this.view ?? {}
  }

  /** The newest ask of each kind, so an answer that comes after a newer one is dropped. */
  readonly #newest = new Map<Where, number>()
  #asks = 0
  /** Pressed here, so the keyboard goes along to what opens. */
  #landing = false
  #every: ReturnType<typeof setInterval> | undefined
  #typing: ReturnType<typeof setTimeout> | undefined

  readonly #seen = (): void => {
    if (document.visibilityState === 'visible' && !this.busy && !this.#writing) void this.#read()
  }

  get #writing(): boolean {
    return this.editing || this.#view.new !== undefined
  }

  override connectedCallback(): void {
    super.connectedCallback()
    document.addEventListener('visibilitychange', this.#seen)
    this.#every = setInterval(this.#seen, READ_EVERY_MS)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    document.removeEventListener('visibilitychange', this.#seen)
    clearInterval(this.#every)
    clearTimeout(this.#typing)
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed)
    if (changed.has('door')) {
      // Another campaign's: nothing of the last one stays up.
      this.list = undefined
      this.found = undefined
      this.page = undefined
    }
    if (!changed.has('door') && !changed.has('view')) return
    const { q = '', page } = this.#view
    if (changed.has('door') || page !== (changed.get('view') as WikiView | undefined)?.page) {
      this.editing = false
    }
    this.failed = new Map()
    // The address moved on by itself: a kind was pressed, or Back.
    if (q !== this.typed.trim()) {
      clearTimeout(this.#typing)
      this.typed = q
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('door')) void this.#read()
    else if (changed.has('view')) void this.#read(false)
    if (!this.#landing) return
    const { page, new: starting } = this.#view
    const to =
      starting !== undefined
        ? 'st-wiki-editor'
        : page === undefined
          ? 'nav [aria-current]'
          : this.failed.has('page')
            ? '[role="alert"]'
            : '#title'
    const found = this.renderRoot.querySelector<HTMLElement>(to)
    if (!found) return
    this.#landing = false
    // An editor puts the keyboard in its first field itself.
    if (starting === undefined) found.focus()
  }

  /** Reads what is open, and the list unless it is there and `all` is false. */
  async #read(all = true): Promise<void> {
    const { q, page } = this.#view
    await Promise.all([
      all || !this.list ? this.#readList() : undefined,
      q
        ? this.#ask('found', { act: 'list', q }, list => {
            this.found = { q, pages: list?.pages ?? [] }
          })
        : undefined,
      page === undefined
        ? undefined
        : this.#ask('page', { act: 'page', page }, answer => {
            this.page = { at: page, page: answer }
          })
    ])
  }

  #readList(): Promise<void> {
    return this.#ask('list', { act: 'list' }, list => {
      this.list = list
    })
  }

  async #ask<Act extends 'list' | 'page'>(
    where: Where,
    ask: { readonly act: Act } & WikiAsks[Act],
    keep: (answer: WikiAnswers[Act]) => void
  ): Promise<void> {
    const { door } = this
    if (!door) return
    this.#asks += 1
    const mine = this.#asks
    this.#newest.set(where, mine)
    const late = (): boolean => door !== this.door || this.#newest.get(where) !== mine
    try {
      const answer = await door.ask(ask)
      if (late()) return
      keep(answer)
      this.#fail(where)
    } catch (error) {
      if (late()) return
      // Hidden or deleted since, or the reader isn't in the campaign any more: it goes. When
      // Kith.town only can't be reached, what was read before stays up.
      const gone = error instanceof WikiRefusal && [403, 404].includes(error.status)
      if (gone && where === 'page') this.page = undefined
      if (gone && where === 'list') this.list = undefined
      if (gone || !this.#has(where)) this.#fail(where, whyOf(error))
    }
  }

  /** Keeps why one kind of ask failed, or that it didn't. */
  #fail(where: Where | 'hide', why?: string): void {
    const now = new Map(this.failed)
    if (why === undefined) now.delete(where)
    else now.set(where, why)
    this.failed = now
  }

  /** Whether there is something to show of what was asked. */
  #has(where: Where): boolean {
    const { page, q } = this.#view
    if (where === 'list') return this.list !== undefined
    if (where === 'found') return this.found?.q === q
    return this.page?.at === page
  }

  #hrefOf(view: WikiView): string {
    return this.to?.(view) ?? `?${wikiQuery(view)}`
  }

  #go(view: WikiView, { replace = false, landing = true } = {}): void {
    this.#landing = landing
    this.view = view
    emit<WikiGo>(this, 'st-wiki-go', { view, href: this.#hrefOf(view), replace }, false, false)
  }

  /** A press on a link: here, unless it asks for a tab or a window of its own. */
  #press(event: MouseEvent, view: WikiView, landing: boolean): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return
    event.preventDefault()
    this.#go(view, { landing })
  }

  #link(
    view: WikiView,
    words: unknown,
    { part = '', on = false, landing = true } = {}
  ): TemplateResult {
    return html`<a
      href=${this.#hrefOf(view)}
      class=${part || nothing}
      title=${part === 'unwritten' ? `Write a page called ${view.new}` : nothing}
      aria-current=${on ? 'page' : nothing}
      @click=${(event: MouseEvent) => this.#press(event, view, landing)}
      >${words}</a
    >`
  }

  /**
   * One `[[link]]`. A page that isn't there is plain words to a player, as one the GM hid is:
   * neither says that there is anything to find. The GM is offered to write it.
   */
  readonly #linker: WikiLinker = (title, words) => {
    const { list } = this
    if (!list) return words
    const page = finder(list.pages)(title)
    if (page) return this.#link({ page: page.slug }, words)
    return list.mayRun ? this.#link({ new: title }, words, { part: 'unwritten' }) : words
  }

  /** The list isn't what it was. */
  readonly #changed = (): void => {
    void this.#readList()
  }

  protected override render(): TemplateResult {
    const { list, failed } = this
    if (list === null)
      return html`<p class="muted" role="status">
        The wiki is kept on Kith.town, and this campaign isn’t there yet.
      </p>`
    if (list === undefined)
      return failed.has('list')
        ? this.#again(failed.get('list'))
        : html`<st-ghost heading lines="6"></st-ghost>`
    const { page, new: starting, kind } = this.#view
    return html`${this.#nav(list)}
    ${
      starting !== undefined
        ? this.#editor(list, undefined, { title: starting, ...(kind ? { kind } : {}) })
        : page === undefined
          ? this.#pages(list)
          : this.#one(list, page)
    }`
  }

  #again(why = ''): TemplateResult {
    return tryAgain(why, () => {
      this.failed = new Map()
      void this.#read()
    })
  }

  #nav(list: WikiList): TemplateResult {
    const { page, kind, hidden, new: starting } = this.#view
    const open = list.pages.find(one => one.slug === page)?.kind
    const on =
      page !== undefined ? open : starting !== undefined ? '' : hidden ? 'hidden' : (kind ?? 'all')
    const secret = list.pages.filter(one => one.hidden).length
    const item = (which: string, view: WikiView, words: string, count: number): TemplateResult =>
      this.#link(view, html`${words} <small>${count}</small>`, { on: on === which, landing: false })
    return html`<nav part="nav" aria-label="Wiki">
      ${item('all', {}, 'All pages', list.pages.length)}
      ${byKind(list.pages).map(one => item(one.id, { kind: one.id }, one.many, one.pages.length))}
      ${secret ? item('hidden', { hidden: true }, 'Hidden from players', secret) : nothing}
    </nav>`
  }

  #search(): TemplateResult {
    return html`<input
      type="search"
      aria-label="Search the wiki"
      placeholder="Search the wiki"
      maxlength="100"
      .value=${live(this.typed)}
      @input=${(event: Event) => {
        this.typed = (event.currentTarget as HTMLInputElement).value
        clearTimeout(this.#typing)
        this.#typing = setTimeout(() => {
          const q = this.typed.trim()
          if (q !== (this.#view.q ?? ''))
            this.#go(q ? { q } : {}, { replace: true, landing: false })
        }, TYPING_MS)
      }}
    />`
  }

  #pages(list: WikiList): TemplateResult {
    const { q, kind, hidden } = this.#view
    const { found, failed } = this
    const from = q ? found?.pages : list.pages
    const shown = byKind(
      (from ?? []).filter(page => (!kind || page.kind === kind) && (!hidden || page.hidden))
    )
    return html`<div class="top">
        ${this.#search()}
        <st-button variant="primary" @click=${() => this.#go({ new: '', ...(kind ? { kind } : {}) })}
          >New page</st-button
        >
      </div>
      ${failed.has('found') ? this.#again(failed.get('found')) : nothing}
      ${
        q || kind || hidden
          ? nothing
          : list.namesakes.map(
              one => html`<p class="notice">
                <span
                  >Players have their own page called ${this.#link({ page: one.shown }, one.title)},
                  like ${this.#link({ page: one.hidden }, 'the one you hid')}. They weren’t told of
                  yours.</span
                >
              </p>`
            )
      }
      ${shown.map(
        one => html`<section class="box kind" part="section" aria-labelledby="kind-${one.id}">
          <h2 id="kind-${one.id}" part="heading">${one.many}</h2>
          <div class="rows">${one.pages.map(page => this.#row(page))}</div>
        </section>`
      )}
      ${
        shown.length > 0 || failed.has('found')
          ? nothing
          : from === undefined
            ? html`<st-ghost lines="4"></st-ghost>`
            : html`<p class="muted" role="status">
                ${q ? `Nothing in the wiki has “${q}” in it.` : 'Nobody’s added a page here yet.'}
              </p>`
      }`
  }

  /** What a page says of itself in a list: its line, or who plays it. */
  #row(page: WikiRow): TemplateResult {
    const line = page.summary || playedBy(page)
    return this.#link(
      { page: page.slug },
      html`${pictureOf(page)}<span><b>${page.title}</b>${line ? html`<small>${line}</small>` : nothing}</span
        >${page.hidden ? gmOnly() : nothing}`
    )
  }

  #editor(
    list: WikiList,
    page: WikiPage | undefined,
    start: { readonly title: string; readonly kind?: string } = { title: '' }
  ): TemplateResult {
    const from = wikiQuery(this.#view)
    const draft = draftOf(this.drafts, page, start.title)
    return html`${keyed(
      draft,
      html`<st-wiki-editor
        draft=${draft}
        runner=${this.runner}
        .door=${this.door}
        .list=${list}
        .page=${page}
        .start=${start}
        .linker=${this.#linker}
        .rowLink=${(row: WikiRow) => this.#link({ page: row.slug }, row.title)}
        .changed=${this.#changed}
        .done=${(saved?: string) => void this.#written(from, page, saved)}
        .removed=${() => {
          this.editing = false
          this.page = undefined
          this.#go({}, { replace: true })
          this.#changed()
        }}
      ></st-wiki-editor>`
    )}`
  }

  /** The editor opened `from` a view is through: saved at an address, or put away. */
  async #written(from: string, page?: WikiPage, saved?: string): Promise<void> {
    // The reader has gone elsewhere meanwhile, and stays there.
    if (from !== wikiQuery(this.#view)) return this.#changed()
    this.editing = false
    const { kind } = this.#view
    if (page === undefined) {
      this.#go(saved ? { page: saved } : kind ? { kind } : {}, { replace: true })
      if (saved) this.#changed()
      return
    }
    this.#landing = true
    if (saved === undefined) return
    // A new title is a new address.
    if (saved !== this.#view.page) {
      this.#go({ page: saved }, { replace: true })
      this.#changed()
    } else await this.#read()
  }

  #one(list: WikiList, at: string): TemplateResult {
    const { failed } = this
    const page = this.page?.at === at ? this.page.page : undefined
    if (!page)
      return failed.has('page')
        ? this.#again(failed.get('page'))
        : html`<st-ghost heading lines="5"></st-ghost>`
    if (this.editing) return this.#editor(list, page)
    return html`${this.#acts(page)}
      ${failed.has('hide') ? html`<p class="error" role="alert">${failed.get('hide')}</p>` : nothing}
      ${this.#view.history ? this.#saves(page, at) : nothing}
      <article class="box" part="section">
        <div class="words">
          <h2 id="title" part="heading" tabindex="-1">${page.title}</h2>
          ${playedBy(page) ? html`<p class="small">${playedBy(page)}</p>` : nothing}
          ${page.hidden ? gmOnly() : nothing}
          ${page.summary ? html`<p class="muted">${page.summary}</p>` : nothing}
          ${
            page.body
              ? html`<div class="prose">${markdown(page.body, this.#linker)}</div>`
              : page.summary
                ? nothing
                : html`<p class="muted">Nobody’s written about ${page.title} yet.</p>`
          }
        </div>
        ${page.pictureUrl ? html`<img src=${page.pictureUrl} alt=${page.title} />` : nothing}
      </article>
      ${
        page.gmNotes
          ? html`<section class="box gm" part="section" aria-labelledby="notes">
              <h2 id="notes" part="heading">${gmOnly(`${this.runner} notes`)}</h2>
              <div class="prose">${markdown(page.gmNotes, this.#linker)}</div>
            </section>`
          : nothing
      }
      ${mentionsOf(page.mentions, one => this.#link({ page: one.slug }, one.title))}`
  }

  /** What can be done with a page, and who last did. */
  #acts(page: WikiPage): TemplateResult {
    const { page: at = '', history } = this.#view
    const draft = readDraft<WikiDraft>(draftOf(this.drafts, page))
    const unsaved = draft !== undefined && !sameWords(draft.words, wordsOf(page))
    return html`<div class="acts">
      ${
        page.mayWrite
          ? html`<st-button
              @click=${() => {
                this.editing = true
              }}
              >${unsaved ? 'Continue your draft' : 'Edit'}</st-button
            >`
          : nothing
      }
      ${
        page.sheetUrl
          ? html`<st-button href=${page.sheetUrl} target="_blank">Open the sheet</st-button>`
          : nothing
      }
      ${
        page.mayRun && !page.played
          ? html`<st-button ?busy=${this.busy === 'hide'} @click=${() => void this.#hide(at, page)}
              >${page.hidden ? 'Show to players' : 'Hide from players'}</st-button
            >`
          : nothing
      }
      ${
        page.changedAt === null
          ? nothing
          : html`<span class="small far"
              >${page.changedBy ? `${page.changedBy.name} changed this on` : 'Changed on'}
              ${dateOf(page.changedAt)} ·
              ${this.#link(
                history ? { page: at } : { page: at, history: true },
                history ? 'Close the history' : 'History',
                { landing: false }
              )}</span
            >`
      }
    </div>`
  }

  async #hide(at: string, { hidden }: WikiPage): Promise<void> {
    const { door } = this
    if (!door || this.busy) return
    this.busy = 'hide'
    this.#fail('hide')
    let to = at
    let why: string | undefined
    try {
      to = (await door.ask({ act: 'hide', page: at, hidden: !hidden })).slug
    } catch (error) {
      why = whyOf(error)
    }
    this.busy = undefined
    await this.#moved(door, at, to)
    if (why !== undefined && door === this.door) this.#fail('hide', why)
  }

  /** Reads again what a change was made to, at the address it has now. */
  async #moved(door: WikiDoor, at: string, to: string): Promise<void> {
    if (door !== this.door) return
    if (this.#view.page === at && to !== at) {
      this.#go({ ...this.#view, page: to }, { replace: true, landing: false })
      this.#changed()
    } else await this.#read()
  }

  #saves(page: WikiPage, at: string): TemplateResult {
    return html`<st-wiki-history
      runner=${this.runner}
      .at=${at}
      .page=${page}
      .door=${this.door}
      .linker=${this.#linker}
      .moved=${(to: string) => {
        if (this.door) void this.#moved(this.door, at, to)
      }}
    ></st-wiki-history>`
  }
}

const playedBy = ({ player, noCharacter }: WikiRow): string =>
  noCharacter ? 'No character yet' : player ? `Played by ${player.name}` : ''

define('st-wiki', StWiki)
