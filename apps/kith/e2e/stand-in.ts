import type { Page, Route } from '@playwright/test'

/** What a signed-in browser hears from `/api/v1`, with no account behind it. */
export const SIGNED_IN = {
  signedIn: true,
  user: { id: 'person-1', name: 'Ada', avatarUrl: null },
  discord: false,
  organiser: false,
  server: 'member',
  invite: null,
  runsTable: false,
  circlesRun: 0,
  placed: true
}

type Answer = object | ((route: Route) => unknown)
export type Answers = Record<string, Answer>

/** The Worker reads a campaign's name to serve its page, and the specs' own D1 is empty: the plain page. */
export const plainPages = (page: Page): Promise<unknown> =>
  page.route(/^https?:\/\/[^/]+\/campaigns\//, async route => {
    if (!route.request().isNavigationRequest()) return route.continue()
    const plain = await route.fetch({ url: new URL('/', route.request().url()).href })
    return route.fulfill({ response: plain })
  })

/**
 * Answers `/api/v1` from a list keyed `GET /path`, for the pages and failures
 * a signed-out visitor to the real Worker can't reach. A path not listed is a 404.
 */
export async function standIn(page: Page, answers: Answers): Promise<void> {
  await plainPages(page)
  await page.route('**/api/v1/**', route => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/v1', '')
    const answer = answers[`${request.method()} ${path}`]
    if (typeof answer === 'function') return (answer as (route: Route) => unknown)(route)
    if (answer !== undefined) return route.fulfill({ json: answer })
    return route.fulfill({
      status: 404,
      json: { error: { code: 'not_found', message: 'No such route.' } }
    })
  })
}

/** The Worker failing, as it answers when its database is gone. */
export const failed = (route: Route): Promise<void> =>
  route.fulfill({
    status: 500,
    json: { error: { code: 'internal', message: "Something went wrong on Kith.town's side." } }
  })
