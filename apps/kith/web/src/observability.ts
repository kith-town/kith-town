/**
 * Browser error reporting for the dashboard and public pages, on the
 * Kith Framework (`@kithtown/worker/errors/browser`).
 *
 * Cloudflare has no browser error tracking, so the page posts its errors to
 * its own Worker at `ERROR_REPORT_PATH` (`handleErrorReport` in
 * src/http/app.ts), which logs each one as an `Error` for Workers Issues.
 * Reported: uncaught errors, unhandled rejections, and a code-split chunk that
 * failed to load after a deploy, which also reloads the page once.
 *
 * Never sent: the page's query or hash, anything a player wrote. Production
 * builds only; it never throws and never retries.
 */
import {
  ABANDONED_VIEW_TRANSITIONS,
  createBrowserObservability,
  ERROR_REPORT_PATH
} from '@kithtown/worker/errors/browser'

const observability = createBrowserObservability({
  // The browser abandoning its own view transition is not Kith's to fix.
  ignoreErrors: ABANDONED_VIEW_TRANSITIONS
})

/** Starts reporting in a production build; call once, before the app renders. */
export function initObservability(): void {
  if (!import.meta.env.PROD) return
  observability.init({ endpoint: ERROR_REPORT_PATH })
  observability.installChunkRecovery()
}

/** Reports a caught error; a no-op in dev and before init. */
export const captureException = observability.captureException
