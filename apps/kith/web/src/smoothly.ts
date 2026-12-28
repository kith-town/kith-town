import type { AnyRouter } from '@tanstack/react-router'
import { changePage } from '@kithtown/ui/page-change'

/** What a page wears until its first answers are in (`useTogether`), or while nobody knows who is looking. */
const WAITS = '[data-waiting="held"], main[aria-busy="true"]'

/**
 * The page left stays up until the next one is whole. A change on the same page (a month, a
 * filter, a link down it) is just drawn, and so is the first page.
 */
export function smoothly(router: AnyRouter): void {
  router.startViewTransition = commit => {
    const from = router.state.resolvedLocation?.pathname
    return from === undefined || from === router.latestLocation.pathname
      ? commit()
      : changePage(commit, WAITS)
  }
}
