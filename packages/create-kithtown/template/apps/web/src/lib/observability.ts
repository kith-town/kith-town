/**
 * Browser error reporting: the page posts its errors to the site's own Worker,
 * which logs each for Workers Issues. Production builds only. Never sent: the
 * page's query or hash, or anything a player wrote.
 */
import {
  ABANDONED_VIEW_TRANSITIONS,
  createBrowserObservability,
  ERROR_REPORT_PATH
} from 'kithtown/worker/errors/browser'

const observability = createBrowserObservability({ ignoreErrors: [...ABANDONED_VIEW_TRANSITIONS] })

/** Starts reporting; `Base.astro` calls it once per page. */
export function initBrowserObservability(): void {
  if (!import.meta.env.PROD) return
  observability.init({ endpoint: ERROR_REPORT_PATH, release: import.meta.env.PUBLIC_COMMIT_REF })
  observability.installChunkRecovery()
}

/** Reports a caught error. */
export const captureException = observability.captureException
