// <st-link-dialog>: what a game site asks before a player's first campaign
// there: campaigns are kept on Kith.town, so link your account. It says what
// each side keeps and, to somebody signed in, what goes if they delete their
// Kith.town account. The
// same words on every site; the site adds its name and its game's nouns.
//
//   <st-link-dialog open site="Salvage.example"
//     keeps="Your account, your pilots and everything that happens in play."
//     returns="pilots go back to their owners’ hangars"></st-link-dialog>
//
// `tables`: the tables they run on Kith.town that no site has yet (the client's
// `tablesToLink`), offered so the campaign can be one of them. Already linked,
// there is only that to ask: `linked` leaves the rest out, and a site with no
// tables to offer need not open it.
//
// `existing`: a campaign the site already keeps, made before it was on Kith.town, to be put there.
// It says what the campaign gets, and asks for no table.
//
// `away`: Kith.town isn't answering. No campaign starts without it, so it says to
// wait and its button fires `st-retry` instead: the site asks Kith.town again and
// takes `away` off once it answers. The site's server refuses one meanwhile too.
//
// Pressing its button fires `st-link`, with the table they picked or null for a
// new one (`detail.campaignId`), and leaves it open: the site records the link (`busy` meanwhile, `error` if it could not), closes it and carries on to
// the new campaign. Cancel, Escape and × close it and fire `st-cancel`,
// except while `busy`: the link may already be made, so it waits for the answer.
// `signed-out` asks them to sign in instead; the site sends them there.
//
// Parts, for the site's own look: dialog, header, heading, body, actions,
// lead, table, keeps, side, side-heading, deletion, error, cancel, link.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import { KITHTOWN_STAMP_MARK, KITHTOWN_STAMP_MARK_VIEWBOX } from '../internal/kithtown-stamp-art'
import { StElement, define, emit } from '../internal/element'
import { tokens } from '../internal/styles'
import '../button'
import type { StDialog } from '../dialog'
import '../dialog'
import type { StSelect } from '../select'
import '../select'

/** A table they run on Kith.town, as `tablesToLink` answers it. */
export interface LinkTable {
  readonly campaignId: string
  readonly name: string
}

/** What `st-link` carries: the table they picked, or null for a new one. */
export interface LinkChoice {
  readonly campaignId: string | null
}

export class StLinkDialog extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: contents;
      }
      st-dialog {
        --_width: 40rem;
      }
      .all {
        display: grid;
        gap: var(--_space-4);
      }
      p,
      h3 {
        margin: 0;
      }
      h3 {
        display: flex;
        align-items: center;
        gap: var(--_space-2);
        margin-block-end: var(--_space-1);
        font: 700 var(--_text-md) / 1.25 var(--_font-display);
      }
      svg {
        flex: none;
        inline-size: 1.25em;
        block-size: 1.25em;
        fill: currentColor;
      }
      .keeps {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
        gap: var(--_space-4);
      }
      .deletion {
        padding: var(--_space-3) var(--_space-4);
        border-radius: var(--_radius);
        background: var(--_sunken);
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
    open: { type: Boolean, reflect: true },
    site: { type: String },
    keeps: { type: String },
    returns: { type: String },
    signedOut: { type: Boolean, attribute: 'signed-out' },
    linked: { type: Boolean },
    existing: { type: Boolean },
    away: { type: Boolean },
    tables: { type: Array },
    picked: { state: true },
    busy: { type: Boolean },
    error: { type: String }
  }

  declare open: boolean
  /** The site's name, as its players read it. */
  declare site: string
  /** What stays on the site: "Your account, your characters and …", a whole sentence. */
  declare keeps: string
  /** Where characters go when a campaign goes: "characters go back to their owners’ Builders". */
  declare returns: string
  /** Nobody is signed in: the button signs them in, which links them. */
  declare signedOut: boolean
  /** Their account is linked already: only which table is asked. */
  declare linked: boolean
  /** The campaign is on the site already: it goes on Kith.town as it is. */
  declare existing: boolean
  /** Kith.town isn't answering: nothing can be started until it does. */
  declare away: boolean
  /** The tables they run on Kith.town that this campaign could be. */
  declare tables: readonly LinkTable[]
  /** The picked table's id; empty for a new one. */
  declare picked: string
  /** The link is being recorded. */
  declare busy: boolean
  /** Why it could not be, for the player. */
  declare error: string | undefined

  constructor() {
    super()
    this.open = false
    this.site = ''
    this.keeps = ''
    this.returns = ''
    this.signedOut = false
    this.linked = false
    this.existing = false
    this.away = false
    this.tables = []
    this.picked = ''
    this.busy = false
  }

  #cancel(): void {
    if (!this.open || this.busy) return
    this.open = false
    emit(this, 'st-cancel', null)
  }

  #link(): void {
    if (!this.open || this.busy) return
    if (this.away) {
      emit(this, 'st-retry', null)
      return
    }
    const table = this.#offered.find(({ campaignId }) => campaignId === this.picked)
    emit<LinkChoice>(this, 'st-link', { campaignId: table?.campaignId ?? null })
  }

  /** Signed out or with Kith.town away, nobody's tables are known; one already made is its own. */
  get #offered(): readonly LinkTable[] {
    return this.signedOut || this.away || this.existing ? [] : (this.tables ?? [])
  }

  // Opened afresh, last time's pick is forgotten.
  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open) this.picked = ''
  }

  // The inner dialog closes itself, which the binding doesn't see: open it again
  // if this one is still open (busy, or the site opened it again).
  protected override updated(): void {
    const dialog = this.renderRoot.querySelector<StDialog>('st-dialog')
    if (dialog !== null) dialog.open = this.open
  }

  #words(): { heading: string; lead: string; action: string } {
    if (this.away)
      return {
        heading: 'Kith.town isn’t answering',
        lead: this.existing
          ? 'Kith.town is down, so this campaign can’t be linked right now. Nothing else here changes.'
          : 'Kith.town is down, so you can’t start a campaign right now. Your other campaigns still work.',
        action: 'Try again'
      }
    if (this.existing)
      return {
        heading: 'Link this campaign to Kith.town',
        lead: 'It gets a wiki, lines and veils everybody can add to, and a schedule with date polls and reminders. Its players and everything in it stay as they are.',
        action: this.signedOut ? 'Sign in' : 'Link it'
      }
    if (this.signedOut)
      return {
        heading: 'Sign in to start a campaign',
        lead: 'You need a Kith.town account to start a campaign. Sign in or create one.',
        action: 'Sign in'
      }
    if (this.linked)
      return {
        heading: 'Start a campaign',
        lead: 'Make a new campaign on Kith.town to go with this one, or link it to one you already run there.',
        action: 'Start the campaign'
      }
    return {
      heading: 'Link to Kith.town',
      lead: 'You need a Kith.town account linked to start a campaign. You only do this once.',
      action: 'Link and start a campaign'
    }
  }

  protected override render(): TemplateResult {
    const { heading, lead, action } = this.#words()
    return html`<st-dialog
      .open=${this.open}
      heading=${heading}
      exportparts="dialog, header, heading, body, actions"
      @st-close=${(event: Event) => {
        event.stopPropagation()
        this.#cancel()
        this.requestUpdate()
      }}
    >
      <div class="all">
        <p part="lead">${lead}</p>
        ${this.#offered.length === 0 ? nothing : this.#tablePicker()}
        ${this.away || (this.linked && !this.signedOut) ? nothing : this.#terms()}
        <p class="error" part="error" role="alert">${this.error || nothing}</p>
      </div>
      <st-button slot="actions" part="cancel" ?disabled=${this.busy} @click=${() => this.#cancel()}>Cancel</st-button>
      <st-button
        slot="actions"
        part="link"
        variant="primary"
        ?busy=${this.busy}
        @click=${() => this.#link()}
        >${action}</st-button
      >
    </st-dialog>`
  }

  #tablePicker(): TemplateResult {
    return html`<st-select
      part="table"
      label="Its campaign on Kith.town"
      .options=${[
        { value: '', label: 'Make a new one' },
        ...this.#offered.map(({ campaignId, name }) => ({ value: campaignId, label: name }))
      ]}
      .value=${this.picked}
      ?disabled=${this.busy}
      @change=${(event: Event) => {
        this.picked = (event.currentTarget as StSelect).value
      }}
    ></st-select>`
  }

  /** What each side keeps, and what deleting the account takes. */
  #terms(): TemplateResult {
    return html`<div class="keeps" part="keeps">
          <section part="side">
            <h3 part="side-heading">
              <svg viewBox=${KITHTOWN_STAMP_MARK_VIEWBOX} aria-hidden="true">
                <path d=${KITHTOWN_STAMP_MARK}></path></svg
              >Kith.town keeps
            </h3>
            <p>Your campaigns: their names, who’s in them, invites, the schedule and recaps.</p>
          </section>
          <section part="side">
            <h3 part="side-heading">${this.site} keeps</h3>
            <p>${this.keeps}</p>
          </section>
        </div>
        ${this.signedOut ? nothing : this.#deletion()}`
  }

  /** Nobody can act on it before they have an account, so signed out it isn't said. */
  #deletion(): TemplateResult {
    return html`<section class="deletion" part="deletion">
          <h3 part="side-heading">If you deactivate your Kith.town account</h3>
          <p>
            Campaigns only you run disappear from ${this.site} too. ${sentence(this.returns)}Sign in to Kith.town again to bring them back.
          </p>
        </section>`
  }
}

/** The site's own clause as a sentence, or nothing where it gave none. */
const sentence = (clause: string): string =>
  clause ? `${clause.charAt(0).toUpperCase()}${clause.slice(1)}. ` : ''

define('st-link-dialog', StLinkDialog)
