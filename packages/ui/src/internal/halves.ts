// The split view `st-sheet` and `st-campaign` share, on with `halves`: a side
// half that holds what you mark and what the thing is, and a light half that
// holds one page of it, with the pages in the header over the light half.
// Not a public entry.
//
//   | head  | pages   actions |      on a phone:  head, actions, side, pages, page
//   | side  | the page        |
//
// On a phone the pages come after the side half, so pressing one never changes
// something out of sight above it. Nothing here is a containing block for what
// is slotted, so a site's fixed buttons keep the window.
import { css } from 'lit'
import type { CSSResult, ReactiveController, ReactiveControllerHost } from 'lit'

/** Narrower than this, in rems, the element stacks its halves however wide the window is (a dialog, a side column). */
const BESIDE = 44

/** From 60rem of window the halves sit side by side: the one place it is written. */
export const halvesStyles: CSSResult = css`
  .halves {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  .halves > [part='head'],
  .halves > [part='pages'],
  .halves > [part='tabs'],
  .halves > [part='actions'],
  .halves > .light {
    min-inline-size: 0;
  }
  .halves > [part='actions'] {
    margin-block-start: var(--_space-2);
  }
  .halves > :is([part='pages'], [part='tabs']) {
    margin-block-start: var(--_space-3);
  }
  /* The side half has colours of its own. They are handed down as the role
     tokens, so the site's own parts and the kit's read right on either ground. */
  .side {
    --st-ground: var(--st-side-ground, #1b1f1a);
    --st-raised: var(--st-side-raised, #2a2f28);
    --st-sunken: var(--st-side-sunken, #11140f);
    --st-line: var(--st-side-line, #4c5348);
    --st-line-strong: var(--st-side-line-strong, #8d9486);
    --st-ink: var(--st-side-ink, #fbfbf8);
    --st-ink-muted: var(--st-side-ink-muted, #d3d7cd);
    --st-ink-subtle: var(--st-side-ink-subtle, #b3b9ac);
    --st-focus: var(--st-side-focus, var(--st-side-ink, #fbfbf8));
    --st-brand: var(--st-side-brand, #a9d3ba);
    --st-on-brand: var(--st-side-on-brand, #1b1f1a);
    --st-accent: var(--st-side-accent, #f5a896);
    --st-danger: var(--st-side-danger, #f5a8a1);
    --st-on-danger: var(--st-side-on-danger, #1b1f1a);
    --st-success: var(--st-side-success, #97d3ac);
    --st-warning: var(--st-side-warning, #e6c06a);
    color-scheme: var(--st-side-scheme, dark);
    /* A block, or its one sticky child would have no room to stick in. */
    display: block;
    min-inline-size: 0;
    margin-block-start: var(--_space-3);
    padding: var(--st-side-padding, var(--_space-5));
    background: var(--st-ground);
    color: var(--st-ink);
  }
  .halves .stay {
    margin-block-start: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--_space-4);
  }
  @media (min-width: 60rem) {
    :host(:not([stacked])) .halves {
      grid-template-columns: var(--st-side, 22rem) minmax(0, 1fr) fit-content(40%);
      grid-template-rows: auto 1fr;
    }
    /* Nothing to mark: the name takes what it needs, and the page the whole width. */
    :host(:not([stacked])) .halves:not(.has-side) {
      grid-template-columns: fit-content(50%) minmax(0, 1fr) fit-content(40%);
    }
    /* The name keeps to the side half's width, so the pages always start where
       the light half does, whatever the name. */
    :host(:not([stacked])) .halves > [part='head'] {
      grid-area: 1 / 1;
      align-self: end;
      padding-block-end: var(--_space-3);
    }
    :host(:not([stacked])) .halves > :is([part='pages'], [part='tabs']) {
      grid-area: 1 / 2;
      align-self: end;
      margin-block-start: 0;
      padding-inline-start: var(--_space-5);
    }
    :host(:not([stacked])) .halves > [part='actions'] {
      grid-area: 1 / 3;
      align-self: end;
      margin-block-start: 0;
      padding-inline-start: var(--_space-4);
    }
    :host(:not([stacked])) .halves > .side {
      grid-area: 2 / 1;
      margin-block-start: 0;
    }
    :host(:not([stacked])) .halves > .light {
      grid-area: 2 / 2 / auto / -1;
      padding-inline-start: var(--_space-5);
    }
    :host(:not([stacked])) .halves:not(.has-side) > .light {
      grid-column: 1 / -1;
      padding-inline-start: 0;
    }
    /* In view the whole way down. One taller than the window stops by its foot
       instead of its head, so all of it can be read, and clear of the stop
       sign, which floats in that corner of a campaign's pages. */
    :host(:not([stacked])) .stay {
      position: sticky;
      inset-block-start: min(
        var(--st-side-top, var(--_space-5)),
        calc(100dvh - var(--_tall, 0px) - var(--st-side-foot, 5.5rem))
      );
    }
  }
  @media print {
    /* Paper: ink on white, with or without backgrounds printed. */
    .side {
      --st-ground: #ffffff;
      --st-raised: #ffffff;
      --st-sunken: #ffffff;
      --st-line: #8a8a8a;
      --st-line-strong: #555555;
      --st-ink: #000000;
      --st-ink-muted: #333333;
      --st-ink-subtle: #444444;
      --st-brand: #000000;
      --st-on-brand: #ffffff;
      --st-accent: #000000;
      --st-danger: #8c1d18;
      --st-on-danger: #ffffff;
      --st-success: #1e5c38;
      --st-warning: #6b4a00;
      color-scheme: light;
      background: none;
      padding-inline: 0;
    }
    .stay {
      position: static;
    }
  }
`

/**
 * Measures what the styles can't: `--_tall`, the side half's own height, so one
 * taller than the window can stick by its foot, and `stacked`, on the element,
 * where it is too narrow for two halves whatever the window. An attribute, not
 * a container query: that would make the element a containing block for the
 * fixed buttons slotted in it.
 */
export class SideHeight implements ReactiveController {
  readonly #host: ReactiveControllerHost & HTMLElement
  #sizes: ResizeObserver | undefined
  #seen: HTMLElement | undefined

  constructor(host: ReactiveControllerHost & HTMLElement) {
    this.#host = host
    host.addController(this)
  }

  hostUpdated(): void {
    const stay = this.#host.shadowRoot?.querySelector<HTMLElement>('.stay') ?? undefined
    if (stay === this.#seen) return
    this.#sizes?.disconnect()
    this.#seen = stay
    if (stay === undefined || typeof ResizeObserver === 'undefined') {
      this.#host.removeAttribute('stacked')
      return
    }
    this.#sizes = new ResizeObserver(() => {
      stay.style.setProperty('--_tall', `${stay.offsetHeight}px`)
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      const width = this.#host.getBoundingClientRect().width
      // No width is a closed dialog or a hidden tab: leave it be until it shows.
      if (width > 0) this.#host.toggleAttribute('stacked', width < BESIDE * rem)
    })
    this.#sizes.observe(stay)
    this.#sizes.observe(this.#host)
  }

  hostConnected(): void {
    // Moved in the page: the next update watches it again.
    if (this.#host.isConnected && this.#seen === undefined) this.#host.requestUpdate()
  }

  hostDisconnected(): void {
    this.#sizes?.disconnect()
    this.#sizes = undefined
    this.#seen = undefined
  }
}
