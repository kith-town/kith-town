// <st-share>: who can see one thing a player shares (a character sheet, a
// pattern), and its link while it has one. The answers are the core's
// visibility model (`Visibility` in @kithtown/core: `private`, `game`,
// `link`); the site lists the ones the thing can take, in its own words, as
// `choices`. While the answer is `link-value` (default `link`) and there is a
// `url`, that answer opens onto the link: the address, a Copy button and,
// beside them, whatever the site slots in (`qr`, `aside`).
//
//   <st-share value="link" url="https://duality.town/build/c/0a1b/"></st-share>
//   share.choices = [
//     { value: 'private', label: 'Only me', description: 'Nobody else can open it' },
//     { value: 'link', label: 'Anyone with the link' }
//   ]
//
// A press fires `st-change` with `{ value }`, which is cancelable: a page that
// saves first calls preventDefault(), the answer goes back, and the page sets
// `value` once the save lands. Left alone, the pressed answer stays, so a
// page can show it while its write is in flight and set `value` after.
// A React page that holds the answer in its own state cancels every
// `st-change` and passes `value` from that state: the wrappers write `value`
// only when it changes, so a value the element moved itself is not put back.
// Copy writes `url` with `navigator.clipboard` (or the `writeText` property)
// and says so for two seconds; when the browser refuses, it says to copy by
// hand. Words are attributes, in English by default.
//
// Slots: default (under the answers: a picker, a hint), `qr` (left of the
// link, such as a QR code of it), `aside` (above the address, right of `qr`).
// Parts: group (the fieldset), legend, item (an answer, `display: contents`),
// choice (its row; also `checked` when chosen and `open` inside the frame),
// dot (its radio), label, description, frame (the open
// answer with its link, in place of item), link,
// url (the address), copy (the button), error.
import { css, html, nothing } from 'lit'
import { repeat } from 'lit/directives/repeat.js'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import {
  StElement,
  emit,
  define,
  hasSlotted,
  nextId,
  slotFilled,
  watchChildren
} from './internal/element'
import { control, tokens } from './internal/styles'

/** Who can see a shared thing: the core's model (`@kithtown/core`'s `Visibility`). */
export type ShareVisibility = 'private' | 'game' | 'link'

/** One answer as the element draws it. */
export interface ShareChoice {
  readonly value: ShareVisibility
  readonly label: string
  /** A line under it; for a disabled answer, why it can't be taken here. */
  readonly description?: string | undefined
  /** An answer the thing can't take where it stands: shown, not offered. */
  readonly disabled?: boolean | undefined
}

/** What `st-change` carries: the answer pressed. */
export type StShareChangeEvent = CustomEvent<{ readonly value: ShareVisibility }>

/** How long Copy says it copied. */
const COPIED_MS = 2000

export class StShare extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    control,
    css`
      :host {
        display: block;
        color: var(--_ink);
        font: var(--_text-md) / 1.4 var(--_font-body);
      }
      fieldset {
        display: flex;
        flex-direction: column;
        gap: var(--_space-2);
        min-inline-size: 0;
        margin: 0;
        padding: 0;
        border: 0;
      }
      legend {
        margin-block-end: var(--_space-2);
        padding: 0;
        font: 700 var(--_text-sm) / 1.3 var(--_font-display);
      }
      label {
        display: flex;
        align-items: flex-start;
        gap: var(--_space-2);
        min-block-size: var(--_tap);
        cursor: pointer;
      }
      input[type='radio'] {
        flex: none;
        inline-size: 1.25rem;
        block-size: 1.25rem;
        margin: 0.1em 0 0;
        accent-color: var(--_brand);
        cursor: inherit;
      }
      /* An answer that can't be taken still says why, so its words are muted, never faded. */
      input[type='radio']:disabled,
      input[type='radio']:disabled ~ .words {
        cursor: not-allowed;
      }
      .words {
        display: flex;
        flex-direction: column;
        gap: 0.1em;
        min-inline-size: 0;
      }
      [part='label'] {
        font-weight: 600;
      }
      [part='description'] {
        color: var(--_ink-muted);
        font-size: var(--_text-sm);
      }
      input[type='radio']:disabled ~ .words [part='label'] {
        color: var(--_ink-muted);
      }
      [part='item'] {
        display: contents;
      }
      [part='frame'] {
        display: flex;
        flex-direction: column;
        gap: var(--_space-3);
        padding: var(--_space-2);
        border: var(--_border) solid var(--_line-strong);
        border-radius: var(--_radius);
      }
      [part='link'] {
        display: flex;
        align-items: flex-start;
        gap: var(--_space-3);
      }
      .qr:not(.filled) {
        display: none;
      }
      .side {
        display: flex;
        flex: 1 1 0%;
        flex-direction: column;
        gap: var(--_space-2);
        min-inline-size: 0;
      }
      .row {
        display: flex;
        align-items: center;
        gap: var(--_space-2);
      }
      [part='url'] {
        flex: 1 1 0%;
        min-inline-size: 0;
        min-block-size: var(--_tap);
        padding: 0 var(--_space-2);
        border: var(--_border) solid var(--_line);
        border-radius: var(--_radius);
        background: var(--_sunken);
        color: var(--_ink-muted);
        font: var(--_text-sm) / 1.2 var(--_font-mono);
        text-overflow: ellipsis;
      }
      [part='copy'] {
        flex: none;
      }
      [part='error'] {
        margin: 0;
        color: var(--_danger-ink);
        font-size: var(--_text-sm);
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    value: { type: String, reflect: true },
    choices: { type: Array },
    url: { type: String },
    name: { type: String },
    disabled: { type: Boolean, reflect: true },
    linkValue: { type: String, attribute: 'link-value' },
    legend: { type: String },
    urlLabel: { type: String, attribute: 'url-label' },
    copyLabel: { type: String, attribute: 'copy-label' },
    copyText: { type: String, attribute: 'copy-text' },
    copiedText: { type: String, attribute: 'copied-text' },
    copyFailed: { type: String, attribute: 'copy-failed' },
    writeText: { attribute: false },
    copied: { state: true },
    failed: { state: true },
    slots: { type: String },
    hasQr: { state: true }
  }

  /** The current answer; empty while it is still loading (the answers are locked). */
  declare value: ShareVisibility | ''
  declare choices: readonly ShareChoice[]
  /** The link, shown while the answer is `linkValue`. */
  declare url: string | undefined
  /** The radios' group name; unique on the page. One is made up when left out. */
  declare name: string | undefined
  /** Every answer locked, as while a write is in flight. */
  declare disabled: boolean
  /** The answer that opens onto the link. */
  declare linkValue: ShareVisibility
  declare legend: string
  declare urlLabel: string
  declare copyLabel: string
  declare copyText: string
  declare copiedText: string
  declare copyFailed: string
  /** Writes the link to the clipboard; `navigator.clipboard.writeText` unless set (tests). */
  declare writeText: ((text: string) => Promise<void>) | undefined
  declare copied: boolean
  declare failed: boolean
  /** On a server-rendered page, the slots it fills; the Astro component sets it. */
  declare slots: string | undefined
  declare hasQr: boolean | undefined

  readonly #fallbackName = nextId('st-share')
  #timer: ReturnType<typeof setTimeout> | undefined
  #stop: (() => void) | undefined

  constructor() {
    super()
    this.value = ''
    this.choices = []
    this.disabled = false
    this.linkValue = 'link'
    this.legend = 'Who can see it'
    this.urlLabel = 'Its link'
    this.copyLabel = 'Copy the link'
    this.copyText = 'Copy'
    this.copiedText = 'Copied'
    this.copyFailed = 'Copying is blocked here: select the link and copy it.'
    this.copied = false
    this.failed = false
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.#stop = watchChildren(this, () => {
      this.hasQr = hasSlotted(this, 'qr')
    })
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#stop?.()
    clearTimeout(this.#timer)
  }

  protected override updated(): void {
    // The radios' live state follows `value`: the attribute alone is only
    // their default once the browser has moved them.
    for (const input of this.renderRoot.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
      input.checked = input.value === this.value
  }

  #choose(next: ShareVisibility, input: HTMLInputElement): void {
    if (next === this.value) return
    const before = this.value
    this.value = next
    // Its own name: a control slotted inside fires `change` that bubbles here too.
    const kept = emit(this, 'st-change', { value: next }, true)
    // Cancelled: back to the answer before, unless the listener set one.
    if (kept || this.value !== next) return
    this.value = before
    input.checked = false
  }

  async #copy(): Promise<void> {
    const url = this.url
    if (!url) return
    const write =
      this.writeText ??
      ((text: string): Promise<void> =>
        navigator.clipboard === undefined
          ? Promise.reject(new Error('no clipboard'))
          : navigator.clipboard.writeText(text))
    try {
      await write(url)
      this.failed = false
      this.copied = true
      clearTimeout(this.#timer)
      this.#timer = setTimeout(() => {
        this.copied = false
      }, COPIED_MS)
    } catch {
      this.copied = false
      this.failed = true
    }
  }

  #link(url: string): TemplateResult {
    return html`<div part="link">
      <div class=${slotFilled(this.hasQr, this.slots, 'qr') ? 'qr filled' : 'qr'}><slot name="qr"></slot></div>
      <div class="side">
        <slot name="aside"></slot>
        <div class="row">
          <input
            part="url"
            readonly
            value=${url}
            aria-label=${this.urlLabel}
            @focus=${(event: FocusEvent) => (event.currentTarget as HTMLInputElement).select()}
          />
          <button
            part="copy"
            class="control"
            type="button"
            aria-label=${this.copyLabel}
            @click=${() => void this.#copy()}
          >
            ${this.copied ? this.copiedText : this.copyText}
          </button>
        </div>
        <span class="visually-hidden" role="status">${this.copied ? this.copiedText : ''}</span>
        ${this.failed ? html`<p part="error" role="alert">${this.copyFailed}</p>` : nothing}
      </div>
    </div>`
  }

  #choice(choice: ShareChoice, name: string, open: boolean): TemplateResult {
    const id = `${name}-${choice.value}`
    const checked = this.value === choice.value
    // Extra part names, so a site can draw the chosen row, or the one inside
    // the open frame, its own way: `::part(choice checked)`, `::part(choice open)`.
    const part = `choice${checked ? ' checked' : ''}${open ? ' open' : ''}`
    return html`<label part=${part} for=${id}>
      <input
        part="dot"
        type="radio"
        id=${id}
        name=${name}
        .value=${choice.value}
        ?checked=${checked}
        ?disabled=${choice.disabled === true}
        aria-describedby=${choice.description ? `${id}-d` : nothing}
        @change=${(event: Event) => this.#choose(choice.value, event.currentTarget as HTMLInputElement)}
      />
      <span class="words"
        ><span part="label">${choice.label}</span>${
          choice.description
            ? html`<span part="description" id=${`${id}-d`}>${choice.description}</span>`
            : nothing
        }</span
      >
    </label>`
  }

  protected override render(): TemplateResult {
    const name = this.name || this.#fallbackName
    const url = this.url
    return html`<fieldset part="group" ?disabled=${this.disabled || this.value === ''}>
      <legend part="legend">${this.legend}</legend>
      ${repeat(
        this.choices,
        choice => choice.value,
        choice => {
          // One template whether open or not, so the pressed radio stays the
          // same node (and keeps focus) when its link opens under it.
          const open = choice.value === this.value && choice.value === this.linkValue && url
          return html`<div part=${open ? 'frame' : 'item'}>
            ${this.#choice(choice, name, Boolean(open))}${open ? this.#link(url) : nothing}
          </div>`
        }
      )}
      <slot></slot>
    </fieldset>`
  }
}

define('st-share', StShare)
