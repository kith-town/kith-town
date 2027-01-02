// A linked campaign's Kith.town side, as a game site's page keeps it: read when
// the page opens, again each minute while it is looked at and as the reader
// comes back, and replaced by whatever they save. The same rules on every site,
// with no element and no framework in it, so a page can say on the tab's name
// that an answer is wanted before the tab itself (`<st-kith-tab>`) is loaded.
//
//   const side = new KithSideReader({
//     read: again => call('kith.table', { again }),
//     answer: (sessionId, intent) => call('kith.answer', { sessionId, intent }),
//     hide: hidden => call('kith.hide', { hidden })
//   })
//   useSyncExternalStore(side.subscribe, side.snapshot, side.snapshot)
//
// Keep one for a campaign and a reader: another campaign, another reader object.
// It asks only while something is subscribed to it.
import type { CampaignCardAnswer, CampaignCardWaiting } from '../internal/campaign-card-data'
import type { MemberTable } from '../internal/campaign-card-member'

/** The Kith campaign as a site's Worker reads it (`ManagedTable` from `@kithtown/client`). */
export interface KithSideTable extends MemberTable {
  readonly next: (NonNullable<MemberTable['next']> & { readonly sessionId: string }) | null
}

/** What a site answers of a campaign's Kith.town side: the campaign there, or why there is none. */
export interface KithSide {
  readonly table: KithSideTable | null
  /** Its GM hid the tab from everyone here; it is still run on Kith.town. */
  readonly hidden?: boolean | undefined
  /** Its GM took it off Kith.town, where a site ever allowed that. */
  readonly off?: boolean | undefined
  readonly why?: Exclude<CampaignCardWaiting, 'loading'> | undefined
  /** Kith.town's own words for refusing this reader a seat. */
  readonly says?: string | undefined
}

/** The site's ways to its own Worker. Each throws an Error whose message is for the reader. */
export interface KithSideCalls<Side extends KithSide = KithSide> {
  /** Reads it. `again` for every read after the first: one nobody asked for. */
  readonly read: (again: boolean) => Promise<Side>
  /** The reader's answer for a session; what the side is after it. */
  readonly answer: (sessionId: string, answer: CampaignCardAnswer) => Promise<Side>
  /** Hides the tab from everyone here, or shows it again. Only for its GM. */
  readonly hide?: ((hidden: boolean) => Promise<Side>) | undefined
  /** The side as last read on an earlier page, to draw until this one is. */
  readonly last?: Side | undefined
}

/** Fired on `window` as an answer is saved, for a count of what waits (`<st-waiting>`). */
export const KITH_ANSWERED = 'st-kith-answered'

/** What is known of it: neither until the first answer, `failed` only while nothing was ever read. */
export interface KithSideSnapshot<Side extends KithSide = KithSide> {
  readonly side?: Side
  readonly failed?: string
}

/** How often it is read again on a page being looked at: a schedule changes on Kith.town meanwhile. */
const AGAIN_MS = 60_000
/** When one Kith.town is still setting up is read again: a new campaign is linked just after it is made. */
const SETUP_MS: readonly number[] = [5_000, 15_000]

const looking = (): boolean => document.visibilityState === 'visible'
const online = (): boolean => navigator.onLine !== false

export class KithSideReader<Side extends KithSide = KithSide> {
  readonly #calls: KithSideCalls<Side>
  readonly #listeners = new Set<() => void>()
  #now: KithSideSnapshot<Side>
  /** Counts asks and saves, so only the newest answer is kept. */
  #turn = 0
  #clock: ReturnType<typeof setInterval> | undefined
  #setup: ReturnType<typeof setTimeout>[] = []

  constructor(calls: KithSideCalls<Side>) {
    this.#calls = calls
    this.#now = calls.last === undefined ? {} : { side: calls.last }
  }

  /** Whether its GM's control may be drawn. */
  get canHide(): boolean {
    return this.#calls.hide !== undefined
  }

  /** What is known now: the same object until something changes. */
  readonly snapshot = (): KithSideSnapshot<Side> => this.#now

  /** Hears of each change, and reads while anybody does. Returns the function that stops it. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    if (this.#listeners.size === 1) this.#start()
    return () => {
      if (this.#listeners.delete(listener) && this.#listeners.size === 0) this.#stop()
    }
  }

  /** Reads it now, after it could not be read. */
  readonly again = (): Promise<void> => this.#read(false)

  /** Saves the reader's answer for the next session. Throws what the site's call does. */
  answer(answer: CampaignCardAnswer): Promise<void> {
    const next = this.#now.side?.table?.next
    if (!next) return Promise.resolve()
    return this.#save(
      () => this.#calls.answer(next.sessionId, answer),
      side =>
        side.table?.next?.sessionId === next.sessionId
          ? { ...side, table: { ...side.table, next: { ...side.table.next, myIntent: answer } } }
          : side
    ).then(() => {
      if (typeof window !== 'undefined') window.dispatchEvent(new Event(KITH_ANSWERED))
    })
  }

  /** Hides the tab from everyone here, or shows it. Throws what the site's call does. */
  async hide(hidden: boolean): Promise<void> {
    const { hide } = this.#calls
    if (hide !== undefined) await this.#save(() => hide(hidden))
  }

  /** `taken` is what was up, with what was saved in it. */
  async #save(work: () => Promise<Side>, taken = (up: Side): Side => up): Promise<void> {
    // A read that set out before this is older than what it saves.
    this.#turn += 1
    try {
      const side = await work()
      this.#turn += 1
      const before = this.#now.side
      // Taken, though Kith.town went away before it could be read back: what is up stands.
      const unread = before?.table && side.table === null && side.why === 'away'
      this.#put({ side: unread ? taken(before) : side })
    } catch (error) {
      this.#turn += 1
      throw error
    }
  }

  /** It has read once: what it shows is newer than `last`. */
  #hasRead = false

  async #read(look: boolean): Promise<void> {
    this.#turn += 1
    const turn = this.#turn
    try {
      const side = await this.#calls.read(look)
      if (turn !== this.#turn) return
      this.#hasRead = true
      // Kith.town away for a moment takes nothing off the page.
      if (look && side.why === 'away' && this.#now.side?.table) return
      this.#put({ side })
    } catch (error) {
      if (turn !== this.#turn || this.#now.side !== undefined) return
      this.#put({ failed: error instanceof Error ? error.message : String(error) })
    }
  }

  #put(now: KithSideSnapshot<Side>): void {
    const settingUp = this.#now.side?.why === 'setup'
    this.#now = now
    if (now.side?.why !== 'setup') this.#endSetup()
    else if (!settingUp && this.#listeners.size > 0) this.#watchSetup()
    for (const listener of [...this.#listeners]) listener()
  }

  readonly #look = (): void => {
    if (looking() && online()) void this.#read(this.#now.side !== undefined)
  }

  readonly #tick = (): void => {
    // Hidden, there is nothing to keep up: only the reader coming back asks whether it still is.
    if (!this.#now.side?.hidden) this.#look()
  }

  #watchSetup(): void {
    this.#endSetup()
    this.#setup = SETUP_MS.map(after => setTimeout(this.#look, after))
  }

  #endSetup(): void {
    for (const timer of this.#setup) clearTimeout(timer)
    this.#setup = []
  }

  #start(): void {
    if (typeof document === 'undefined') return
    // Come back to: what was read stands while Kith.town is away for a moment.
    void this.#read(this.#hasRead)
    if (this.#now.side?.why === 'setup') this.#watchSetup()
    this.#clock = setInterval(this.#tick, AGAIN_MS)
    document.addEventListener('visibilitychange', this.#look)
    window.addEventListener('online', this.#look)
  }

  #stop(): void {
    // An answer on its way is still the newest there is: it is kept for whoever subscribes next.
    clearInterval(this.#clock)
    this.#endSetup()
    document.removeEventListener('visibilitychange', this.#look)
    window.removeEventListener('online', this.#look)
  }
}

/** Whether the next session still asks this reader if they are coming: for the tab's own name. */
export function kithAnswerWanted(side: KithSide | undefined): boolean {
  const next = side?.table?.next
  return (
    next != null && next.canAnswer && next.myIntent === null && next.startsAt * 1000 > Date.now()
  )
}
