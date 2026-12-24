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
export type SignupAction = 'in' | 'interested'

export function signUpThroughSignIn(
  listing: { kind: string; id: string },
  action: SignupAction,
  path: string = currentPath()
): string {
  const url = new URL(path, 'https://kith.invalid')
  url.searchParams.set('signup', action)
  url.searchParams.set('for', `${listing.kind}:${listing.id}`)
  url.searchParams.delete('signin')
  return signUpHref(url.pathname + url.search)
}

/** Where "Run a campaign" goes, on the way in as after it. */
export const RUN_ONE = '/games?show=run'

/** What signing in is on the way to, read from its `to`: joining a campaign, or running one. */
export function wayTo(
  to: string | null
): { run: true } | { campaign: string; action: SignupAction } | null {
  if (to === RUN_ONE) return { run: true }
  if (!to?.startsWith('/')) return null
  try {
    const { pathname, searchParams } = new URL(to, 'https://kith.invalid')
    // Any of the campaign's tabs: signed out, each shows the same page.
    const slug = /^\/games\/([^/]+)(?:\/[^/]+)?\/?$/.exec(pathname)?.[1]
    const action = searchParams.get('signup')
    if (!slug || (action !== 'in' && action !== 'interested')) return null
    return { campaign: decodeURIComponent(slug), action }
  } catch {
    // Not an address: the form goes nowhere it doesn't know either.
    return null
  }
}

/** The signup a sign-in brought back for this listing, if any. */
export function pendingSignup(listing: { kind: string; id: string }): SignupAction | undefined {
  if (typeof window === 'undefined') return undefined
  const params = new URLSearchParams(window.location.search)
  if (params.get('for') !== `${listing.kind}:${listing.id}`) return undefined
  const action = params.get('signup')
  return action === 'in' || action === 'interested' ? action : undefined
}

/** Sign-in came back without finishing (Cancel on Discord's page). */
export function signInCancelled(): boolean {
  return (
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('signin') === 'cancelled'
  )
}

/** Take the sign-in leftovers off the address bar, so a reload doesn't repeat them. */
export function clearSignupParams(): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  for (const key of ['signup', 'for', 'signin']) url.searchParams.delete(key)
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}

/**
 * Pressing a signup button signed out leaves a note in this tab. Coming back
 * to the page still signed out (the Back button, say) with the note there is
 * how the page knows somebody fell off sign-in, and offers the fallback.
 */
const LEFT_FOR_SIGN_IN = 'kith_left_for_sign_in'

export function noteLeftForSignIn(listing: { kind: string; id: string }): void {
  try {
    sessionStorage.setItem(LEFT_FOR_SIGN_IN, `${listing.kind}:${listing.id}`)
  } catch {
    // Private mode: the cancel redirect still offers the fallback.
  }
}

export function leftForSignIn(listing: { kind: string; id: string }): boolean {
  try {
    return sessionStorage.getItem(LEFT_FOR_SIGN_IN) === `${listing.kind}:${listing.id}`
  } catch {
    return false
  }
}

export function forgetLeftForSignIn(): void {
  try {
    sessionStorage.removeItem(LEFT_FOR_SIGN_IN)
  } catch {
    // nothing to forget
  }
}
