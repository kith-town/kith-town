// <st-wiki-editor>: a page of <st-wiki> being written, a new one or a change to `page`. Left
// unsaved, it is there on coming back. Where somebody else saves meanwhile, their words are shown
// before these can go over them. Not a public entry.
import {
  WIKI_KINDS,
  WIKI_LIMITS,
  WIKI_PICTURE_TYPES,
  kindNamed,
  kindOne,
  sameName
} from '@kithtown/core/kith'
import type { WikiList, WikiPage, WikiRow } from '@kithtown/core/kith'
import { css, html, nothing } from 'lit'
import { live } from 'lit/directives/live.js'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { clearDraft, keepDraft, readDraft, whenCleared } from './drafts'
import { StElement, define } from './element'
import { markdown } from './markdown'
import type { WikiLinker } from './markdown'
import { tokens } from './styles'
import { bits, gmOnly } from './wiki-bits'
import { NO_WORDS, baseOf, sameWords, whyOf, wordsOf } from './wiki-door'
import type { WikiBase, WikiDoor, WikiDraft, WikiWords } from './wiki-door'
import '../button'
import '../confirm'
import '../segmented'
import './wiki-text'

/** In the list of kinds, one that isn't there yet. */
const ANOTHER = '+'

type Missing = 'title' | 'kind-new'

export class StWikiEditor extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    bits,
    css`
      :host {
        display: block;
      }
      form {
        gap: var(--_space-4);
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
        gap: var(--_space-3);
        align-items: start;
      }
      .notes {
        padding: var(--_space-3) var(--_space-4) var(--_space-4);
        border: var(--_border) solid var(--_gm);
        border-radius: var(--_radius);
      }
      .last {
        justify-content: space-between;
        gap: var(--_space-3);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    door: { attribute: false },
    page: { attribute: false },
    start: { attribute: false },
    list: { attribute: false },
    draft: { type: String },
    runner: { type: String },
    linker: { attribute: false },
    rowLink: { attribute: false },
    done: { attribute: false },
    removed: { attribute: false },
    changed: { attribute: false },
    words: { state: true },
    base: { state: true },
    theirs: { state: true },
    another: { state: true },
    missing: { state: true },
    busy: { state: true },
    failed: { state: true },
    deleting: { state: true },
    left: { state: true }
  }

  declare door: WikiDoor
  /** The page to change, as it is now; none for a new one. */
  declare page: WikiPage | undefined
  /** What a new one starts as. */
  declare start: { readonly title: string; readonly kind?: string }
  declare list: WikiList
  /** Where this browser keeps the words until they are saved. */
  declare draft: string
  declare runner: string
  declare linker: WikiLinker
  /** Draws the way to a page of the list. */
  declare rowLink: (row: WikiRow) => TemplateResult
  /** Saved at this address, or put away. */
  declare done: (saved?: string) => void
  declare removed: () => void
  /** Told when the wiki isn't what `list` says any more. */
  declare changed: () => void

  declare words: WikiWords
  /** The save these words began from. */
  declare base: WikiBase | null
  /** What somebody else saved meanwhile. */
  declare theirs: WikiPage | undefined
  declare another: boolean
  declare missing: Missing | undefined
  declare busy: 'save' | 'remove' | 'picture' | undefined
  declare failed: string | undefined
  declare deleting: boolean
  /** The words were here already: filled in from something, or left from before. */
  declare left: { readonly filled?: string } | undefined

  /** The words as they are saved, or as a new page starts. */
  #saved: WikiWords = NO_WORDS
  /** Cancelled, or its writer signed out: nothing of it is kept any more. */
  #over = false
  #unhear: (() => void) | undefined

  constructor() {
    super()
    this.start = { title: '' }
    this.runner = 'GM'
    this.words = NO_WORDS
    this.base = null
    this.another = false
    this.deleting = false
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.#unhear = whenCleared(() => this.#giveUp())
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#unhear?.()
  }

  /** Puts the words away for good. */
  #giveUp(): void {
    this.#over = true
    clearDraft(this.draft)
    this.done()
  }

  /** Saved, or deleted (no address). An editor already left moves nobody. */
  #through(saved?: string): void {
    clearDraft(this.draft)
    if (!this.isConnected) this.changed()
    else if (saved === undefined) this.removed()
    else this.done(saved)
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed)
    if (this.hasUpdated) return
    const { page, start } = this
    this.#saved = page ? wordsOf(page) : { ...NO_WORDS, kind: 'npc', ...start }
    this.words = this.#saved
    this.base = page ? baseOf(page) : null
    const draft = readDraft<WikiDraft>(this.draft)
    if (draft && !sameWords(draft.words, this.#saved)) {
      this.words = draft.words
      this.left = draft.filled ? { filled: draft.filled } : {}
      if (page && draft.base) this.#meet(page, draft.base)
    }
    // Left before its kind was named, it still asks for one.
    this.another = !this.words.kind.trim()
  }

  protected override firstUpdated(): void {
    const first = this.renderRoot.querySelector<HTMLElement>('input:not([type="file"])')
    first?.focus()
  }

  /** The page as it is now, to words begun from `base`: somebody else's save is shown first. */
  #meet(page: WikiPage, base: WikiBase): void {
    const now = baseOf(page)
    // Hidden or shown meanwhile, it stays so, unless its writer chose otherwise here.
    if (this.words.hidden === this.#saved.hidden)
      this.words = { ...this.words, hidden: page.hidden }
    this.#saved = wordsOf(page)
    // These words were written from what was given then.
    this.base = { ...now, body: base.body }
    if (now.version !== base.version || now.notesVersion !== base.notesVersion) this.theirs = page
  }

  #set(some: Partial<WikiWords>): void {
    this.words = { ...this.words, ...some }
    this.missing = undefined
    this.#keep()
  }

  #keep(): void {
    if (this.#over) return
    const { words, base, left } = this
    if (sameWords(words, this.#saved)) {
      clearDraft(this.draft)
      return
    }
    const kept: WikiDraft = {
      words,
      base,
      touched: true,
      ...(left?.filled ? { filled: left.filled } : {})
    }
    keepDraft(this.draft, words.title.trim() || 'a new wiki page', kept)
  }

  async #send(): Promise<void> {
    if (this.busy) return
    const { words, base, page, list } = this
    const missing: Missing | undefined = !words.title.trim()
      ? 'title'
      : this.another && !words.kind.trim()
        ? 'kind-new'
        : undefined
    if (missing) {
      this.missing = missing
      await this.updateComplete
      this.renderRoot.querySelector<HTMLElement>(`#${missing}`)?.focus()
      return
    }
    const { gmNotes: _notes, hidden: _hidden, ...said } = words
    const all = list.mayRun ? words : said
    this.busy = 'save'
    this.failed = undefined
    try {
      const { slug } =
        page && base
          ? await this.door.ask({
              act: 'save',
              page: page.slug,
              words: all,
              ...this.#from(base),
              given: base.body
            })
          : await this.door.ask({ act: 'add', words: all })
      this.#through(slug)
    } catch (error) {
      await this.#refused(error)
    } finally {
      this.busy = undefined
    }
  }

  #from({ id, version, notesVersion }: WikiBase): { readonly from: Omit<WikiBase, 'body'> } {
    return { from: { id, version, ...(notesVersion === undefined ? {} : { notesVersion }) } }
  }

  /** Not saved, or not known to be: what the page says now is what to show. */
  async #refused(error: unknown): Promise<void> {
    const why = whyOf(error)
    const { page, base } = this
    if (page && base) {
      const now = await this.door.ask({ act: 'page', page: page.slug }).catch(() => undefined)
      if (now?.id === base.id) {
        const moved =
          now.version !== base.version || (now.notesVersion ?? undefined) !== base.notesVersion
        if (moved && sameWords(this.words, wordsOf(now))) {
          // It was these words that were saved, and only the answer that was lost.
          this.#through(now.slug)
          return
        }
        if (moved) {
          this.#meet(now, base)
          this.#keep()
          return
        }
      }
    } else this.changed()
    this.failed = why
  }

  async #remove(): Promise<void> {
    const { page, base } = this
    this.deleting = false
    if (!page || this.busy) return
    this.busy = 'remove'
    this.failed = undefined
    try {
      await this.door.ask({ act: 'remove', page: page.slug, ...this.#from(base ?? baseOf(page)) })
      this.#through()
    } catch (error) {
      await this.#refused(error)
      if (this.failed) this.failed = `The page wasn’t deleted. ${this.failed}`
    } finally {
      this.busy = undefined
    }
  }

  async #pick(field: HTMLInputElement): Promise<void> {
    const file = field.files?.[0]
    field.value = ''
    if (!file || this.busy) return
    this.busy = 'picture'
    this.failed = undefined
    try {
      this.#set({ pictureUrl: await this.door.picture(file) })
    } catch (error) {
      this.failed = whyOf(error)
    } finally {
      this.busy = undefined
    }
  }

  protected override render(): TemplateResult {
    const { page, words, list, theirs, busy } = this
    const played = page?.played === true
    const locked = busy === 'save' || busy === 'remove'
    return html`<form
        class="box"
        novalidate
        aria-label=${page ? `Edit ${page.title}` : 'New page'}
        @submit=${(event: SubmitEvent) => {
          event.preventDefault()
          void this.#send()
        }}
      >
        ${this.#notice()} ${theirs ? this.#conflict(theirs) : nothing}
        ${played ? nothing : this.#names(locked)}
        <label
          >In one line
          <input
            name="summary"
            maxlength=${WIKI_LIMITS.summary}
            .value=${live(words.summary)}
            ?readonly=${locked}
            @input=${(event: Event) => this.#set({ summary: valueIn(event) })}
          />
        </label>
        ${this.#text('body', locked)}
        ${list.mayRun ? html`<div class="notes">${this.#text('gmNotes', locked)}</div>` : nothing}
        <div class="acts last">
          ${
            list.mayRun && !played
              ? html`<st-segmented
                  wrap
                  ?disabled=${locked}
                  label="Who can see it"
                  .options=${[
                    { value: 'all', label: 'Everybody in the campaign' },
                    { value: 'gm', label: `Only the ${this.runner}` }
                  ]}
                  .value=${words.hidden ? 'gm' : 'all'}
                  @change=${(event: Event) => this.#set({ hidden: valueIn(event) === 'gm' })}
                ></st-segmented>`
              : nothing
          }
          ${this.#picture(locked)}
        </div>
        ${this.failed ? html`<p class="error" role="alert">${this.failed}</p>` : nothing}
        <div class="acts">
          <st-button
            type="submit"
            variant="primary"
            ?busy=${busy === 'save'}
            ?disabled=${busy === 'picture' || busy === 'remove'}
            >${theirs ? 'Save mine instead' : 'Save'}</st-button
          >
          <st-button
            ?disabled=${locked}
            @click=${() => this.#giveUp()}
            >Cancel</st-button
          >
          ${
            page && list.mayRun && !played
              ? html`<st-button
                  class="far"
                  variant="danger"
                  ?busy=${busy === 'remove'}
                  ?disabled=${busy === 'save'}
                  @click=${() => {
                    this.deleting = true
                  }}
                  >Delete the page</st-button
                >`
              : nothing
          }
        </div>
      </form>
      ${
        page && list.mayRun
          ? html`<st-confirm
              ?open=${this.deleting}
              heading=${`Delete ${page.title}?`}
              message="The page and its history go for good."
              confirm-label="Delete"
              danger
              @st-confirm=${(event: Event) => {
                event.stopPropagation()
                void this.#remove()
              }}
              @st-cancel=${(event: Event) => {
                event.stopPropagation()
                this.deleting = false
              }}
            ></st-confirm>`
          : nothing
      }`
  }

  #notice(): TemplateResult | typeof nothing {
    if (!this.left || this.theirs) return nothing
    // Its site's runner, and not Kith.town's: what was filled in to be hidden can't be.
    if (this.left.filled && this.words.hidden && !this.list.mayRun)
      return html`<p class="notice" role="status">
        Filled in from ${this.left.filled}. You aren’t this campaign’s ${this.runner} on Kith.town,
        so everybody in it can read this once you save, and your private notes are left out.
      </p>`
    return html`<p class="notice" role="status">
      ${
        this.left.filled
          ? `Filled in from ${this.left.filled}. Nobody has it until you save.`
          : 'This is what you were writing before, not saved yet.'
      }
    </p>`
  }

  #conflict(theirs: WikiPage): TemplateResult {
    return html`<div class="notice" role="alert">
      <p>
        <strong
          >${theirs.changedBy?.name ?? 'Somebody'} saved this page while you were writing.</strong
        >
        Saving yours now replaces what is here:
      </p>
      <div class="theirs" tabindex="0" role="group" aria-label="The page as it is now">
        ${this.#otherwise(theirs).map(one => html`<p><strong>${one}</strong></p>`)}
        ${theirs.summary ? html`<p class="muted">${theirs.summary}</p>` : nothing}
        ${theirs.summary || theirs.body ? nothing : html`<p class="muted">No words yet.</p>`}
        <div class="prose">${markdown(theirs.body, this.linker)}</div>
        ${
          theirs.gmNotes
            ? html`<p>${gmOnly(`${this.runner} notes`)}</p>
                <div class="prose">${markdown(theirs.gmNotes, this.linker)}</div>`
            : nothing
        }
      </div>
    </div>`
  }

  /** What isn't words, where the page has it otherwise than these. */
  #otherwise({ title, kind, hidden, pictureUrl }: WikiPage): string[] {
    const { words } = this
    return [
      title === words.title.trim() ? '' : `It’s called ${title}.`,
      kind === words.kind.trim() ? '' : `Its kind is ${kindOne(kind)}.`,
      hidden === words.hidden
        ? ''
        : hidden
          ? 'It’s hidden from players.'
          : 'Everybody in the campaign can see it.',
      pictureUrl === words.pictureUrl
        ? ''
        : pictureUrl
          ? 'It has another picture.'
          : 'It has no picture.'
    ].filter(Boolean)
  }

  /** What the page is called, and what kind of thing it is. */
  #names(locked: boolean): TemplateResult {
    const { page, words, list, another, missing } = this
    const own = [...new Set([...list.pages.map(one => one.kind), words.kind])].filter(
      one => one && !kindNamed(one) && (!another || one !== words.kind)
    )
    const taken = page
      ? undefined
      : list.pages.find(one => words.title.trim() !== '' && sameName(one.title, words.title))
    const say = (which: Missing, why: string): TemplateResult | typeof nothing =>
      missing === which ? html`<span id="no-${which}" class="error">${why}</span>` : nothing
    const mark = (which: Missing): string | typeof nothing =>
      missing === which ? `no-${which}` : nothing
    return html`<div class="pair">
        <label
          >Title
          <input
            id="title"
            maxlength=${WIKI_LIMITS.title}
            .value=${live(words.title)}
            ?readonly=${locked}
            aria-invalid=${missing === 'title' ? 'true' : nothing}
            aria-describedby=${mark('title')}
            @input=${(event: Event) => this.#set({ title: valueIn(event) })}
          />
          ${say('title', 'Give it a title.')}
        </label>
        ${
          page?.player
            ? nothing
            : html`<label
                >Kind
                <select
                  ?disabled=${locked}
                  @change=${(event: Event) => {
                    const kind = valueIn(event)
                    this.another = kind === ANOTHER
                    this.#set({ kind: this.another ? '' : kind })
                  }}
                >
                  ${[...WIKI_KINDS, ...own.map(id => ({ id, one: id }))].map(
                    ({ id, one }) =>
                      html`<option value=${id} .selected=${!another && id === words.kind}>${one}</option>`
                  )}
                  ${
                    list.mayRun || another
                      ? html`<option value=${ANOTHER} .selected=${another}>Another kind…</option>`
                      : nothing
                  }
                </select>
              </label>`
        }
        ${
          another
            ? html`<label
                >What this kind is called
                <input
                  id="kind-new"
                  maxlength=${WIKI_LIMITS.kind}
                  placeholder="Factions"
                  .value=${live(words.kind)}
                  ?readonly=${locked}
                  aria-invalid=${missing === 'kind-new' ? 'true' : nothing}
                  aria-describedby=${mark('kind-new')}
                  @input=${(event: Event) => this.#set({ kind: valueIn(event) })}
                />
                ${say('kind-new', 'Name the kind.')}
              </label>`
            : nothing
        }
      </div>
      ${
        taken
          ? html`<p class="notice" role="status">
              <span>The wiki has a page with that title already: ${this.rowLink(taken)}</span>
            </p>`
          : nothing
      }`
  }

  #text(which: 'body' | 'gmNotes', locked: boolean): TemplateResult {
    const notes = which === 'gmNotes'
    return html`<st-wiki-text
      label=${notes ? `${this.runner} notes` : 'What everybody knows'}
      hint=${notes ? nothing : '[[ links a page. **bold**, *italic*, # heading, - list.'}
      most=${WIKI_LIMITS[which]}
      self=${this.page?.slug ?? nothing}
      ?tall=${!notes}
      ?notes=${notes}
      ?secret=${notes || this.words.hidden}
      ?locked=${locked}
      .value=${this.words[which]}
      .list=${this.list}
      .door=${this.door}
      .says=${(text: string) => this.#set({ [which]: text })}
      .added=${this.changed}
    ></st-wiki-text>`
  }

  #picture(locked: boolean): TemplateResult {
    const { pictureUrl } = this.words
    return html`<div class="acts">
      ${pictureUrl ? html`<span class="pic"><img src=${pictureUrl} alt="" /></span>` : nothing}
      <st-button
        ?busy=${this.busy === 'picture'}
        ?disabled=${locked}
        @click=${() => this.renderRoot.querySelector<HTMLInputElement>('#file')?.click()}
        >${pictureUrl ? 'Change picture' : 'Add a picture'}</st-button
      >
      ${
        pictureUrl
          ? html`<st-button
              ?disabled=${this.busy !== undefined}
              @click=${() => this.#set({ pictureUrl: null })}
              >Remove picture</st-button
            >`
          : nothing
      }
      <input
        id="file"
        type="file"
        hidden
        aria-label="Picture"
        accept=${WIKI_PICTURE_TYPES.join()}
        @change=${(event: Event) => void this.#pick(event.currentTarget as HTMLInputElement)}
      />
    </div>`
  }
}

const valueIn = (event: Event): string => (event.currentTarget as HTMLInputElement).value

define('st-wiki-editor', StWikiEditor)
