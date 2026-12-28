/** What the site and Kith.town are to each other: the same words in the Worker and on its pages. */
import { GAME } from 'game-reference/game'
import { KITH_SITE } from 'kithtown/kith/core'

/** What Kith.town calls this site, in its list of sites and in the `KITH` binding. It never changes. */
export const SITE_ID = '{{worker}}'

/** The one host Kith.town hands visitors back to: a local build signs in with Discord. */
export const SITE_HOST: string = new URL(GAME.site).host

/** The site's sign-in through Kith.town (`handOff` in src/worker/auth.ts). */
export const HAND_OFF = {
  self: SITE_ID,
  sites: { kith: `${KITH_SITE}/auth/hand-off/` },
  trusts: 'kith',
  // Somebody without Discord has the same name here as there, so Kith.town's calls find them.
  centralNames: true
} as const

/** The site's own sign-in pages, for a Kith.town account. */
export const SIGN_IN_PAGES = {
  signIn: '/sign-in/',
  signUp: '/sign-up/',
  reset: '/reset-password/'
} as const

/** Where a "Sign in" link goes, to come back to `to`. */
export const signInFor = (to: string, hostname: string): string =>
  hostname === SITE_HOST
    ? `/auth/hand-off/?from=kith&sign-in=1&to=${encodeURIComponent(to)}`
    : `/auth/sign-in/?to=${encodeURIComponent(to)}`
