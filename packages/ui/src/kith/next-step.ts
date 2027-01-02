// <st-next-step>: where somebody on their own goes from here. Over a finished character that is in
// no campaign it offers three ways on; over a campaign with one person in it, the invite link.
//
//   <st-next-step start="/campaigns/new/" join="/campaigns/join/"></st-next-step>
//   <st-next-step invite="https://duality.town/campaigns/join/ab12/"></st-next-step>
//
// "Open an invite link" takes a link of this site's or Kith.town's, or a bare code, and goes to
// `join` with the code on its end. It fires `st-join` with `{ code }` first, which is cancelable:
// a site that goes there its own way cancels it. "I play solo" stops the asking in this browser,
// for every character, and fires `st-solo`.
//
// Parts, for the site's own look: section, name, actions, form, label, input, error.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import '../button'
import { StElement, define, emit } from '../internal/element'
import { heading } from '../internal/heading'
import { tokens } from '../internal/styles'

/** What `st-join` carries: the code on the end of the link they gave. */
export type StJoinEvent = CustomEvent<{ readonly code: string }>

const SOLO = 'kithtown:solo'
const COPIED_MS = 2000

/** The code of an invite: the last part of its link, or the code by itself. */
export function inviteCode(typed: string): string | null {
  const text = typed.trim()
  const link = [text, ...(text.includes('/') ? [`https://${text}`] : [])].find(one =>
    URL.canParse(one)
  )
  const code = link ? new URL(link).pathname.split('/').findLast(part => part !== '') : text
  return code && /^[A-Za-z0-9_-]{6,128}$/.test(code) ? code : null
}

function playsSolo(): boolean {
  try {
    return localStorage.getItem(SOLO) !== null
  } catch {
    return false
  }
}

export class StNextStep extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: contents;
      }
      section {
        display: grid;
        gap: var(--_space-3);
        color: var(--_ink);
        font: var(--_text-md) / 1.45 var(--_font-body);
      }
      .name,
      p {
        margin: 0;
      }
      .name {
        font: 700 var(--_text-lg) / 1.25 var(--_font-display);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--_space-2);
      }
      label {
        flex: 1 0 100%;
        font-weight: 600;
      }
      input {
        flex: 1 1 14rem;
        max-inline-size: 32rem;
        box-sizing: border-box;
        min-inline-size: 0;
        min-block-size: var(--_tap);
        padding: 0 var(--_space-3);
        border: var(--_border) solid var(--_line-strong);
        border-radius: var(--_radius);
        background: var(--_raised);
        color: var(--_ink);
        font: inherit;
      }
      .error {
        color: var(--_danger-ink);
      }
      .error:empty {
        display: none;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    start: { type: String },
    join: { type: String },
    invite: { type: String },
    level: { type: Number },
    solo: { state: true },
    asking: { state: true },
    copied: { state: true },
    failed: { state: true }
  }

  /** Where a campaign is started here. */
  declare start: string | undefined
  /** What an invite's code goes on the end of, such as `/campaigns/join/`. */
  declare join: string | undefined
  /** The invite link of a campaign with one person in it: shown in place of the three ways on. */
  declare invite: string | undefined
  /** Its heading's level: 2 to 6. Defaults to 2. */
  declare level: number
  declare solo: boolean
  /** They are giving an invite link. */
  declare asking: boolean
  declare copied: boolean
  declare failed: string | undefined
  #timer: ReturnType<typeof setTimeout> | undefined

  constructor() {
    super()
    this.level = 2
    this.solo = false
    this.asking = false
    this.copied = false
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.solo = playsSolo()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    clearTimeout(this.#timer)
  }

  protected override render(): TemplateResult | typeof nothing {
    if (this.invite) return this.#invites(this.invite)
    if (this.solo) return nothing
    return html`<section part="section" aria-label="Find a campaign">
      ${heading(this.level, 'Find a campaign')}
      ${this.asking ? this.#asks() : this.#ways()}
    </section>`
  }

  #ways(): TemplateResult {
    return html`<div class="actions" part="actions">
      ${
        this.start
          ? html`<st-button variant="primary" href=${this.start}>Start a campaign</st-button>`
          : nothing
      }
      <st-button id="ask" @click=${() => void this.#ask()}>Open an invite link</st-button>
      <st-button variant="quiet" @click=${this.#alone}>I play solo</st-button>
    </div>`
  }

  #asks(): TemplateResult {
    return html`<form class="actions" part="form" @submit=${this.#open}>
        <label part="label" for="link">Invite link</label>
        <input part="input" id="link" autocomplete="off" aria-describedby="error"
          aria-invalid=${this.failed ? 'true' : nothing} />
        <st-button variant="primary" @click=${this.#open}>Open</st-button>
        <st-button variant="quiet" @click=${this.#back}>Cancel</st-button>
      </form>
      <p class="error" part="error" id="error" role="alert">${this.failed || nothing}</p>`
  }

  #invites(link: string): TemplateResult {
    return html`<section part="section" aria-label="Invite your players">
      ${heading(this.level, 'Invite your players')}
      <div class="actions" part="actions">
        <input part="input" id="invite" readonly .value=${link} aria-label="Invite link"
          @focus=${(event: FocusEvent) => (event.currentTarget as HTMLInputElement).select()} />
        <st-button variant="primary" @click=${() => void this.#copy(link)}
          >${this.copied ? 'Copied' : 'Copy'}</st-button
        >
      </div>
      <p class="error" part="error" role="alert">${this.failed || nothing}</p>
    </section>`
  }

  /** The button pressed goes, so the reader is put in what takes its place. */
  async #to(selector: string): Promise<void> {
    await this.updateComplete
    this.renderRoot.querySelector<HTMLElement>(selector)?.focus()
  }

  #ask(): Promise<void> {
    this.asking = true
    return this.#to('#link')
  }

  readonly #back = (): void => {
    this.asking = false
    this.failed = undefined
    void this.#to('#ask')
  }

  readonly #open = (event: Event): void => {
    event.preventDefault()
    const code = inviteCode(this.renderRoot.querySelector<HTMLInputElement>('#link')?.value ?? '')
    if (code === null) {
      this.failed = 'That isn’t an invite link.'
      void this.#to('#link')
      return
    }
    this.failed = undefined
    if (emit(this, 'st-join', { code }, true) && this.join) location.assign(`${this.join}${code}`)
  }

  readonly #alone = (): void => {
    try {
      localStorage.setItem(SOLO, '1')
    } catch {
      // Storage is off: they are asked again on their next visit.
    }
    this.solo = true
    emit(this, 'st-solo', undefined)
  }

  async #copy(link: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(link)
      this.failed = undefined
      this.copied = true
      clearTimeout(this.#timer)
      this.#timer = setTimeout(() => {
        this.copied = false
      }, COPIED_MS)
    } catch {
      this.failed = 'Copying is blocked here. Select the link and copy it.'
      void this.#to('#invite')
    }
  }
}

define('st-next-step', StNextStep)
