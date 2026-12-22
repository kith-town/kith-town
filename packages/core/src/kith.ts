// Kith.town's own side of the privacy and settings words (`@kithtown/core/kith`,
// `kithtown/kith/core`): where its account and policy are, for a site that signs
// in through it. The general words, for any central account, are ./privacy's.
import type { AccountSettings, CentralAccount } from './privacy'
import { accountSettings } from './privacy'

/** Set by a build (`define` in Vite or wrangler) that talks to another Kith.town: a staging site. */
declare const KITH_ORIGIN: string | undefined

/**
 * Kith.town as this build reaches it: `https://kith.town`, unless the build names another as
 * `KITH_ORIGIN`, a bundler `define` or, for pages rendered under Node, an environment variable.
 */
export const KITH_SITE: string =
  (typeof KITH_ORIGIN === 'string' && KITH_ORIGIN) ||
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.KITH_ORIGIN ||
  'https://kith.town'

/** Kith.town's Account page: sign-ins, email, reminders, notification channels, data. */
export const KITH_ACCOUNT_URL: string = `${KITH_SITE}/account`
/** Kith.town's own privacy policy. */
export const KITH_PRIVACY_URL: string = `${KITH_SITE}/privacy`

/** Kith.town's account as `privacyBasics`' `signIn`, for a site that signs in through it. */
export const KITH_ACCOUNT: CentralAccount = { name: 'Kith.town', url: KITH_ACCOUNT_URL }

/** What `site`'s settings page shows for what lives on Kith.town. */
export function kithAccountSettings(site: string): AccountSettings {
  return accountSettings(site, KITH_ACCOUNT)
}

/**
 * Where a site signing in through Kith.town sends the browser once it has
 * signed the player out: `location.assign(kithSignOutHref('salvageunion', '/'))`.
 * A Discord or Google sign-in there left the browser signed in on Kith.town
 * too, which would sign the next person straight back in; this ends that one
 * and comes back to `to`, a path on the site. `site` is its hand-off's `self`.
 * A page load, never a `fetch`: a background request carries no cookie of Kith.town's.
 */
export function kithSignOutHref(site: string, to: string = '/'): string {
  return `${KITH_SITE}/auth/sign-out-from/?${new URLSearchParams({ for: site, to })}`
}
