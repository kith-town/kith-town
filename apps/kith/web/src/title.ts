import { useEffect, useLayoutEffect } from 'react'
import { focusPage } from '@kithtown/ui/focus'
import { say } from '@kithtown/ui/say'

const SITE = 'Kith.town'
/** The front page's, as index.html has it: what the site is, for a search result or a row of tabs. */
const FRONT = `${SITE}: scheduling for tabletop campaigns`
const titled = (name?: string) => (name && name !== SITE ? `${name} · ${SITE}` : FRONT)

/** What the tab says until a page names something of its own. */
let base = FRONT

/**
 * The open route's title, in the tab and in history: "Agenda · Kith.town". Set before
 * any page's own effects, so a page that names a campaign has the last word.
 */
export function useRouteTitle(name: string | undefined): void {
  useLayoutEffect(() => {
    base = titled(name)
    document.title = base
  }, [name])
}

/** A page about one thing, named by it ("The Rust Road · Kith.town") once it is known. */
export function usePageTitle(name: string | undefined): void {
  useEffect(() => {
    if (!name) return
    document.title = titled(name)
    return () => {
      document.title = base
    }
  }, [name])
}

/** What a screen reader was last told it is on. */
let said = ''
let trip = 0

/** Longer than a page's parts are ever held (@kithtown/ui/held). */
const PATIENCE_MS = 5_000

/**
 * After a move inside the site, what a full page load gives a reader for free: the new page's
 * name, said once. A tab or a menu link that is still there keeps the keyboard; only where what was
 * pressed has gone does it start again at the page's own heading. A move that keeps the page's
 * name (a month, a link down the page) says nothing.
 */
export function arrived(): void {
  trip += 1
  const mine = trip
  const since = performance.now()
  const look = () => {
    // Gone on to another page already.
    if (mine !== trip) return
    // A campaign's name comes with its answers.
    const held = document.querySelector('main [data-waiting="held"], main[aria-busy="true"]')
    if (held && performance.now() - since < PATIENCE_MS) {
      requestAnimationFrame(look)
      return
    }
    if (document.title !== said) say(document.title)
    said = document.title
    focusPage()
  }
  // Two frames: the page sets its title once it is drawn.
  requestAnimationFrame(() => requestAnimationFrame(look))
}

/** The first page is read out by the browser, as any page load is. */
export function firstPage(): void {
  said = document.title
}
