// <st-backup-tools>: Import and Export all for a list a player keeps in this
// browser (characters, campaigns), beside the list's title. It reads the file
// a player picks and says what happened; the site turns the file into
// entries and writes the export (`@kithtown/worker/backup` has the format).
//
//   tools.importer = text => addFromFile(text)   // returns what was added, in words
//   tools.addEventListener('st-export', () => download(...))
//
// An importer that cannot use a file throws an error named `ImportError`
// (as `@kithtown/worker/backup`'s), whose message the player reads. Anything
// else it throws is a fault: the player reads `failed`, and the element fires
// `st-import-error` with the error, for the site's error reports. The status
// line is always there, so a screen reader hears it: empty and out of the
// layout until the first import.
//
// Export all shows only while `count` is above zero. A site that keeps its
// own buttons puts them in the `import` and `export` slots (a <button>, or an
// <st-button native> around one): the element wires them up as its own and
// hides the export slot while the count is zero. Its own buttons are
// `::part(import)` and `::part(export)`; the row and the status line are
// `::part(tools)` and `::part(status)`
// (`::part(status bad)` when the import failed). Set `display: contents` on
// the element to lay its pieces out in the row around it.
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define, emit } from './internal/element'
import { control, tokens } from './internal/styles'

export type StImportErrorEvent = CustomEvent<{ readonly error: unknown }>

/** Turns a file's text into entries and says what was added; throws an `ImportError` when it cannot. */
export type BackupImporter = (text: string) => string | Promise<string>

export class StBackupTools extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    control,
    css`
      :host {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--_space-2);
      }
      [part='tools'] {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--_space-2);
      }
      :host(:not([large])) .control {
        min-block-size: calc(var(--_tap) - 12px);
        padding: 0 var(--_space-3);
        font-size: var(--_text-sm);
      }
      [part~='status'] {
        font-size: var(--_text-sm);
        color: var(--_ink-muted);
      }
      [part~='bad'] {
        color: var(--_danger-ink);
      }
      input,
      slot[hidden] {
        display: none;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    noun: { type: String },
    count: { type: Number },
    large: { type: Boolean, reflect: true },
    failed: { type: String },
    importer: { attribute: false },
    said: { state: true }
  }

  /** What the list holds, plural and lower case: "characters". */
  declare noun: string
  /** How many entries the list holds; Export all shows above zero. */
  declare count: number
  /** A full-size "Import a file" among other buttons (an empty list's), not a small one beside a title. */
  declare large: boolean
  /** What the player reads when the import fails for a reason the importer did not give. */
  declare failed: string
  /** Turns a file's text into entries; see the top of this file. */
  declare importer: BackupImporter | undefined
  declare said: { readonly text: string; readonly bad: boolean } | undefined

  constructor() {
    super()
    // The site's own buttons, in the import and export slots.
    this.addEventListener('click', event => {
      const path = event.composedPath()
      const slotted = path.find(
        (node): node is Element => node instanceof Element && node.parentElement === this
      )
      if (slotted === undefined) return
      // A disabled button (or one marked so) does nothing.
      const off = path
        .slice(0, path.indexOf(slotted) + 1)
        .some(
          node =>
            node instanceof Element &&
            (node.hasAttribute('disabled') || node.getAttribute('aria-disabled') === 'true')
        )
      if (off) return
      const slot = slotted.getAttribute('slot')
      if (slot === 'import') this.pick()
      else if (slot === 'export') emit(this, 'st-export', null)
    })
    this.noun = 'entries'
    this.count = 0
    this.large = false
    this.failed = 'This file could not be imported.'
  }

  /** Asks for a JSON file and imports it, as pressing Import does. */
  pick(): void {
    const input = this.renderRoot.querySelector('input')
    if (input === null) return
    input.value = ''
    input.click()
  }

  #pick = 0

  async #picked(event: Event): Promise<void> {
    const file = (event.target as HTMLInputElement).files?.[0]
    if (file === undefined) return
    // Only the latest pick's outcome is said.
    this.#pick += 1
    const pick = this.#pick
    try {
      const text = await file.text()
      const importer = this.importer
      if (importer === undefined) throw new Error('st-backup-tools has no importer')
      const said = await importer(text)
      if (pick === this.#pick) this.said = { text: said, bad: false }
    } catch (error) {
      const expected = error instanceof Error && error.name === 'ImportError'
      // A fault is reported even when a later pick has taken the status line.
      if (!expected) emit(this, 'st-import-error', { error })
      if (pick !== this.#pick) return
      this.said = { text: expected ? error.message : this.failed, bad: true }
    }
  }

  protected override render(): TemplateResult {
    return html`<span part="tools">
        <slot name="import"><button
          type="button"
          class="control"
          part="import"
          title=${`Add ${this.noun} from a JSON file`}
          @click=${() => this.pick()}
        >${this.large ? 'Import a file' : 'Import'}</button></slot>
        <slot name="export" ?hidden=${!(this.count > 0)}><button
          type="button"
          class="control"
          part="export"
          title=${`Save every one of these ${this.noun} to a JSON file`}
          @click=${() => emit(this, 'st-export', null)}
        >Export all</button></slot>
        <input type="file" accept="application/json,.json" @change=${this.#picked} />
      </span><span
        part=${this.said?.bad === true ? 'status bad' : 'status'}
        class=${this.said === undefined ? 'visually-hidden' : ''}
        role="status"
      >${this.said?.text ?? ''}</span>`
  }
}

define('st-backup-tools', StBackupTools)
