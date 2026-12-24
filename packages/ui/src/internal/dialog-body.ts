// The middle of the window <st-dialog> draws, between its head and its foot. The
// keyboard can scroll it: while there is more than fits, it is a stop for Tab.
// Another step (a new `heading` or `back`) starts at its top, and focus on a way
// back that has gone moves to the step's name. Not a public entry.
import type { ReactiveController } from 'lit'
import type { StDialog } from '../dialog'

export class DialogBody implements ReactiveController {
  readonly #host: StDialog
  #body: HTMLElement | undefined
  #sizes: ResizeObserver | undefined
  #step = ''
  #onBack = false

  constructor(host: StDialog) {
    this.#host = host
    host.addController(this)
  }

  hostUpdate(): void {
    this.#onBack = this.#host.shadowRoot?.activeElement?.matches('.back') ?? false
  }

  hostUpdated(): void {
    this.#watch()
    const { heading, back, shadowRoot } = this.#host
    const step = JSON.stringify([heading, back])
    if (step !== this.#step && this.#body !== undefined) this.#body.scrollTop = 0
    this.#step = step
    if (!this.#onBack || back) return
    const name = shadowRoot?.querySelector('h2')
    if (!name) return
    name.tabIndex = -1
    name.focus()
  }

  #watch(): void {
    const body = this.#host.shadowRoot?.querySelector<HTMLElement>('.body') ?? undefined
    if (body === this.#body) return
    this.hostDisconnected()
    this.#body = body
    if (body === undefined || typeof ResizeObserver === 'undefined') return
    // It grows with what it holds until it is full, so its own size says enough.
    this.#sizes = new ResizeObserver(() => {
      if (body.scrollHeight > body.clientHeight + 1) body.tabIndex = 0
      else body.removeAttribute('tabindex')
    })
    this.#sizes.observe(body)
  }

  hostConnected(): void {
    if (this.#host.isConnected && this.#body === undefined) this.#host.requestUpdate()
  }

  hostDisconnected(): void {
    this.#sizes?.disconnect()
    this.#body = undefined
  }
}
