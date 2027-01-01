// <st-save-ask>: the question when one value was changed in two places: which
// to keep, this device's or the account's. Closed without an answer, it is
// asked again on the next page. Fires `st-keep` with `{ keep }`, or `st-close`.
// `askWhichToKeep()` asks a saved list's questions (`kithtown/saving/browser`),
// one after another:
//
//   askWhichToKeep(saved, ask => ({ heading: 'Hit Points changed in two places', mine: '3', theirs: '5' }))
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define, emit } from './internal/element'
import './button'
import './dialog'
import type { StDialog } from './dialog'

export type StKeepEvent = CustomEvent<{ readonly keep: 'mine' | 'theirs' }>

export class StSaveAsk extends StElement {
  static override styles: CSSResultGroup = css`
    .question {
      margin: 0;
      outline: none;
    }
  `

  static override properties: PropertyDeclarations = {
    open: { type: Boolean, reflect: true },
    heading: { type: String },
    message: { type: String },
    mine: { type: String },
    theirs: { type: String }
  }

  declare open: boolean
  /** What changed: "Hit Points changed in two places". */
  declare heading: string
  /** Whose it is, or what hangs on it. */
  declare message: string | undefined
  /** This device's value, in words. */
  declare mine: string
  /** The one the account has, which stands until they answer. */
  declare theirs: string

  constructor() {
    super()
    this.open = false
    this.heading = ''
    this.mine = ''
    this.theirs = ''
  }

  // It opens by itself, maybe as they type: focus starts on the words, where a key answers nothing.
  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open) void this.#startOnWords()
  }

  async #startOnWords(): Promise<void> {
    await this.renderRoot.querySelector<StDialog>('st-dialog')?.updateComplete
    if (this.open) this.renderRoot.querySelector<HTMLElement>('.question')?.focus()
  }

  #keep(keep: 'mine' | 'theirs', press: MouseEvent): void {
    // The second press of a double press on what was under it is not an answer.
    if (!this.open || press.detail > 1) return
    emit(this, 'st-keep', { keep })
  }

  protected override render(): TemplateResult {
    return html`<st-dialog
      .open=${this.open}
      heading=${this.heading}
      @st-close=${(event: Event) => {
        event.stopPropagation()
        if (!this.open) return
        this.open = false
        emit(this, 'st-close', null)
      }}
    >
      <p class="question" tabindex="-1">${this.message || 'Which should it keep?'}</p>
      <slot></slot>
      <st-button slot="actions" @click=${(event: MouseEvent) => this.#keep('theirs', event)}>Your account: ${this.theirs}</st-button>
      <st-button slot="actions" @click=${(event: MouseEvent) => this.#keep('mine', event)}>This device: ${this.mine}</st-button>
    </st-dialog>`
  }
}

define('st-save-ask', StSaveAsk)

/** A saved list's open questions: `createSavedList`'s, or a site's own. */
export interface SaveAsks<A extends { readonly id: string }> {
  readonly subscribe: (listener: () => void) => () => void
  readonly asks: () => readonly A[]
  readonly answer: (ask: A, keep: 'mine' | 'theirs') => void
}

/** One question in the reader's words. */
export interface SaveAskWords {
  readonly heading: string
  readonly message?: string | undefined
  readonly mine: string
  readonly theirs: string
}

/**
 * Asks each question `saved` has, one at a time, on `document.body`. One closed without an answer
 * stays open in the list, and is not asked again on this page. Returns what stops it.
 */
export function askWhichToKeep<A extends { readonly id: string }>(
  saved: SaveAsks<A>,
  words: (ask: A) => SaveAskWords
): () => void {
  const later = new Set<string>()
  let element: StSaveAsk | undefined
  let asked: A | undefined

  function show(): void {
    const next = saved.asks().find(ask => !later.has(ask.id))
    // Each question has an element of its own, so a key still held from the last one answers nothing.
    if (next?.id !== asked?.id) close()
    asked = next
    if (next === undefined) return
    // A client router's new page took the old one with it.
    if (!element?.isConnected) element = make(next.id)
    const { heading, message, mine, theirs } = words(next)
    Object.assign(element, { heading, message, mine, theirs, open: true })
  }

  /** Closed before it goes, so focus returns to where it was. */
  function close(): void {
    if (element) element.open = false
    element?.remove()
    element = undefined
  }

  function make(id: string): StSaveAsk {
    const made = document.createElement('st-save-ask') as StSaveAsk
    made.addEventListener('st-keep', event => {
      if (asked?.id === id) saved.answer(asked, (event as StKeepEvent).detail.keep)
      show()
    })
    made.addEventListener('st-close', () => {
      later.add(id)
      show()
    })
    document.body.append(made)
    return made
  }

  const leave = saved.subscribe(show)
  show()
  return () => {
    leave()
    close()
  }
}
