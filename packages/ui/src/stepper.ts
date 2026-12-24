// The arithmetic of a number stepped with − and +: what it shows while its
// saves are still on their way. Every step counts from the number last asked
// for, so eight quick presses are eight steps, and it never runs back through
// the ones still landing. Once its saves are in, the saved value shows again,
// which is the old one where a save was refused.
//
// It draws nothing: `told` is called on each change, for the site to draw. At a
// limit the button is `aria-disabled`, never `disabled`, so it keeps the focus
// (`pressable` in `@kithtown/ui/focus` says so for one that isn't a stepper).

/** A hold repeats after this long, then at this pace. */
const HOLD_DELAY = 420
const HOLD_EVERY = 110

/** How long a step counts where the site cannot say when its saves are in. */
const UNSENT_HOLDS = 1500

export interface StepperOptions {
  /** The saved number. */
  readonly value: number
  /** Default 0. */
  readonly min?: number
  readonly max?: number
  /** Save this number. */
  readonly onChange: (next: number) => void
  /**
   * Call `heard` once, when no save is on its way any more, landed or refused,
   * and answer how to stop hearing; undefined where none is out now.
   */
  readonly onSettled?: (heard: () => void) => (() => void) | undefined
  /** What `shown` answers may have changed: draw it. */
  readonly told: () => void
}

export class Stepper {
  #options: StepperOptions
  #asked: number | null = null
  #forget: (() => void) | undefined
  #hold: ReturnType<typeof setTimeout> | undefined
  #held = false

  constructor(options: StepperOptions) {
    this.#options = options
  }

  /** The site's newest value, limits and writer. */
  update(options: Partial<StepperOptions>): void {
    this.#options = { ...this.#options, ...options }
  }

  /** The number to draw. */
  get shown(): number {
    return this.#clamp(this.#asked ?? this.#options.value)
  }

  get atMin(): boolean {
    return this.shown <= (this.#options.min ?? 0)
  }

  get atMax(): boolean {
    return this.shown >= (this.#options.max ?? Number.POSITIVE_INFINITY)
  }

  set(target: number): void {
    const next = this.#clamp(target)
    if (next === this.shown) return
    this.#asked = next
    this.#options.onChange(next)
    this.#wait()
    this.#options.told()
  }

  step(delta: number): void {
    this.set(this.shown + delta)
  }

  /** Pointer down on − or +: a hold repeats, until `release`. */
  press(delta: number): void {
    this.release()
    this.#held = false
    const repeat = (): void => {
      this.#held = true
      this.step(delta)
      this.#hold = setTimeout(repeat, HOLD_EVERY)
    }
    this.#hold = setTimeout(repeat, HOLD_DELAY)
  }

  /** Pointer up, left or cancelled. */
  release(): void {
    clearTimeout(this.#hold)
    this.#hold = undefined
  }

  /**
   * The click: one step, unless a hold already stepped. Give it the event, so a
   * key's press (`detail` 0) always steps, even after a hold that slid off.
   */
  click(delta: number, event?: { readonly detail: number }): void {
    if (!this.#held || event?.detail === 0) this.step(delta)
    this.#held = false
  }

  /** It leaves the page. */
  stop(): void {
    this.release()
    this.#forget?.()
    this.#forget = undefined
  }

  #clamp(next: number): number {
    const { min = 0, max = Number.POSITIVE_INFINITY } = this.#options
    return Math.min(Math.max(next, min), max)
  }

  /** Holds the asked number until its saves are in. */
  #wait(): void {
    this.#forget?.()
    const forget = (): void => {
      this.#forget = undefined
      this.#asked = null
      this.#options.told()
    }
    const stop = this.#options.onSettled?.(forget)
    if (stop) {
      this.#forget = stop
      return
    }
    const timer = setTimeout(forget, UNSENT_HOLDS)
    this.#forget = () => clearTimeout(timer)
  }
}
