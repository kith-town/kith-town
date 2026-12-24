// A page changed in place, by a client router: what a full page load gives a
// reader for free. The tab gets the new page's name, a screen reader hears it
// once, and the keyboard starts at the new page's heading.
//
//   const page = arrivals({ site: 'Duality.town' })
//   router.beforeEach(() => page.leave())
//   router.afterEach(() => page.arrive('Pell Lanterly'))
//   page.name('Gear', 'Pell Lanterly')   // a tab: names it, moves nothing
import { focusWords } from './focus'
import { say } from './say'

/** A heading still not new after this many milliseconds is taken as it is. */
const PATIENCE = 2000

export interface ArrivalOptions {
  /** The site's name, last in every title: "Gear · Pell Lanterly · Duality.town". */
  readonly site: string
  /** The new page's heading. Default the first `h1` in a `<main>`. */
  readonly heading?: () => HTMLElement | null
}

export interface Arrivals {
  /** Names the page and its tab, the most particular name first. Moves no focus, so a pressed tab keeps it. */
  readonly name: (...names: readonly string[]) => void
  /** Before the change: remembers the heading being left. */
  readonly leave: () => void
  /**
   * After it: waits for a heading that is new, then says the title and moves
   * focus there, unless the page put it somewhere itself. With no names the
   * title is the one the page set. Call it for a new page only, never for a
   * change of query, hash or tab.
   */
  readonly arrive: (...names: readonly string[]) => void
}

function firstHeading(): HTMLElement | null {
  return document.querySelector<HTMLElement>('main h1')
}

/** Whether the new page has put focus somewhere on purpose: a field, a dialog. Not on what was pressed to get here. */
function placed(pressed: Element | null): boolean {
  const active = document.activeElement
  if (
    active === null ||
    active.localName === 'h1' ||
    active === document.body ||
    active === pressed
  )
    return false
  return active.closest('main, dialog, [role$="dialog"], st-dialog, st-confirm') !== null
}

export function arrivals({ site, heading = firstHeading }: ArrivalOptions): Arrivals {
  let left:
    | {
        readonly element: HTMLElement | null
        readonly words: string
        readonly pressed: Element | null
      }
    | undefined
  let trip = 0
  const name = (...names: readonly string[]): void => {
    document.title = [...names, site].join(' · ')
  }
  return {
    name,
    leave() {
      const element = heading()
      left = { element, words: element?.textContent ?? '', pressed: document.activeElement }
    },
    arrive(...names) {
      if (names.length > 0) name(...names)
      trip += 1
      const mine = trip
      const from = left
      left = undefined
      const since = performance.now()
      const look = (): void => {
        // Gone on to another page already.
        if (mine !== trip) return
        const now = heading()
        const fresh = now !== null && (now !== from?.element || now.textContent !== from.words)
        if (!fresh && performance.now() - since < PATIENCE) {
          requestAnimationFrame(look)
          return
        }
        say(document.title)
        if (now !== null && !placed(from?.pressed ?? null)) focusWords(now)
      }
      requestAnimationFrame(look)
    }
  }
}
