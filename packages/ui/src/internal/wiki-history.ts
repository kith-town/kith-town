// <st-wiki-history>: every save of a page of <st-wiki>, newest first. Any can be read, and put back
// by whoever may write the page. Not a public entry.
import type { WikiAnswers, WikiEdit, WikiPage } from '@kithtown/core/kith'
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { StElement, define } from './element'
import { markdown } from './markdown'
import type { WikiLinker } from './markdown'
import { tokens } from './styles'
import { bits, gmOnly } from './wiki-bits'
import { baseOf, dateOf, whyOf } from './wiki-door'
import type { WikiDoor } from './wiki-door'
import '../button'
import '../ghost'

type OldPage = WikiAnswers['edit']

export class StWikiHistory extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    bits,
    css`
      :host {
        display: block;
      }
      ul {
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--_space-2);
        padding-block: var(--_space-2);
      }
      li + li {
        border-block-start: var(--_border) solid var(--_line);
      }
      li > span:first-child {
        flex: 1 1 12rem;
      }
      .theirs {
        flex: 1 1 100%;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    door: { attribute: false },
    at: { attribute: false },
    page: { attribute: false },
    runner: { type: String },
    linker: { attribute: false },
    moved: { attribute: false },
    edits: { state: true },
    unread: { state: true },
    old: { state: true },
    failed: { state: true },
    busy: { state: true }
  }

  declare door: WikiDoor
  /** The page's address, and the page. */
  declare at: string
  declare page: WikiPage
  declare runner: string
  declare linker: WikiLinker
  /** Told where the page is now, once one was put back or couldn't be. */
  declare moved: (to: string) => void
  declare edits: readonly WikiEdit[] | undefined
  /** Why the history couldn't be read. */
  declare unread: string | undefined
  /** The saves that are open, each as it was, or why not; undefined while it is read. */
  declare old: ReadonlyMap<number, OldPage | string | undefined>
  /** Why one wasn't put back. */
  declare failed: { readonly edit: number; readonly why: string } | undefined
  /** The one being put back. */
  declare busy: number | undefined

  constructor() {
    super()
    this.runner = 'GM'
    this.old = new Map()
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed)
    if (!changed.has('at') && !changed.has('door')) return
    this.edits = undefined
    this.old = new Map()
    this.failed = undefined
  }

  protected override updated(changed: PropertyValues<this>): void {
    // Each read of the page brings a new one: somebody may have saved it since.
    if (changed.has('page') || changed.has('at') || changed.has('door')) void this.#read()
  }

  async #read(): Promise<void> {
    const { door, page } = this
    const late = (): boolean => door !== this.door || page !== this.page
    try {
      const { edits } = await door.ask({ act: 'history', page: this.at })
      if (late()) return
      this.edits = edits
      this.unread = undefined
    } catch (error) {
      if (!late() && this.edits === undefined) this.unread = whyOf(error)
    }
  }

  protected override render(): TemplateResult {
    const { edits, unread } = this
    return html`<section class="box" aria-labelledby="saves">
      <h2 id="saves">History</h2>
      ${
        edits
          ? html`<ul>${edits.map(edit => this.#save(edit))}</ul>`
          : unread === undefined
            ? html`<st-ghost lines="3"></st-ghost>`
            : html`<p class="error" role="alert">${unread}</p>`
      }
    </section>`
  }

  /** One save of the page: it can be read, and put back by whoever may write it. */
  #save(edit: WikiEdit): TemplateResult {
    const which = `${edit.by?.name ?? 'Somebody who left'}, ${dateOf(edit.at, true)}`
    const reading = this.old.has(edit.id)
    const old = this.old.get(edit.id)
    return html`<li>
      <span>${which}</span>
      ${edit.gmOnly ? gmOnly() : nothing}
      <st-button
        size="sm"
        .expanded=${reading}
        label=${`${reading ? 'Close' : 'Read'}: ${which}`}
        @click=${() => void this.#open(edit.id)}
        >${reading ? 'Close' : 'Read'}</st-button
      >
      ${
        this.page.mayWrite && !edit.current
          ? html`<st-button
              size="sm"
              label=${`Put this back: ${which}`}
              ?busy=${this.busy === edit.id}
              @click=${() => void this.#putBack(edit.id)}
              >Put this back</st-button
            >`
          : nothing
      }
      ${this.failed?.edit === edit.id ? html`<p class="error" role="alert">${this.failed.why}</p>` : nothing}
      ${
        reading
          ? html`<div class="theirs" tabindex="0" role="group" aria-label=${which}>
              ${
                old === undefined
                  ? html`<st-ghost lines="3"></st-ghost>`
                  : typeof old === 'string'
                    ? html`<p class="error" role="alert">${old}</p>`
                    : html`<h3>${old.title}</h3>
                        ${old.summary ? html`<p class="muted">${old.summary}</p>` : nothing}
                        <div class="prose">${markdown(old.body, this.linker)}</div>
                        ${
                          old.gmNotes
                            ? html`<p>${gmOnly(`${this.runner} notes`)}</p>
                                <div class="prose">${markdown(old.gmNotes, this.linker)}</div>`
                            : nothing
                        }`
              }
            </div>`
          : nothing
      }
    </li>`
  }

  async #open(edit: number): Promise<void> {
    const { door, at } = this
    const now = new Map(this.old)
    if (now.delete(edit)) {
      this.old = now
      return
    }
    this.old = now.set(edit, undefined)
    const answer = await door.ask({ act: 'edit', page: at, edit }).catch(whyOf)
    // Closed meanwhile, or another page's.
    if (door === this.door && at === this.at && this.old.has(edit))
      this.old = new Map(this.old).set(edit, answer)
  }

  async #putBack(edit: number): Promise<void> {
    const { door, at } = this
    if (this.busy !== undefined) return
    this.busy = edit
    this.failed = undefined
    const { body: _body, ...from } = baseOf(this.page)
    let to = at
    try {
      to = (await door.ask({ act: 'back', page: at, edit, from })).slug
    } catch (error) {
      this.failed = { edit, why: whyOf(error) }
    }
    this.busy = undefined
    // Refused too: what the page says now is what to show.
    this.moved(to)
  }
}

define('st-wiki-history', StWikiHistory)
