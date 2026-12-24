// <st-theme-toggle>: Light, Dark or System, as one square button. Each press
// moves to the next choice, from System to the theme not on screen; the icon shows the current one. The choice is
// kept in localStorage under `storage-key`, and the page's theme is written to
// `<html data-theme>` ("light" or "dark") and its color-scheme meta. On
// System it follows the device as that changes. A choice made in another tab
// is taken here too.
//
// It works in the browser only: the server renders its space, empty, so the
// header does not shift. To keep a dark page from flashing light before it
// upgrades, put `themeHeadScript()` in the page's head as an inline script.
// A choice once made is kept, even when it is the fallback.
//
// Fires `st-theme` with `{ choice, theme }` after each change, so a site can
// recolour what the kit does not own.
import { css, html, svg } from 'lit'
import type {
  CSSResultGroup,
  PropertyDeclarations,
  PropertyValues,
  SVGTemplateResult,
  TemplateResult
} from 'lit'
import { StElement, define, emit } from './internal/element'
import { control, tokens } from './internal/styles'

export type ThemeChoice = 'light' | 'dark' | 'system'
export type StThemeEvent = CustomEvent<{
  readonly choice: ThemeChoice
  readonly theme: 'light' | 'dark'
}>

const NAMES: Readonly<Record<ThemeChoice, string>> = {
  light: 'Light',
  dark: 'Dark',
  system: 'System'
}

const ICONS: Readonly<Record<ThemeChoice, SVGTemplateResult>> = {
  light: svg`<circle cx="10" cy="10" r="3.6" /><path d="M10 1.8v2.4M10 15.8v2.4M1.8 10h2.4M15.8 10h2.4M4.2 4.2l1.7 1.7M14.1 14.1l1.7 1.7M4.2 15.8l1.7-1.7M14.1 5.9l1.7-1.7" />`,
  dark: svg`<path d="M16.5 12.6A7 7 0 0 1 7.4 3.5a7 7 0 1 0 9.1 9.1z" />`,
  system: svg`<rect x="2.2" y="3.2" width="15.6" height="10.6" rx="1.4" /><path d="M7 17h6M10 13.8V17" />`
}

const isChoice = (value: unknown): value is ThemeChoice =>
  value === 'light' || value === 'dark' || value === 'system'

/** A value as a script literal that is safe inside an inline `<script>`. */
const literal = (value: unknown): string => JSON.stringify(value).replaceAll('<', '\\u003c')

/** What the head script takes: the toggle's own attributes. */
export interface ThemeHeadOptions {
  /** The toggle's `storage-key`. */
  readonly storageKey?: string
  /** The toggle's `fallback`. */
  readonly fallback?: ThemeChoice
  /** The toggle's `light-color` and `dark-color`, for the theme-color meta. */
  readonly lightColor?: string
  readonly darkColor?: string
}

/**
 * The inline head script that sets `<html data-theme>`, the color-scheme meta
 * and (with colours) the theme-color meta from the stored choice before the
 * first paint, as the toggle would. Give it the toggle's own attributes.
 */
export function themeHeadScript(options: ThemeHeadOptions = {}): string {
  const { storageKey = 'st-theme', lightColor, darkColor } = options
  const fallback = isChoice(options.fallback) ? options.fallback : 'system'
  const bar =
    lightColor === undefined && darkColor === undefined
      ? ''
      : `var b=t==='dark'?${literal(darkColor ?? null)}:${literal(lightColor ?? null)};var n=document.querySelector('meta[name="theme-color"]');if(b&&n)n.content=b;`
  return `try{var c=null;try{c=localStorage.getItem(${literal(storageKey)})}catch(e){}if(c!=='light'&&c!=='dark'&&c!=='system')c=${literal(fallback)};var t=c==='dark'||(c==='system'&&matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light';document.documentElement.dataset.theme=t;var m=document.querySelector('meta[name="color-scheme"]');if(m)m.content=t;${bar}}catch(e){}`
}

export class StThemeToggle extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    control,
    css`
      :host {
        display: inline-flex;
        flex: none;
      }
      .control {
        inline-size: var(--_tap);
        padding: 0;
      }
      svg {
        inline-size: 18px;
        block-size: 18px;
        fill: none;
        stroke: currentColor;
        stroke-width: 1.6;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      .waiting {
        visibility: hidden;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    storageKey: { type: String, attribute: 'storage-key' },
    fallback: { type: String },
    lightColor: { type: String, attribute: 'light-color' },
    darkColor: { type: String, attribute: 'dark-color' },
    choice: { state: true }
  }

  /** The localStorage key the choice is kept under. */
  declare storageKey: string
  /** The choice when none is stored. */
  declare fallback: ThemeChoice
  /** The browser bar's colour (the theme-color meta) in the light theme, if the site sets one. */
  declare lightColor: string | undefined
  /** The browser bar's colour in the dark theme. */
  declare darkColor: string | undefined
  /** The current choice. */
  declare choice: ThemeChoice | undefined

  constructor() {
    super()
    this.storageKey = 'st-theme'
    this.fallback = 'system'
  }

  #media: MediaQueryList | undefined
  readonly #follow = (): void => {
    // What the next press does turns on the device's theme.
    this.requestUpdate()
    if (this.#current === 'system') this.#apply()
  }
  /** Another toggle for the same choice changed it: show the new one. */
  readonly #other = (event: Event): void => {
    const detail = (event as StThemeEvent).detail
    // The toggle itself, even from inside a shadow root (the target is retargeted to its host).
    const from = event.composedPath()[0] as Partial<StThemeToggle> | undefined
    if (from === this || from?.storageKey !== this.storageKey) return
    if (isChoice(detail?.choice)) this.choice = detail.choice
  }

  /** The choice was made in another tab: show it and apply it here too. */
  readonly #elsewhere = (event: StorageEvent): void => {
    if (event.key !== this.storageKey && event.key !== null) return
    this.choice = this.#read()
    this.#apply()
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.choice = this.#read()
    this.#media = matchMedia('(prefers-color-scheme: dark)')
    this.#media.addEventListener('change', this.#follow)
    document.addEventListener('st-theme', this.#other)
    window.addEventListener('storage', this.#elsewhere)
    this.#apply(false)
  }

  /** The key and fallback the current choice was read with. */
  #readWith = ''

  protected override willUpdate(): void {
    // Another key or fallback since the choice was read: read the choice it names, in this render.
    if (this.choice !== undefined && this.#readWith !== `${this.storageKey} ${this.fallback}`)
      this.choice = this.#read()
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('choice') && changed.get('choice') !== undefined) this.#apply(false)
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#media?.removeEventListener('change', this.#follow)
    document.removeEventListener('st-theme', this.#other)
    window.removeEventListener('storage', this.#elsewhere)
  }

  get #current(): ThemeChoice {
    return this.choice ?? this.#fallback
  }

  /** `fallback`, or System when it names no choice. */
  get #fallback(): ThemeChoice {
    return isChoice(this.fallback) ? this.fallback : 'system'
  }

  #read(): ThemeChoice {
    this.#readWith = `${this.storageKey} ${this.fallback}`
    try {
      const stored = localStorage.getItem(this.storageKey)
      return isChoice(stored) ? stored : this.#fallback
    } catch {
      return this.#fallback
    }
  }

  /**
   * What a press picks. From System that is the theme not on screen, so a
   * visitor's first press always shows; then the other one, then System again.
   */
  get #next(): ThemeChoice {
    const device = this.#media?.matches ? 'dark' : 'light'
    if (this.#current === 'system') return device === 'dark' ? 'light' : 'dark'
    if (this.#current !== device) return device
    // The page's first press always shows: what matches the device already would look the same on System.
    if (!this.#pressed) return device === 'dark' ? 'light' : 'dark'
    return 'system'
  }

  #pressed = false

  /** Moves to the next choice, keeps it, and applies it, as a press does. */
  next(): void {
    const choice = this.#next
    this.#pressed = true
    this.choice = choice
    try {
      localStorage.setItem(this.storageKey, choice)
    } catch {
      // No storage: the choice still holds on this page.
    }
    this.#apply()
  }

  #apply(announce = true): void {
    const choice = this.#current
    const theme =
      choice === 'dark' || (choice === 'system' && this.#media?.matches) ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme)
    const bar = theme === 'dark' ? this.darkColor : this.lightColor
    if (bar) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar)
    if (announce) emit(this, 'st-theme', { choice, theme })
  }

  protected override render(): TemplateResult {
    // The choice is read on connecting, which a server never does.
    if (this.choice === undefined)
      return html`<button class="control waiting" part="control" type="button" tabindex="-1" aria-hidden="true"></button>`
    const choice = this.choice
    return html`<button
      class="control"
      part="control"
      type="button"
      aria-label=${`Theme: ${NAMES[choice]}. Switch to ${NAMES[this.#next]}`}
      title=${`Theme: ${NAMES[choice]}`}
      @click=${() => this.next()}
    ><svg viewBox="0 0 20 20" aria-hidden="true">${ICONS[choice]}</svg></button>`
  }
}

define('st-theme-toggle', StThemeToggle)
