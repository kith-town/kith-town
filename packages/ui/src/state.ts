// <st-state>: what a page or panel shows instead of content: nothing yet,
// still loading, not found, offline, failed to load, or sign-in unavailable. Each kind has
// plain default words; set `heading` and `message` (or the default slot) for
// the site's own, and put buttons or links in the `actions` slot. An empty
// `heading` draws none, for a site that titles the state itself (a page band
// over it); with an empty `message` too, the element is just its slots.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, hasSlotted, watchChildren } from './internal/element'
import { tokens } from './internal/styles'

export type StateKind =
  'empty' | 'loading' | 'not-found' | 'offline' | 'error' | 'sign-in-unavailable'

/** The default heading and message for each kind. Sites may override both. */
export const STATE_COPY: Readonly<
  Record<StateKind, { readonly heading: string; readonly message: string }>
> = {
  empty: {
    heading: 'Nothing here yet',
    message: 'When there is something to show, it will appear here.'
  },
  loading: { heading: 'Loading', message: '' },
  'not-found': { heading: 'Page not found', message: 'This page does not exist, or it has moved.' },
  offline: {
    heading: 'You are offline',
    message: 'Pages you have opened before still work. Reconnect to load this one.'
  },
  // For something that would not load: put "Try again" in `actions`.
  error: { heading: 'This didn’t load', message: 'Something went wrong. Try again in a moment.' },
  'sign-in-unavailable': {
    heading: 'Sign-in is unavailable',
    message: 'Signing in is not working right now. Everything else on the site still works.'
  }
}

export class StState extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: grid;
        justify-items: center;
        gap: var(--_space-2);
        padding: var(--_space-6) var(--_space-4);
        text-align: center;
        color: var(--_ink-muted);
      }
      :host([compact]) {
        padding: var(--_space-4);
      }
      /* One line and its button, at the start: an empty section, not an empty page. */
      :host([line]) {
        justify-items: start;
        padding: var(--_space-2) 0;
        text-align: start;
      }
      :host([line]) .status {
        justify-items: start;
        gap: 0;
      }
      :host([line]) h2 {
        font: 600 var(--_text-md) / 1.4 var(--_font-body);
      }
      :host([line]) .actions {
        justify-content: flex-start;
      }
      :host([line]) .spinner {
        display: none;
      }
      .status {
        display: grid;
        justify-items: center;
        gap: var(--_space-2);
      }
      h2 {
        margin: 0;
        font: 700 var(--_text-lg) / 1.25 var(--_font-display);
        color: var(--_ink);
      }
      p {
        margin: 0;
        max-inline-size: 36rem;
      }
      .spinner {
        inline-size: 2rem;
        block-size: 2rem;
        border: 3px solid var(--_line);
        border-block-start-color: var(--_brand);
        border-radius: 50%;
        animation: spin 800ms linear infinite;
      }
      .hidden {
        position: absolute;
        inline-size: 1px;
        block-size: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
      .actions[hidden] {
        display: none;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: var(--_space-2);
        margin-block-start: var(--_space-2);
      }
      @keyframes spin {
        to {
          transform: rotate(1turn);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .spinner {
          animation-duration: 3s;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    kind: { type: String, reflect: true },
    heading: { type: String },
    message: { type: String },
    compact: { type: Boolean, reflect: true },
    line: { type: Boolean, reflect: true },
    hasActions: { state: true }
  }

  declare kind: StateKind
  declare heading: string | undefined
  declare message: string | undefined
  /** Less padding, for a state inside a panel rather than a page. */
  declare compact: boolean
  /** A line at the start of its section, for one that is empty in a full page. */
  declare line: boolean
  declare hasActions: boolean

  constructor() {
    super()
    this.kind = 'empty'
    this.compact = false
    this.line = false
    // Shown until the client finds no actions, so server-rendered actions show.
    this.hasActions = true
  }

  #stop: (() => void) | undefined

  override connectedCallback(): void {
    super.connectedCallback()
    this.#stop = watchChildren(this, () => {
      this.hasActions = hasSlotted(this, 'actions')
    })
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#stop?.()
  }

  protected override render(): TemplateResult {
    const copy = STATE_COPY[this.kind] ?? STATE_COPY.empty
    const heading = this.heading ?? copy.heading
    const message = this.message ?? copy.message
    const loading = this.kind === 'loading'
    const status =
      loading || heading || message
        ? html`<div
            role=${loading || this.kind === 'error' ? 'status' : nothing}
            aria-live=${loading ? 'polite' : nothing}
            class="status"
          >
            ${loading ? html`<span class="spinner" part="spinner" aria-hidden="true"></span>` : nothing}
            ${
              heading
                ? html`<h2 part="heading">${heading}</h2>`
                : loading && !message
                  ? html`<span class="hidden">${copy.heading}</span>`
                  : nothing
            }
            ${message ? html`<p part="message">${message}</p>` : nothing}
          </div>`
        : nothing
    return html`${status}
      <slot></slot>
      <div class="actions" part="actions" ?hidden=${!this.hasActions}>
        <slot name="actions"></slot>
      </div>`
  }
}

define('st-state', StState)
