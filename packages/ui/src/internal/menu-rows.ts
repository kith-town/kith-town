// The menu-button pattern around a site's own trigger and rows: what the
// `native` modes of <st-menu> and <st-account-menu> share. The site writes a
// button in the `trigger` slot and rows with a `menuitem` role; this runs the
// ARIA, the keys, typeahead, the highlight and closing. The element draws the
// `role=menu` panel and says how it opens. Not a public entry.
const ROWS = '[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]'

export interface MenuHost {
  /** The `role=menu` element in the shadow root. */
  panel(): HTMLElement | null
  isOpen(): boolean
  /** Opens or closes it, firing `st-toggle` when that changes it. */
  set(open: boolean): void
  /** Resolves once the panel has drawn as it now is. */
  drawn(): Promise<unknown>
}

export class MenuRows {
  /** Typed letters, for typeahead, and when they lapse. */
  #typed = ''
  #typedAt = 0

  constructor(
    private readonly host: HTMLElement,
    private readonly menu: MenuHost
  ) {}

  /** The site's trigger: the first slotted element, or the button inside it. */
  get trigger(): HTMLElement | undefined {
    const first = this.host.querySelector<HTMLElement>(':scope > [slot="trigger"]')
    if (first === null) return undefined
    return first.matches('button, [role="button"]')
      ? first
      : (first.querySelector<HTMLElement>('button, [role="button"]') ?? first)
  }

  /** The site's rows, in order, without the hidden ones. */
  get rows(): HTMLElement[] {
    return [...this.host.querySelectorAll<HTMLElement>(ROWS)].filter(
      row =>
        row.closest(this.host.localName) === this.host &&
        row.closest('[slot="trigger"]') === null &&
        row.slot === '' &&
        !row.hidden
    )
  }

  get #highlighted(): HTMLElement | undefined {
    return this.rows.find(row => row.hasAttribute('data-highlighted'))
  }

  wireTrigger(): void {
    const trigger = this.trigger
    if (trigger === undefined) return
    trigger.setAttribute('aria-haspopup', 'menu')
    trigger.setAttribute('aria-expanded', String(this.menu.isOpen()))
  }

  highlight(row: HTMLElement | undefined): void {
    for (const each of this.rows) {
      each.toggleAttribute('data-highlighted', each === row)
      // Reached by the arrows only: Tab leaves the menu rather than walking its rows.
      each.tabIndex = -1
    }
    row?.focus()
  }

  /** Opens it, then highlights the first or last row, or focuses the panel. */
  async openOn(where: 'first' | 'last' | 'panel'): Promise<void> {
    this.menu.set(true)
    await this.menu.drawn()
    // Closed again meanwhile: nothing to highlight.
    if (!this.menu.isOpen()) return
    const rows = this.rows
    if (where === 'panel') this.menu.panel()?.focus()
    else this.highlight(where === 'first' ? rows[0] : rows.at(-1))
  }

  close(focusTrigger: boolean): void {
    this.menu.set(false)
    if (focusTrigger) this.trigger?.focus()
  }

  /** Whether an event came from the trigger. */
  #onTrigger(event: Event): boolean {
    const trigger = this.trigger
    return trigger !== undefined && event.composedPath().includes(trigger)
  }

  /** A click on the trigger opens it on the panel, or closes it. */
  clicked(event: Event): void {
    if (!this.#onTrigger(event)) return
    if (this.menu.isOpen()) this.close(true)
    else void this.openOn('panel')
  }

  /**
   * A click, on its way down to a row: a disabled row's own click never runs,
   * and any other closes the menu once its own click has done its work (even a
   * click that stops there).
   */
  picked(event: Event): void {
    const row = this.rows.find(each => event.composedPath().includes(each))
    if (row === undefined) return
    if (row.getAttribute('aria-disabled') === 'true') {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    // A row clicked from code while the menu is shut closes nothing.
    if (!this.menu.isOpen()) return
    // Before the row's own handler runs, so a dialog it opens finds the button to come back to.
    this.trigger?.focus()
    // After the whole dispatch (a microtask would run between a trusted
    // click's listeners, before the row's own).
    setTimeout(() => {
      // Focus goes back to the trigger unless the row's work moved it elsewhere.
      const active = document.activeElement
      const kept = active === null || active === document.body || this.host.contains(active)
      // Its own work may have closed it already, or opened it again.
      if (this.menu.isOpen()) this.close(kept)
      else if (kept) this.trigger?.focus()
    }, 0)
  }

  /** A button clicks on Space's keyup; the keydown already opened the menu. */
  keyup(event: KeyboardEvent): void {
    if (event.key === ' ' && this.#onTrigger(event)) event.preventDefault()
  }

  keydown(event: KeyboardEvent): void {
    const onTrigger = this.#onTrigger(event)
    if (onTrigger && !this.menu.isOpen()) {
      // The held key that just chose a row does not open it again, nor click the trigger.
      if (event.repeat) {
        if (event.key === 'Enter' || event.key === ' ') event.preventDefault()
        return
      }
      const where =
        event.key === 'ArrowUp'
          ? 'last'
          : event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' '
            ? 'first'
            : undefined
      if (where === undefined) return
      event.preventDefault()
      void this.openOn(where)
      return
    }
    if (!this.menu.isOpen()) return
    if (onTrigger && (event.key === 'Enter' || event.key === ' ')) {
      // Its own click is held back (keydown, and Space's keyup): close here.
      event.preventDefault()
      this.close(false)
      return
    }
    if (event.key === 'Escape') {
      // So a dialog around it stays open.
      event.preventDefault()
      event.stopPropagation()
      this.close(true)
      return
    }
    if (event.key === 'Tab') {
      // From the trigger, so Tab moves on past the menu, not from a hidden row.
      this.close(true)
      return
    }
    const rows = this.rows
    if (rows.length === 0) return
    const current = this.#highlighted
    const at = current === undefined ? -1 : rows.indexOf(current)
    const move: Record<string, HTMLElement | undefined> = {
      ArrowDown: rows[(at + 1) % rows.length],
      ArrowUp: rows[at <= 0 ? rows.length - 1 : at - 1],
      Home: rows[0],
      End: rows.at(-1)
    }
    if (event.key in move) {
      event.preventDefault()
      this.highlight(move[event.key])
      return
    }
    if ((event.key === 'Enter' || event.key === ' ') && current !== undefined && !onTrigger) {
      event.preventDefault()
      // A held key that opened the menu does not go on to choose its first row.
      if (!event.repeat && current.getAttribute('aria-disabled') !== 'true') current.click()
      return
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey)
      this.#type(event, rows, at)
  }

  #type(event: KeyboardEvent, rows: HTMLElement[], at: number): void {
    const now = Date.now()
    this.#typed = (now - this.#typedAt > 500 ? '' : this.#typed) + event.key.toLowerCase()
    this.#typedAt = now
    // One letter pressed again and again cycles through the rows it starts.
    const same = [...this.#typed].every(letter => letter === this.#typed[0])
    const word = (same ? (this.#typed[0] ?? '') : this.#typed).trimStart()
    if (word === '') {
      // A space alone: never the page's scroll, never a row.
      event.preventDefault()
      return
    }
    // From the row after the highlighted one (on a new letter), or the top.
    const from = at < 0 ? 0 : at + (word.length === 1 ? 1 : 0)
    const ordered = [...rows.slice(from), ...rows.slice(0, from)]
    const found = ordered.find(each =>
      (each.textContent ?? '').trim().toLowerCase().startsWith(word)
    )
    // Space never scrolls the page behind an open menu.
    if (found !== undefined || event.key === ' ') event.preventDefault()
    if (found !== undefined) this.highlight(found)
  }

  /** The row under the pointer is the one highlighted. */
  readonly pointermove = (event: PointerEvent): void => {
    if (!this.menu.isOpen()) return
    const row = this.rows.find(each => event.composedPath().includes(each))
    if (row !== undefined && row !== this.#highlighted) this.highlight(row)
  }

  readonly pointerleave = (): void => {
    if (!this.menu.isOpen() || this.#highlighted === undefined) return
    this.highlight(undefined)
    this.menu.panel()?.focus()
  }
}
