// A row of tabs too long for its place fades at the end that has more, so the
// next one is seen to be there, and brings the picked one into view. Not a
// public entry.
import type { ReactiveController, ReactiveControllerHost } from 'lit'

export class RowFade implements ReactiveController {
  readonly #host: ReactiveControllerHost & HTMLElement
  #row: HTMLElement | undefined
  #sizes: ResizeObserver | undefined

  constructor(host: ReactiveControllerHost & HTMLElement) {
    this.#host = host
    host.addController(this)
  }

  hostUpdated(): void {
    const row = this.#host.shadowRoot?.querySelector<HTMLElement>('[role="tablist"]') ?? undefined
    if (row !== this.#row) {
      this.hostDisconnected()
      this.#row = row
      if (row === undefined || typeof ResizeObserver === 'undefined') return
      row.addEventListener('scroll', this.#mark, { passive: true })
      this.#sizes = new ResizeObserver(this.#mark)
      this.#sizes.observe(row)
    }
    this.#mark()
  }

  hostConnected(): void {
    if (this.#host.isConnected && this.#row === undefined) this.#host.requestUpdate()
  }

  hostDisconnected(): void {
    this.#row?.removeEventListener('scroll', this.#mark)
    this.#sizes?.disconnect()
    this.#row = undefined
  }

  readonly #mark = (): void => {
    const row = this.#row
    if (row === undefined) return
    const room = row.scrollWidth - row.clientWidth
    const at = Math.abs(row.scrollLeft)
    row.toggleAttribute('data-more-before', at > 1)
    row.toggleAttribute('data-more-after', room - at > 1)
  }

  /** Brings `tab` into the row's view, moving the row and never the page. */
  show(tab: HTMLElement | null | undefined): void {
    const row = this.#row
    if (row === undefined || !tab || row.scrollWidth <= row.clientWidth) return
    const box = row.getBoundingClientRect()
    const own = tab.getBoundingClientRect()
    if (own.left < box.left + FADE) row.scrollLeft -= box.left + FADE - own.left
    else if (own.right > box.right - FADE) row.scrollLeft += own.right - box.right + FADE
  }
}

/** How wide the fade is, in pixels (`tabs.ts` draws it). */
const FADE = 32
