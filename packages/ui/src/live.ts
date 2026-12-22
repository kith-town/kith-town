// <st-live>: the one live dashboard every site shares, the screen a table plays
// from (SalvageUnion.io's Play and Mediator screens, Duality.town's live table,
// Kith.town's session in progress, the Discord Activity). Each site draws it in
// its own style (through parts); what changes by game and role is what goes in
// the regions, never the layout.
//
//   <st-live open="main" main-label="Opposition" side-label="Table" bottom-label="Feed">
//     <header slot="bar">‹ Game · title · role · 3 of 4 here · Stop · ⋯</header>
//     <div slot="strip">Table notices</div>
//     <div slot="pinned">the live vitals, on a phone</div>
//     <section>the main area: the game's own panel</section>
//     <section slot="side">the table: a seat per player</section>
//     <section slot="bottom">trackers and clocks</section>
//     <section slot="bottom">the roll feed</section>
//     <div slot="foot">the connection line</div>
//     <div slot="focus">table mode's one screen</div>
//   </st-live>
//
// - On a wide screen (the host 64rem or more): a thin top bar, then the main
//   area with the side column to its right, the bottom row under both, the foot
//   last. The main area grows to `--st-live-main-max` (no cap by default) and the
//   group stands centred in any spare width; the side column is
//   `--st-live-side` wide (20rem) and the bottom row `--st-live-bottom` tall
//   (13rem). Each `bottom` child is one cell of the row, side by side.
// - On a narrow one: the main area fills the screen and the regions are tabs at
//   the foot, at thumb height, named by `main-label`, `side-label` and
//   `bottom-label` in the site's words. A region that is not open stays in the
//   page, hidden, so a half-typed field survives a switch, and each keeps its
//   scroll. `pinned` shows above every region here, and `foot` gives way to
//   the tabs (it shows when there are none).
// - Panes: a region holding several things a phone should reach one at a time
//   (SalvageUnion.io's Crew, Rolls, Feed and Rules) gives each child its own
//   tab: `data-live-tab="Feed"` names it, `data-live-name="feed"` is its value
//   (the label when unset). On a phone such a region shows only its open pane;
//   on a wide screen they all show. `tab-order` lists tab values when the tabs
//   should not run in reading order. A site with a tab row of its own puts it
//   in the `tabs` slot instead (shown where the kit's would be, on a narrow
//   screen) and sets `open` from it. Name each pane uniquely, and never
//   `main`, `side` or `bottom`. A pane is shut with `data-live-shut` (a
//   document rule hides it), so it works inside the Astro component's
//   wrappers, and nothing is shut before the script runs.
// - `open` is the open tab's value: a region (`main`, `side`, `bottom`) or a
//   pane's name. Choosing a tab sets it and fires `st-live-open` with `{ open }`.
//   `waiting` lists values (a region's name dots each of its panes) whose tab carries a dot (something there waits on
//   the reader), `waiting-label` says so in the site's words.
// - `mode="table"`: a phone flat on the table. The `focus` slot takes the
//   regions' place and the tabs go, and the screen is kept awake while it shows.
// - The host takes the window's height below its own top, and each region
//   scrolls inside itself: a live screen is a whole screen, like an app. `foot`
//   is a status line (the connection), not the site's footer: on a phone it
//   gives way to the tabs. A site footer that must show (an attribution) goes
//   in a region, or set `--st-live-height` to leave room for it after the host.
//   `refit()` re-measures when something above changes.
// - Insets: `--st-live-inset-top`, `-right`, `-bottom` and `-left` keep the
//   whole dashboard (bar and tabs too) that far in from the host's edges, for a
//   frame drawn under someone else's chrome. In a Discord Activity, set them
//   from Discord's `--discord-safe-area-inset-*`.
import { css, html, nothing } from 'lit'
import type { CSSResultGroup, PropertyDeclarations, PropertyValues, TemplateResult } from 'lit'
import {
  StElement,
  define,
  emit,
  hasDefaultContent,
  hasSlotted,
  slotFilled,
  watchChildren
} from './internal/element'
import { tokens } from './internal/styles'

/** A region of the live dashboard: what a tab opens on a narrow screen. */
export type LiveRegion = 'main' | 'side' | 'bottom'
/** `play` is the screen; `table` swaps the regions for the `focus` slot and keeps the screen awake. */
export type LiveMode = 'play' | 'table'

/** The value of a tab: a region, or the name of a pane in one (`data-live-name`). */
export type LiveTab = LiveRegion | (string & {})

export type StLiveOpenEvent = CustomEvent<{ readonly open: LiveTab }>

/** One tab on a narrow screen: a whole region, or one pane of it. */
interface Tab {
  readonly value: string
  readonly label: string
  readonly region: LiveRegion
  readonly pane?: Element
}

const REGIONS: readonly LiveRegion[] = ['main', 'side', 'bottom']
/** The least height, in px, the dashboard takes before it falls back to a whole window. */
const FLOOR = 320

interface WakeLockSentinelLike {
  release(): Promise<void>
  addEventListener?(type: 'release', listener: () => void): void
}
interface WakeLockLike {
  request(type: 'screen'): Promise<WakeLockSentinelLike>
}

export class StLive extends StElement {
  static override styles: CSSResultGroup = [
    tokens,
    css`
      :host {
        display: block;
        block-size: var(--st-live-height, var(--_fill, 100dvh));
        overflow: hidden;
        color: var(--_ink);
        font: var(--_text-md) / 1.45 var(--_font-body);
      }
      /* The container is the shell, so the frame inside it can answer to its width. */
      .shell {
        container: st-live / inline-size;
        block-size: 100%;
      }
      .frame {
        display: grid;
        grid-template-rows: auto auto auto minmax(0, 1fr) auto;
        grid-template-areas: 'bar' 'strip' 'pinned' 'body' 'tabs';
        box-sizing: border-box;
        block-size: 100%;
        inline-size: 100%;
        /* A frame that draws over the screen's edges (a Discord Activity on a
           phone) names how far in the dashboard must stay. */
        padding: var(--st-live-inset-top, 0px) var(--st-live-inset-right, 0px)
          var(--st-live-inset-bottom, 0px) var(--st-live-inset-left, 0px);
      }
      [part='bar'] {
        grid-area: bar;
        min-inline-size: 0;
      }
      [part='strip'] {
        grid-area: strip;
        min-inline-size: 0;
      }
      [part='pinned'] {
        grid-area: pinned;
        min-inline-size: 0;
      }
      .body {
        grid-area: body;
        display: grid;
        grid-template-areas: 'region';
        min-block-size: 0;
        min-inline-size: 0;
      }
      [part='main'],
      [part='side'],
      [part='bottom'],
      [part='focus'] {
        grid-area: region;
        min-block-size: 0;
        min-inline-size: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
      }
      [part='bottom'] {
        display: grid;
        align-content: start;
        gap: var(--_space-3);
      }
      [part='foot'] {
        display: none;
        min-inline-size: 0;
      }
      /* Narrow with no tab row: the foot takes the tabs' place. */
      @container st-live (width < 64rem) {
        .frame.no-tabs [part='foot'] {
          display: block;
          grid-area: tabs;
        }
      }
      [part='tabs'] {
        grid-area: tabs;
        display: flex;
        border-block-start: var(--_border) solid var(--_line);
        background: var(--_raised);
      }
      [part~='tab'] {
        flex: 1 1 0;
        position: relative;
        min-block-size: var(--_tap);
        padding: 0 var(--_space-2);
        border: 0;
        background: none;
        color: var(--_ink-muted);
        font: inherit;
        cursor: pointer;
      }
      [part~='tab'][aria-selected='true'] {
        color: var(--_ink);
        box-shadow: inset 0 3px 0 var(--_brand);
      }
      [part='dot'] {
        display: inline-block;
        inline-size: 0.5rem;
        block-size: 0.5rem;
        margin-inline-start: var(--_space-1);
        border-radius: 50%;
        background: var(--_accent);
        vertical-align: middle;
      }
      /* Narrow: only the open region shows; the others stay mounted. */
      @container st-live (width < 64rem) {
        .body:not(.open-side) [part='side'],
        .body:not(.open-bottom) [part='bottom'],
        .body:not(.open-main) [part='main'] {
          display: none;
        }
      }
      /* Wide: main and side side by side, the bottom row under both, centred. */
      @container st-live (width >= 64rem) {
        .frame {
          grid-template-areas: 'bar' 'strip' 'body' 'foot';
          grid-template-rows: auto auto minmax(0, 1fr) auto;
        }
        [part='pinned'],
        [part='tabs'] {
          display: none;
        }
        [part='foot'] {
          display: block;
          grid-area: foot;
          min-inline-size: 0;
        }
        .body {
          grid-template-areas: 'main side' 'bottom bottom';
          grid-template-columns: minmax(0, var(--st-live-main-max, 1fr)) minmax(0, var(--st-live-side, 20rem));
          grid-template-rows: minmax(0, 1fr) var(--st-live-bottom, 13rem);
          justify-content: center;
          gap: var(--st-live-gap, var(--_space-3));
          padding: var(--st-live-gap, var(--_space-3));
        }
        [part='main'] {
          grid-area: main;
        }
        [part='side'] {
          grid-area: side;
        }
        [part='bottom'] {
          grid-area: bottom;
          grid-auto-flow: column;
          grid-auto-columns: minmax(0, 1fr);
          align-content: stretch;
          overflow: hidden;
        }
        /* Each cell of the bottom row scrolls inside itself. */
        [part='bottom'] ::slotted(*) {
          min-block-size: 0;
          overflow-y: auto;
          overscroll-behavior: contain;
        }
        /* The Astro component's one wrapper round the bottom cells: the row's
           columns pass through it, and its cells scroll (a light-DOM rule). */
        [part='bottom'] ::slotted([data-st-live-cells]) {
          display: grid;
          grid-column: 1 / -1;
          grid-auto-flow: column;
          grid-auto-columns: minmax(0, 1fr);
          gap: var(--_space-3);
          overflow: hidden;
        }
        .body.no-side {
          grid-template-areas: 'main' 'bottom';
          grid-template-columns: minmax(0, var(--st-live-main-max, 1fr));
        }
        .body.no-bottom {
          grid-template-rows: minmax(0, 1fr);
        }
      }
      /* Table mode: the focus screen in the regions' place, at any width. */
      :host([mode='table']) [part='main'],
      :host([mode='table']) [part='side'],
      :host([mode='table']) [part='bottom'],
      :host([mode='table']) [part='tabs'],
      :host([mode='table']) [part='pinned'] {
        display: none;
      }
      :host([mode='table']) .body {
        grid-template-areas: 'region';
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr);
      }
      /* On paper the dashboard is a page: every region in turn, at its whole
         height, with no tab row (a sheet of stat blocks, a session's notes). */
      @media print {
        :host {
          block-size: auto;
          overflow: visible;
        }
        .shell,
        .frame,
        .body {
          display: block;
          block-size: auto;
        }
        /* Over the narrow and table rules that show one region at a time. */
        [part='main'],
        [part='side'],
        [part='bottom'] {
          display: block !important;
          overflow: visible;
        }
        [part='tabs'],
        [part='pinned'] {
          display: none;
        }
      }
      [hidden] {
        display: none !important;
      }
    `
  ]

  static override properties: PropertyDeclarations = {
    slots: { type: String },
    open: { type: String, reflect: true },
    mode: { type: String, reflect: true },
    mainLabel: { type: String, attribute: 'main-label' },
    sideLabel: { type: String, attribute: 'side-label' },
    bottomLabel: { type: String, attribute: 'bottom-label' },
    tabsLabel: { type: String, attribute: 'tabs-label' },
    tabOrder: { type: String, attribute: 'tab-order' },
    waiting: { type: String },
    waitingLabel: { type: String, attribute: 'waiting-label' },
    filled: { state: true }
  }

  /** The open tab on a narrow screen: a region, or a pane's name. */
  declare open: LiveTab
  /** `play`, or `table` for a phone flat on the table. */
  declare mode: LiveMode
  /** The tabs' names, in the site's words. */
  declare mainLabel: string
  declare sideLabel: string
  declare bottomLabel: string
  /** What a screen reader calls the tab row. */
  declare tabsLabel: string
  /** Tab values in the order the tabs run, space-separated, when not reading order. */
  declare tabOrder: string | undefined
  /** Tab values whose tab carries a dot, space-separated. */
  declare waiting: string | undefined
  /** What a screen reader hears for the dot. */
  declare waitingLabel: string
  /** On a server-rendered page, the slots it fills (`default` for the unnamed one); the Astro component sets it. */
  declare slots: string | undefined
  declare filled: Readonly<Record<string, boolean>> | undefined

  #stop: (() => void) | undefined
  #scroll = new Map<string, number>()
  #panes: readonly Pane[] = []
  /** The host is under 64rem wide: one tab's content shows at a time. */
  #narrow = false
  #restore = false
  #lock: WakeLockSentinelLike | undefined
  #locking = false
  #onVisible = (): void => {
    void this.#keepAwake()
  }
  #onResize = (): void => {
    this.#fill()
  }
  #frame = 0
  // A resize the frame's own height caused would loop inside one observer
  // pass (and the browser reports that as an error), so refill next frame.
  #onObserved = (): void => {
    if (this.#frame !== 0) return
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0
      this.#fill()
      if (this.#isNarrow() !== this.#narrow) this.#shut()
    })
  }
  #resize: ResizeObserver | undefined

  constructor() {
    super()
    this.open = 'main'
    this.mode = 'play'
    this.mainLabel = 'Main'
    this.sideLabel = 'Table'
    this.bottomLabel = 'More'
    this.tabsLabel = 'Live'
    this.waitingLabel = 'Something is waiting'
  }

  override connectedCallback(): void {
    super.connectedCallback()
    this.#stop = watchChildren(this, () => {
      this.filled = {
        default: hasDefaultContent(this),
        bar: hasSlotted(this, 'bar'),
        strip: hasSlotted(this, 'strip'),
        pinned: hasSlotted(this, 'pinned'),
        side: hasSlotted(this, 'side'),
        bottom: hasSlotted(this, 'bottom'),
        foot: hasSlotted(this, 'foot'),
        focus: hasSlotted(this, 'focus'),
        tabs: hasSlotted(this, 'tabs')
      }
      const panes = panesOf(this)
      // A child that stopped being a pane (or left) must not stay shut.
      for (const { element } of this.#panes)
        if (!panes.some(pane => pane.element === element)) unmark(element)
      this.#panes = panes
      this.requestUpdate()
    }, ['data-live-tab', 'data-live-name'])
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.#onResize)
      document.addEventListener('visibilitychange', this.#onVisible)
      if (typeof ResizeObserver !== 'undefined') {
        this.#resize = new ResizeObserver(this.#onObserved)
        this.#resize.observe(document.body)
        this.#resize.observe(this)
      }
    }
    // Moved in the page: ask for the lock again (disconnecting let it go).
    if (this.hasUpdated) {
      this.#fill()
      void this.#keepAwake()
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.#stop?.()
    for (const { element } of this.#panes) unmark(element)
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.#onResize)
      document.removeEventListener('visibilitychange', this.#onVisible)
    }
    this.#resize?.disconnect()
    if (this.#frame !== 0) cancelAnimationFrame(this.#frame)
    this.#frame = 0
    void this.#release()
  }

  protected override firstUpdated(): void {
    this.#fill()
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // A dropped attribute leaves nothing: back to the main area. (Any other
    // value is kept: it may name a pane still loading.)
    if (changed.has('open') && !this.open) this.open = 'main'
    // Leaving a tab: keep where its region was scrolled, since a hidden one forgets.
    const before = changed.get('open') as LiveTab | undefined
    if (before !== undefined && this.hasUpdated) {
      const tabs = this.#tabs()
      const was = this.#resolve(before, tabs)
      const now = this.#current(tabs)
      const left = was && this.renderRoot.querySelector?.(`[part='${was.region}']`)
      if (was && left instanceof HTMLElement) this.#scroll.set(was.value, left.scrollTop)
      // Only on a narrow screen was the tab hidden and its place lost; on a wide one nothing was.
      this.#restore = this.#isNarrow() && now.value !== was?.value
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    // Show the open pane first, so the region's height is its own when the scroll comes back.
    this.#shut()
    if (changed.has('open')) {
      const now = this.#current(this.#tabs())
      const shown = this.renderRoot.querySelector(`[part='${now.region}']`)
      const top = this.#scroll.get(now.value)
      if (this.#restore && shown instanceof HTMLElement) {
        // A pane opened in the region it shares starts at its own place, the top if new.
        shown.scrollTop = top ?? 0
      }
      this.#restore = false
      this.#scroll.delete(now.value)
    }
    if (changed.has('mode')) void this.#keepAwake()
  }

  #isNarrow(): boolean {
    if (typeof window === 'undefined') return false
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    // The shell's width, the one the layout's container query reads (the host less its padding).
    const shell = this.renderRoot.querySelector?.('.shell')
    const width =
      shell instanceof HTMLElement
        ? shell.getBoundingClientRect().width
        : this.getBoundingClientRect().width
    return width < 64 * rem
  }

  /**
   * Marks the open pane, and on a narrow screen shuts the others (a document
   * rule hides them, so a pane inside the Astro component's wrapper is reached
   * too). Done after each update and each change to the children, so a pane a
   * framework re-renders is marked again; before the script runs nothing is
   * shut, so a server-rendered page shows every pane.
   */
  #shut(): void {
    if (typeof document === 'undefined' || !this.isConnected) return
    shutRule(this.getRootNode())
    this.#narrow = this.#isNarrow()
    const current = this.#current(this.#tabs()).pane
    for (const { element } of this.#panes) {
      element.toggleAttribute('data-live-open', element === current)
      element.toggleAttribute('data-live-shut', this.#narrow && element !== current)
    }
  }

  /**
   * Fits the frame again: the window's height below the host's top, less its
   * own bottom margin. Called on resize; call it when something above the
   * dashboard comes or goes without resizing the page (a banner in a
   * screen-tall shell).
   */
  refit(): void {
    this.#fill()
  }

  #fill(): void {
    if (typeof window === 'undefined') return
    // The host's top on the page, not in the viewport, so a scrolled page never
    // reads as a taller window. What belongs under the dashboard goes in its
    // foot; with too little room left, take a whole window.
    const top = this.getBoundingClientRect().top + window.scrollY
    const margin = Number.parseFloat(getComputedStyle(this).marginBottom) || 0
    const fill = window.innerHeight - top - margin
    this.style.setProperty('--_fill', fill >= FLOOR ? `${fill}px` : '100dvh')
  }

  #wantsAwake(): boolean {
    return (
      this.mode === 'table' &&
      this.isConnected &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
    )
  }

  /** In table mode, while the page shows, the screen stays awake; otherwise the lock goes. */
  async #keepAwake(): Promise<void> {
    if (!this.#wantsAwake()) {
      await this.#release()
      return
    }
    const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock
    if (this.#lock !== undefined || this.#locking || wakeLock === undefined) return
    this.#locking = true
    try {
      const lock = await wakeLock.request('screen')
      // The mode may have changed, or the host gone, while the request waited.
      if (this.#wantsAwake()) {
        this.#lock = lock
        // The browser can drop the lock itself (power saving); forget it, so the next visit asks again.
        lock.addEventListener?.('release', () => {
          if (this.#lock === lock) this.#lock = undefined
        })
      } else await lock.release().catch(() => undefined)
    } catch {
      // Refused (battery saver, no user gesture yet): the screen may sleep.
    } finally {
      this.#locking = false
    }
  }

  async #release(): Promise<void> {
    const lock = this.#lock
    this.#lock = undefined
    await lock?.release().catch(() => undefined)
  }

  #has(name: string): boolean {
    return slotFilled(this.filled?.[name], this.slots, name)
  }

  /** The tabs on a narrow screen: one per region with something in it, or one per pane where a region has panes. */
  #tabs(): readonly Tab[] {
    const label: Record<LiveRegion, string> = {
      main: this.mainLabel,
      side: this.sideLabel,
      bottom: this.bottomLabel
    }
    const tabs = REGIONS.flatMap((region): Tab[] => {
      if (region !== 'main' && !this.#has(region)) return []
      const panes = this.#panes.filter(pane => pane.region === region)
      if (panes.length === 0) return [{ value: region, label: label[region], region }]
      return panes.map(({ element }) => {
        const name = element.getAttribute('data-live-tab') ?? ''
        return {
          value: element.getAttribute('data-live-name') || name,
          label: name,
          region,
          pane: element
        }
      })
    })
    const order = (this.tabOrder ?? '').split(/\s+/).filter(Boolean)
    if (order.length === 0) return tabs
    const at = (tab: Tab): number => {
      const index = order.indexOf(tab.value)
      return index === -1 ? order.length : index
    }
    return [...tabs].sort((a, b) => at(a) - at(b))
  }

  /**
   * The tab on screen: the open one, or the first while the open one is not
   * there (its content may still be loading, so `open` is kept and the tab
   * shows once it fills). A region's name opens its first pane.
   */
  #current(tabs: readonly Tab[]): Tab {
    return this.#resolve(this.open, tabs)
  }

  /** The tab a value opens: by value, else a region's first tab, else main's. */
  #resolve(value: string, tabs: readonly Tab[]): Tab {
    return (
      tabs.find(tab => tab.value === value) ??
      tabs.find(tab => tab.region === value) ??
      tabs.find(tab => tab.region === 'main') ??
      tabs[0] ?? { value: 'main', label: this.mainLabel, region: 'main' }
    )
  }

  #choose(value: string): void {
    if (value === this.open) return
    this.open = value
    emit(this, 'st-live-open', { open: value })
  }

  #onKey(event: KeyboardEvent, tabs: readonly Tab[], at: number): void {
    const to =
      event.key === 'ArrowRight'
        ? (at + 1) % tabs.length
        : event.key === 'ArrowLeft'
          ? (at - 1 + tabs.length) % tabs.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? tabs.length - 1
              : -1
    const tab = tabs[to]
    if (tab === undefined) return
    event.preventDefault()
    this.#choose(tab.value)
    void this.updateComplete.then(() => {
      this.renderRoot.querySelector<HTMLElement>(`#tab-${to}`)?.focus()
    })
  }

  #tabRow(
    tabs: readonly Tab[],
    current: Tab,
    waiting: ReadonlySet<string>,
    shown: boolean
  ): TemplateResult {
    return html`<div part="tabs" role="tablist" aria-label=${this.tabsLabel} ?hidden=${!shown}>
        ${tabs.map((tab, i) => {
          const on = tab === current
          return html`<button
            type="button"
            part=${on ? 'tab tab-open' : 'tab'}
            role="tab"
            id=${`tab-${i}`}
            data-value=${tab.value}
            aria-selected=${on ? 'true' : 'false'}
            aria-controls=${`region-${tab.region}`}
            tabindex=${on ? 0 : -1}
            @click=${() => this.#choose(tab.value)}
            @keydown=${(event: KeyboardEvent) => this.#onKey(event, tabs, i)}
          >
            ${tab.label}${waiting.has(tab.value) || waiting.has(tab.region) ? html`<span part="dot" role="img" aria-label=${this.waitingLabel}></span>` : nothing}
          </button>`
        })}
      </div>`
  }

  protected override render(): TemplateResult {
    const hasSide = this.#has('side')
    const hasBottom = this.#has('bottom')
    const tabs = this.#tabs()
    const waiting = new Set((this.waiting ?? '').split(/\s+/).filter(Boolean))
    const table = this.mode === 'table'
    const current = this.#current(tabs)
    const open = current.region
    // A region is named by its open tab, or by its first.
    const labelledBy = (region: LiveRegion): string | typeof nothing => {
      const at =
        current.region === region
          ? tabs.indexOf(current)
          : tabs.findIndex(tab => tab.region === region)
      return at === -1 ? nothing : `tab-${at}`
    }
    // The site's own tab row, when it brings one: it drives `open` itself.
    // Seen on the client, or named in `slots` on the server; never assumed.
    const own = this.filled?.tabs ?? (this.slots ?? '').split(/\s+/).includes('tabs')
    const tabRow = (own || tabs.length >= 2) && !table
    return html`<div class="shell"><div class="frame ${tabRow ? '' : 'no-tabs'}" part="frame">
      <div part="bar" ?hidden=${!this.#has('bar')}><slot name="bar"></slot></div>
      <div part="strip" ?hidden=${!this.#has('strip')}><slot name="strip"></slot></div>
      <div part="pinned" ?hidden=${!this.#has('pinned')}><slot name="pinned"></slot></div>
      <div class="body open-${open} ${hasSide ? '' : 'no-side'} ${hasBottom ? '' : 'no-bottom'}" part="body">
        ${REGIONS.map(
          r => html`<section
            part=${r}
            id=${`region-${r}`}
            role=${own ? nothing : 'tabpanel'}
            aria-labelledby=${own ? nothing : labelledBy(r)}
            ?hidden=${r !== 'main' && !(r === 'side' ? hasSide : hasBottom)}
          >
            ${r === 'main' ? html`<slot></slot>` : html`<slot name=${r}></slot>`}
          </section>`
        )}
        ${table ? html`<div part="focus"><slot name="focus"></slot></div>` : nothing}
      </div>
      <div part="foot" ?hidden=${!this.#has('foot')}><slot name="foot"></slot></div>
      ${own ? html`<div part="tabs" ?hidden=${!tabRow}><slot name="tabs"></slot></div>` : this.#tabRow(tabs, current, waiting, tabRow)}
    </div></div>`
  }
}

define('st-live', StLive)

declare global {
  interface HTMLElementTagNameMap {
    'st-live': StLive
  }
  interface HTMLElementEventMap {
    'st-live-open': StLiveOpenEvent
  }
}

/** A child that is its own tab on a narrow screen, and the region it sits in. */
interface Pane {
  readonly element: Element
  readonly region: LiveRegion
}

/** The region a child's `slot` puts it in, or undefined for any other slot. */
function regionOf(child: Element): LiveRegion | undefined {
  const slot = child.getAttribute('slot') || 'main'
  return (REGIONS as readonly string[]).includes(slot) ? (slot as LiveRegion) : undefined
}

/**
 * The host's panes: region children with `data-live-tab`, and those one level
 * inside a wrapper that carries the slot for them (`data-st-live-wrap`, as
 * the Astro component writes it).
 */
function panesOf(host: Element): readonly Pane[] {
  return [...host.children].flatMap((child): Pane[] => {
    const region = regionOf(child)
    if (region === undefined) return []
    if (child.hasAttribute('data-live-tab')) return [{ element: child, region }]
    if (!child.hasAttribute('data-st-live-wrap')) return []
    return [...child.children]
      .filter(inner => inner.hasAttribute('data-live-tab'))
      .map(element => ({ element, region }))
  })
}

/** Clears what the dashboard wrote on a pane. */
function unmark(element: Element): void {
  element.removeAttribute('data-live-open')
  element.removeAttribute('data-live-shut')
}

// On paper every pane prints: the shut ones are only shut on a screen.
const SHUT = '@media screen { [data-live-shut] { display: none !important; } }'
let sheet: CSSStyleSheet | undefined

/**
 * Puts the rule that hides a shut pane in the root the dashboard is in (the
 * document, or a shadow root it is rendered inside), checked each time, so a
 * router that swaps the page's head does not lose it.
 */
function shutRule(root: Node): void {
  if (!(root instanceof Document || root instanceof ShadowRoot)) return
  const target: Document | ShadowRoot = root
  if (
    'adoptedStyleSheets' in target &&
    typeof CSSStyleSheet !== 'undefined' &&
    'replaceSync' in CSSStyleSheet.prototype
  ) {
    if (sheet === undefined) {
      sheet = new CSSStyleSheet()
      sheet.replaceSync(SHUT)
    }
    if (!target.adoptedStyleSheets.includes(sheet))
      target.adoptedStyleSheets = [...target.adoptedStyleSheets, sheet]
    return
  }
  const host = target instanceof Document ? target.head : target
  if (host === null || host.querySelector('style[data-st-live-shut]') !== null) return
  const style = document.createElement('style')
  style.setAttribute('data-st-live-shut', '')
  style.textContent = SHUT
  host.append(style)
}
