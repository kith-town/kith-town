/**
 * Where "Sign in" goes: the shared sign-in page (email, Google or Discord).
 * `to` brings the person back to the page they pressed it on; only a
 * same-origin path is honoured. It is always sent, so a sign-in lands back on
 * Kith.town's page rather than the account page.
 */
export function signInHref(next: string = currentPath()): string {
  return `/sign-in/?${new URLSearchParams({ to: next, ...forSite() })}`
}

/** Where "Create account" goes: the shared page, on its create-an-account view, with `to` as sign-in has. */
export function signUpHref(next: string = currentPath()): string {
  return `/sign-up/?${new URLSearchParams({ to: next, ...forSite() })}`
}

/** The pages that sign somebody in: never where a sign-in comes back to. */
const SIGN_IN_PAGES =
  /^\/(sign-in|sign-up|forgot-password|reset-password|verify-email|add-password|signed-in)\/?$/

function onSignInPage(): boolean {
  return typeof window !== 'undefined' && SIGN_IN_PAGES.test(window.location.pathname)
}

/**
 * This page, or on a sign-in page the one it was already headed for: its own
 * address would nest one sign-in in another, a reset link's token with it.
 */
function currentPath(): string {
  if (typeof window === 'undefined') return '/'
  const { pathname, search } = window.location
  return onSignInPage() ? (new URLSearchParams(search).get('to') ?? '/') : pathname + search
}

/** Something the address of a sign-in page carries. */
export const signInQuery = (name: 'to' | 'site' | 'with'): string | null =>
  new URLSearchParams(window.location.search).get(name)

/** The game site a sign-in page was opened for (`?site=`), kept from one to the next. */
function forSite(): { site?: string } {
  if (!onSignInPage()) return {}
  const site = new URLSearchParams(window.location.search).get('site')
  return site ? { site } : {}
}

/**
 * One click from a signup button to signed up: signed out, the button has you make an
 * account, or sign in to yours, with what you pressed riding along in `next`, and the page finishes
 * the signup when you come back. `for` names the listing so a page with
 * several cards finishes only the one pressed.
 */
export function signUpThroughSignIn(
  listing: { kind: string; id: string },
  path: string = currentPath()
): string {
  const url = new URL(path, 'https://kith.invalid')
  url.searchParams.set('signup', 'in')
  url.searchParams.set('for', `${listing.kind}:${listing.id}`)
  url.searchParams.delete('signin')
  return signUpHref(url.pathname + url.search)
}

/** Where "Run a campaign" goes, on the way in as after it. */
export const RUN_ONE = '/campaigns?show=run'

/** What signing in is on the way to, read from its `to`: joining a campaign, or running one. */
export function wayTo(to: string | null): { run: true } | { campaign: string } | null {
  if (to === RUN_ONE || to === '/games?show=run') return { run: true }
  if (!to?.startsWith('/')) return null
  try {
    const { pathname, searchParams } = new URL(to, 'https://kith.invalid')
    // Any of the campaign's tabs: signed out, each shows the same page.
    const slug = /^\/(?:campaigns|games)\/([^/]+)(?:\/[^/]+)?\/?$/.exec(pathname)?.[1]
    if (!slug || searchParams.get('signup') !== 'in') return null
    return { campaign: decodeURIComponent(slug) }
  } catch {
    // Not an address: the form goes nowhere it doesn't know either.
    return null
  }
}

/** Whether a sign-in brought back an ask to join this listing. */
export function pendingSignup(listing: { kind: string; id: string }): boolean {
  if (typeof window === 'undefined') return false
  const params = new URLSearchParams(window.location.search)
  return params.get('for') === `${listing.kind}:${listing.id}` && params.get('signup') === 'in'
}

/** Take the sign-in leftovers off the address bar, so a reload doesn't repeat them. */
export function clearSignupParams(): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  for (const key of ['signup', 'for', 'signin']) url.searchParams.delete(key)
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}

/**
 * What somebody signed out wrote to a GM, kept in this browser until sign-in brings them
 * back and it is sent. Not only this tab: confirming an email address opens another.
 */
const ASK_MESSAGE = 'kith_ask_message'

export function keepAskMessage(listing: { kind: string; id: string }, message: string): void {
  try {
    if (message)
      localStorage.setItem(
        ASK_MESSAGE,
        JSON.stringify({ for: `${listing.kind}:${listing.id}`, message })
      )
    else localStorage.removeItem(ASK_MESSAGE)
  } catch {
    // Private mode: the ask still goes, without it.
  }
}

/** Reads it once: it is gone after. */
export function takeAskMessage(listing: { kind: string; id: string }): string {
  try {
    const kept = JSON.parse(localStorage.getItem(ASK_MESSAGE) ?? 'null') as {
      for?: unknown
      message?: unknown
    } | null
    if (kept?.for !== `${listing.kind}:${listing.id}`) return ''
    localStorage.removeItem(ASK_MESSAGE)
    return typeof kept.message === 'string' ? kept.message : ''
  } catch {
    return ''
  }
}
