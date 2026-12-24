import { useEffect, useLayoutEffect } from 'react'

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
