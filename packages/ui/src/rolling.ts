// <st-rolling>: dice in the air. A tumbling die and "Rolling…", for the brief
// wait before a result shows. `rolling()` holds a roll up with one: it stands
// over the control that was pressed, above everything and moving nothing, and
// the promise it returns resolves when the dice land.
//
//   await rolling()
//   show(roll())
//
// Roll after the wait, not before it: until then nothing is spent, marked or
// told to anyone, so nothing gives the result away.
import { css, html } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, TemplateResult } from 'lit'
import { StElement, define } from './internal/element'
import { tokens } from './internal/styles'

/** How long the dice are in the air, in milliseconds. */
export const ROLLING_MS = 800

/** The least room left between the plate and the window's edge, in px. */
const EDGE = 8

export class StRolling extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: inline-flex;
        align-items: center;
        gap: var(--_space-2);
        inline-size: max-content;
        margin: 0;
        padding: var(--_space-2) var(--_space-4) var(--_space-2) var(--_space-3);
        border: 2px solid var(--_ink);
        border-radius: var(--_radius);
        background: var(--_raised);
        color: var(--_ink);
        box-shadow: var(--_shadow);
        font: 700 var(--_text-lg) / 1.2 var(--_font-display);
        white-space: nowrap;
      }
      :host([popover]) {
        position: fixed;
        z-index: 1000;
        pointer-events: none;
      }
      svg {
        inline-size: 2.25rem;
        block-size: 2.25rem;
        fill: none;
        stroke: currentColor;
        stroke-width: 2;
        stroke-linejoin: round;
        animation: tumble 800ms linear infinite;
      }
      @keyframes tumble {
        0% {
          transform: rotate(0) scale(1);
        }
        25% {
          transform: rotate(150deg) scale(0.82);
        }
        50% {
          transform: rotate(250deg) scale(1.08);
        }
        75% {
          transform: rotate(320deg) scale(0.92);
        }
        100% {
          transform: rotate(1turn) scale(1);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        svg {
          animation: none;
        }
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    label: { type: String },
    said: { state: true }
  }

  /** What it says. Defaults to "Rolling…". */
  declare label: string
  /** What a screen reader has been given of it. */
  declare said: string

  #saying: ReturnType<typeof setTimeout> | undefined

  constructor() {
    super()
    this.label = 'Rolling…'
    this.said = ''
  }

  override connectedCallback(): void {
    super.connectedCallback()
    // A live region that arrives holding its message is often not read out.
    this.#saying = setTimeout(() => {
      this.said = this.label
    }, 100)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    clearTimeout(this.#saying)
  }

  protected override render(): TemplateResult {
    // A d20, seen face on.
    return html`<svg part="die" viewBox="0 0 32 32" aria-hidden="true">
        <path d="M16 2 28.5 9v14L16 30 3.5 23V9Z" />
        <path d="M16 9 23.5 21.5h-15Z" />
        <path d="M16 2v7M3.5 9 16 9l12.5 0M3.5 9l5 12.5M28.5 9l-5 12.5M3.5 23l5-1.5L16 30l7.5-8.5 5 1.5" />
      </svg>
      <span part="label" aria-hidden="true">${this.label}</span>
      <span role="status" class="visually-hidden">${this.said}</span>`
  }
}

define('st-rolling', StRolling)

export interface RollingOptions {
  /** The control that was pressed. Defaults to the one pressed or focused now; none, and it stands mid-window. */
  readonly over?: Element | null
  /** How long to wait, in milliseconds. Defaults to {@link ROLLING_MS}; 0 waits for nothing and shows nothing. */
  readonly duration?: number
  /** What it says, in place of "Rolling…". */
  readonly label?: string
  /** Ends this caller's wait at once: whoever was waiting for the roll has gone. */
  readonly signal?: AbortSignal
}

/** The dice in the air, and who waits for them: rolls made together land together. */
let air: Air | undefined

interface Air {
  readonly waiting: Set<() => void>
  /** The controls that rolled: pressing one again does nothing until the dice land. */
  readonly pressed: Set<Element>
  readonly land: () => void
}

/**
 * Shows the dice rolling, and resolves when they land. A second call while they
 * roll joins the same wait, and a second press of the same control does nothing.
 */
export function rolling(options: RollingOptions = {}): Promise<void> {
  const { duration = ROLLING_MS, signal } = options
  if (typeof document === 'undefined' || duration <= 0 || signal?.aborted) return Promise.resolve()
  const over = options.over === undefined ? pressedNow() : options.over
  air ??= throwDice(over, options.label, duration)
  const { waiting, pressed, land } = air
  // Not the press that started this: that event is still on its way through the page.
  if (over !== null) setTimeout(() => pressed.add(over))
  return new Promise(resolve => {
    const done = (): void => {
      waiting.delete(done)
      signal?.removeEventListener('abort', leave)
      resolve()
    }
    const leave = (): void => {
      done()
      if (waiting.size === 0) land()
    }
    waiting.add(done)
    signal?.addEventListener('abort', leave)
  })
}

/** Puts the plate up, and takes it down after `duration` or once nobody waits. */
function throwDice(over: Element | null, label: string | undefined, duration: number): Air {
  const plate = document.createElement('st-rolling') as StRolling
  if (label !== undefined) plate.label = label
  plate.setAttribute('popover', 'manual')
  homeOf(over).append(plate)
  plate.showPopover?.()
  const place = (): void => stand(plate, over)
  place()
  void plate.updateComplete.then(place)

  const pressed = new Set<Element>()
  const again = (event: Event): void => {
    const over = event.composedPath().find(at => pressed.has(at as Element))
    if (over === undefined || !presses(event, over)) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  for (const type of PRESSES) window.addEventListener(type, again, true)
  const waiting = new Set<() => void>()
  const land = (): void => {
    clearTimeout(timer)
    for (const type of PRESSES) window.removeEventListener(type, again, true)
    plate.remove()
    air = undefined
    for (const done of [...waiting]) done()
  }
  const timer = setTimeout(land, duration)
  return { waiting, pressed, land }
}

/** Whether an event on `over` presses it: a click, Enter, or Space where it is not a character typed. */
const presses = (event: Event, over: EventTarget): boolean =>
  !(event instanceof KeyboardEvent) ||
  event.key === 'Enter' ||
  (event.key === ' ' && !(over instanceof HTMLInputElement))

const PRESSES = ['click', 'keydown'] as const

/** What a roll is started from. `st-button` holds its own button out of the page's sight. */
const CONTROL = 'button, st-button, a, input, [role="button"]'

/** How long after a press a roll still counts as its own, in ms: a roll may wait for its dice first. */
const RECENT_MS = 1000

/**
 * The control last pressed. Kept as it happens: `window.event` is empty inside a
 * shadow root, and Safari does not focus a pressed button.
 */
let last: { readonly control: Element; readonly at: number } | undefined

if (typeof window !== 'undefined') {
  for (const type of PRESSES)
    window.addEventListener(
      type,
      event => {
        const control = event
          .composedPath()
          .find((at): at is Element => at instanceof Element && at.matches(CONTROL))
        if (control && presses(event, control)) last = { control, at: performance.now() }
      },
      true
    )
}

/** The control being pressed, or the one with the focus. */
function pressedNow(): Element | null {
  if (last?.control.isConnected && performance.now() - last.at < RECENT_MS) return last.control
  let active = document.activeElement
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
  return active?.closest(CONTROL) ?? null
}

/** Where the plate goes: a modal makes the page outside it inert, so into the one that holds `over`. */
function homeOf(over: Element | null): Element {
  let at: Node | null = over?.isConnected ? over : null
  while (at !== null) {
    if (at instanceof HTMLDialogElement && at.open) {
      // An element that draws its own <dialog> shows what is put in the element.
      const root = at.getRootNode()
      return root instanceof ShadowRoot ? root.host : at
    }
    const slot: Node | null = at instanceof Element ? at.assignedSlot : null
    at = slot ?? (at instanceof ShadowRoot ? at.host : at.parentNode)
  }
  return document.body
}

/** Puts the plate over the middle of `over`, kept in the window; mid-window without one. */
function stand(plate: HTMLElement, over: Element | null): void {
  const box = over?.isConnected ? over.getBoundingClientRect() : undefined
  const { innerWidth, innerHeight } = window
  const at =
    box !== undefined && box.width > 0
      ? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
      : { x: innerWidth / 2, y: innerHeight / 2 }
  const { offsetWidth: width, offsetHeight: height } = plate
  const keep = (middle: number, size: number, room: number): string =>
    `${Math.max(EDGE, Math.min(middle - size / 2, room - size - EDGE))}px`
  plate.style.inset = 'auto'
  plate.style.left = keep(at.x, width, innerWidth)
  plate.style.top = keep(at.y, height, innerHeight)
}
