/**
 * Every address the site has a page at, or sends on to one: the routes of web/src/router.tsx,
 * written as it writes them. The Worker answers 404 for any other (src/http/site-page.ts), so a
 * route added there is added here: test/site-pages.test.ts fails until it is.
 *
 * `/how-to-use/$topic` is the one left out: each topic is a file of its own, so an address with
 * no file is no topic.
 */
export const SITE_PAGES = [
  '/',
  '/find',
  '/games',
  '/games/$',
  '/campaigns',
  '/campaigns/$slug',
  '/campaigns/$slug/party',
  '/campaigns/$slug/sessions',
  '/campaigns/$slug/sessions/$sessionId',
  '/campaigns/$slug/wiki',
  '/campaigns/$slug/wiki/$page',
  '/campaigns/$slug/safety',
  '/campaigns/$slug/surveys',
  '/campaigns/$slug/surveys/$surveyId',
  '/campaigns/$slug/settings',
  '/campaigns/$slug/settings/$part',
  '/campaigns/$slug/$page',
  '/inbox',
  '/agenda',
  '/tables',
  '/tables/$id',
  '/tables/$id/$',
  '/people',
  '/surveys/$id',
  '/circles',
  '/circles/$id',
  '/circles/$id/games',
  '/circles/$id/settings',
  '/circles/$id/changes',
  '/account',
  '/coc',
  '/changelog',
  '/rules',
  '/profile',
  '/table/$kind/$id',
  '/table/$kind/$id/$slug',
  '/slideshow',
  '/c/$slug',
  '/about',
  '/privacy',
  '/how-to-use',
  '/feedback',
  '/join/$kind/$id',
  '/invite/$code',
  '/signed-in',
  '/sign-in',
  '/sign-up',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/add-password'
] as const

/**
 * The pages people open by hand or from a bookmark, each built as a file of its own
 * (web/vite.config.ts), so it is served near the reader without waking the Worker.
 */
export const PAGES_WITH_A_FILE = [
  '/campaigns',
  '/inbox',
  '/agenda',
  '/people',
  '/account',
  '/coc',
  '/changelog',
  '/slideshow',
  '/feedback'
] as const satisfies readonly (typeof SITE_PAGES)[number][]

/** As the router matches: capitals and a slash at the end make no difference. */
const PATTERNS = SITE_PAGES.map(page => {
  const parts = page
    .split('/')
    .slice(1)
    .map(part => (part === '$' ? '.*' : part.startsWith('$') ? '[^/]+' : part))
  return new RegExp(`^/${parts.join('/')}/?$`, 'i')
})

/** Whether the site has a page at this path. */
export function isSitePage(pathname: string): boolean {
  return PATTERNS.some(pattern => pattern.test(pathname))
}
