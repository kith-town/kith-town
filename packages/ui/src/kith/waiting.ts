// <st-waiting>: how much waits on somebody, in a site's header, beside their account. Pressed, it
// lists each thing: what is in their Inbox on Kith.town, opened there beside the page, and any
// character of theirs a GM edited, opened here.
//
//   <st-waiting src="/api/campaigns/waiting/" account="a1"></st-waiting>
//   element.unseen = ({ id, at }) => unseenGmEdits(KEY, id, [{ ts: at }]).length > 0
//
// `src` answers a `Waiting` (`answerCampaigns`). `account` is who is signed in: without one it
// asks nothing and draws nothing; `account=""` says nobody is, and forgets what it kept. What it was told is kept in the tab for
// five minutes, so a page opened meanwhile has the count at once, and it asks again as somebody
// comes back to the page or answers on it (`KITH_ANSWERED` of ./side). With nothing waiting it draws nothing.
//
// `unseen` says which edits are news to this browser (`kithtown/saving/browser`): each is, without it.
// The count drops as the page says one is seen. `runner` is what the site calls a GM.
//
// Parts, for the site's own look: control, icon, count, panel, list, item, campaign.
import type { Waiting, WaitingEdit } from '@kithtown/core/kith'
import { css, html, nothing, svg } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import '../popover'
import { whenCleared } from '../internal/drafts'
import { StElement, define } from '../internal/element'
import { control, tokens } from '../internal/styles'

import { KITH_ANSWERED } from './side'

export type { Waiting, WaitingEdit, WaitingItem } from '@kithtown/core/kith'

const KEPT = 'st-waiting'
/** How long what was told stands for the pages opened after it. */
const FRESH_MS = 5 * 60_000
/** Back at the page after this long, it is asked again: something may have been answered meanwhile. */
const BACK_MS = 15_000
/** `GM_EDITS_SEEN` of `kithtown/saving/browser`. */
const EDITS_SEEN = 'st-gm-edits-seen'

interface Kept extends Waiting {
  readonly asked: number
}

const NONE: Waiting = { account: '', items: [], edits: [] }

function keptFor(account: string): Kept | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null') as Kept | null
    return kept?.account === account && Array.isArray(kept.items) && Array.isArray(kept.edits)
      ? kept
      : null
  } catch {
    return null
  }
}

function keep(kept: Kept | null): void {
  try {
    if (kept === null) sessionStorage.removeItem(KEPT)
    else sessionStorage.setItem(KEPT, JSON.stringify(kept))
  } catch {
    // No store: each page asks.
  }
}

export class StWaiting extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    control,
    css`
      :host {
        display: inline-block;
      }
      :host([empty]) {
        display: none;
      }
      .control {
        gap: var(--_space-1);
        min-block-size: 2.5rem;
        padding-inline: var(--_space-2);
        font-size: var(--_text-sm);
      }
      svg {
        inline-size: 1.25rem;
        block-size: 1.25rem;
      }
      .count {
        min-inline-size: 1.5em;
        padding-inline: 0.4em;
        border-radius: 999px;
        background: var(--_brand);
        color: var(--_on-brand);
        font-weight: 700;
        line-height: 1.5;
        text-align: center;
        font-variant-numeric: tabular-nums;
      }
      ul {
        display: grid;
        gap: var(--_space-1);
        max-block-size: min(24rem, 70vh);
        margin: 0;
        padding: 0;
        overflow-y: auto;
        text-align: start;
        list-style: none;
      }
      a {
        display: grid;
        align-content: center;
        min-block-size: var(--_tap);
        padding: var(--_space-1) var(--_space-2);
        border-radius: var(--_radius);
        color: var(--_ink);
        font: var(--_text-sm) / 1.35 var(--_font-body);
        text-decoration: none;
        overflow-wrap: break-word;
      }
      a:hover {
        background: var(--_sunken);
      }
      a:focus-visible {
        outline-offset: -2px;
      }
      .campaign {
        color: var(--_ink-subtle);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    src: { type: String },
    account: { type: String },
    runner: { type: String },
    unseen: { attribute: false },
    told: { state: true }
  }

  /** Where the site answers what waits. */
  declare src: string | undefined
  /** Who is signed in, by the site's own id: empty for nobody, unset while the site doesn't know. */
  declare account: string | undefined
  /** What the site calls whoever runs a campaign. Defaults to "GM". */
  declare runner: string
  /** Whether an edit is news to this browser. */
  declare unseen: ((edit: WaitingEdit) => boolean) | undefined
  /** What was last told. */
  declare told: Waiting
  #asked = 0
  #later: ReturnType<typeof setTimeout> | undefined
  #unlisten: (() => void) | undefined

  constructor() {
    super()
    this.runner = 'GM'
    this.told = NONE
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.#unlisten = whenCleared(this.#forget)
    document.addEventListener('visibilitychange', this.#back)
    window.addEventListener(EDITS_SEEN, this.#seen)
    window.addEventListener('storage', this.#seen)
    window.addEventListener(KITH_ANSWERED, this.#answered)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    clearTimeout(this.#later)
    this.#unlisten?.()
    document.removeEventListener('visibilitychange', this.#back)
    window.removeEventListener(EDITS_SEEN, this.#seen)
    window.removeEventListener('storage', this.#seen)
    window.removeEventListener(KITH_ANSWERED, this.#answered)
  }

  /** Signed out, here (`signOutHere`) or in another tab: nothing of theirs stays, or comes late. */
  readonly #forget = (): void => {
    clearTimeout(this.#later)
    this.#asked = 0
    this.told = NONE
    keep(null)
  }

  readonly #seen = (): void => this.requestUpdate()

  /** Answered on this page: one fewer waits. */
  readonly #answered = (): void => void this.#ask()

  readonly #back = (): void => {
    clearTimeout(this.#later)
    if (document.visibilityState !== 'visible') return
    // Back sooner than that, they may still have answered something: asked once it has passed.
    const left = this.#asked + BACK_MS - Date.now()
    if (left <= 0) void this.#ask()
    else this.#later = setTimeout(this.#answered, left)
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has('account') && !changed.has('src')) return
    const { account } = this
    const kept = account ? keptFor(account) : null
    this.told = kept ?? NONE
    this.#asked = kept?.asked ?? 0
    if (typeof window === 'undefined') return
    // Signed out: the next person here is told nothing of this one. A site that has yet to say who
    // is here leaves it unset, and that forgets nothing.
    if (!account) {
      if (account === '' || changed.get('account')) keep(null)
      return
    }
    if (Date.now() - this.#asked > FRESH_MS) void this.#ask()
  }

  protected override updated(): void {
    this.toggleAttribute('empty', this.#edits.length + this.told.items.length === 0)
  }

  async #ask(): Promise<void> {
    const { account, src } = this
    if (!account || !src) return
    const asked = Date.now()
    this.#asked = asked
    try {
      const res = await fetch(src, { credentials: 'same-origin', cache: 'no-store' })
      if (res.status === 401 && this.#asked === asked) this.#forget()
      if (!res.ok) return
      const told = (await res.json()) as Waiting
      // Somebody else by now, or asked again since.
      if (this.account !== account || this.#asked !== asked) return
      // Signed in as somebody else in another tab since this page was drawn.
      if (told.account !== account) return this.#forget()
      this.told = told
      keep({ ...told, asked })
    } catch {
      // Offline, say: what was told stands, and it is asked again later.
    }
  }

  get #edits(): readonly WaitingEdit[] {
    const { unseen } = this
    return unseen ? this.told.edits.filter(unseen) : this.told.edits
  }

  protected override render(): TemplateResult | typeof nothing {
    const edits = this.#edits
    const { items } = this.told
    const count = items.length + edits.length
    if (count === 0) return nothing
    return html`<st-popover align="end" label="Waiting on you">
      <button
        slot="trigger"
        class="control"
        part="control"
        type="button"
        aria-label=${`${count} waiting on you`}
      >
        ${svg`<svg part="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13 6.5 5h11L20 13v6H4zM4 13h4.5l1.5 2.5h4l1.5-2.5H20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"></path></svg>`}
        <span class="count" part="count">${count}</span>
      </button>
      <ul part="list" role="list">
        ${edits.map(
          ({ name, href }) =>
            html`<li><a part="item" href=${href}>Your ${this.runner} edited ${name}</a></li>`
        )}
        ${items.map(
          ({ title, campaign, url }) =>
            html`<li>
              <a part="item" href=${url} target="_blank" rel="noopener"
                >${title}${
                  campaign === null || title.includes(campaign)
                    ? nothing
                    : html`<span class="campaign" part="campaign">${campaign}</span>`
                }</a
              >
            </li>`
        )}
      </ul>
    </st-popover>`
  }
}

define('st-waiting', StWaiting)
