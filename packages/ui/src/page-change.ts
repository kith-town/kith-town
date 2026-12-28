// From one page to the next with nothing blank between them: the page left
// stays up until the new one is whole, or for a moment at most, then fades off
// it. `@kithtown/ui/page-change.css` draws it. No framework in it.
//
// Inside an app, around the router's own commit:
//
//   router.startViewTransition = commit => changePage(commit, WAITS)
//
// Into an app from another document, ARRIVAL_SCRIPT goes in the head, inline,
// and the app says when it has drawn:
//
//   pageDrawn(WAITS)
//
// `WAITS` is a selector for what a page wears while its answers are on their
// way (`[data-waiting="held"]`).

/**
 * For every document's head, in an inline `<style>`. The browser looks for it
 * as the body begins, which can be before a stylesheet has arrived, and a page
 * without it by then changes with a hard cut.
 */
export const PAGE_CHANGE_STYLE =
  '@media (prefers-reduced-motion:no-preference){@view-transition{navigation:auto}}'

/** On the document while the page left is held over the new one. */
export const PAGE_HELD = 'data-page-held'

/** A page inside the app has this long to be whole. Its ghosts show after. */
export const CHANGE_MS = 300

/** An app that starts with the page has this long. */
export const ARRIVAL_MS = 600

/**
 * For the head of a document that a script draws, as an inline script: come to
 * from another page of the site, that page stays up until `pageDrawn`, or
 * `ARRIVAL_MS`. Once, so a page the browser kept shows as it was.
 */
export const ARRIVAL_SCRIPT: string = `addEventListener("pagereveal",function(e){if(!e.viewTransition)return;var d=document.documentElement;d.setAttribute("${PAGE_HELD}","");setTimeout(function(){d.removeAttribute("${PAGE_HELD}")},${ARRIVAL_MS})},{once:true})`

/** Which hold is the latest: an older one lets go of nothing. */
let latest = 0

/** Lets go once nothing on the page matches `waits` two frames running: a part may ask as it is drawn. */
function letGoWhenWhole(waits: string, until: number): void {
  latest += 1
  const mine = latest
  let whole = 0
  const look = (): void => {
    if (mine !== latest) return
    whole = document.querySelector(waits) ? 0 : whole + 1
    if (whole < 2 && performance.now() < until) requestAnimationFrame(look)
    else document.documentElement.removeAttribute(PAGE_HELD)
  }
  requestAnimationFrame(look)
}

/** The app has drawn its first page: the one before it goes once nothing here `waits`. */
export function pageDrawn(waits: string): void {
  const letGo = (): void => letGoWhenWhole(waits, performance.now() + ARRIVAL_MS)
  // Drawn before the page was first shown, the hold is still to come: ARRIVAL_SCRIPT hears this first.
  if (document.documentElement.hasAttribute(PAGE_HELD)) letGo()
  else addEventListener('pagereveal', letGo, { once: true })
}

/** When the browser last drew a move back or forward by itself, as a swipe does. */
let swiped = Number.NEGATIVE_INFINITY
if (typeof document !== 'undefined')
  addEventListener(
    'popstate',
    event => {
      if ((event as PopStateEvent).hasUAVisualTransition) swiped = performance.now()
    },
    { capture: true }
  )

/**
 * Makes `update`, which draws another page, a page change: the page left stays
 * up until nothing on the new one matches `waits`, `CHANGE_MS` at most. Where
 * the browser has no view transitions, has just drawn the move itself (a swipe
 * back), or less motion is asked for, it is `update` alone. Resolves once `update` has.
 */
export function changePage(update: () => Promise<void>, waits: string): Promise<void> {
  if (
    typeof document.startViewTransition !== 'function' ||
    performance.now() - swiped < 1000 ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return update()
  const root = document.documentElement
  const change = document.startViewTransition(async () => {
    root.setAttribute(PAGE_HELD, '')
    try {
      await update()
    } finally {
      letGoWhenWhole(waits, performance.now() + CHANGE_MS)
    }
  })
  // Skipped (another page change, a hidden tab): the page has changed all the same.
  change.ready.catch(() => undefined)
  change.finished.catch(() => undefined)
  return change.updateCallbackDone
}
