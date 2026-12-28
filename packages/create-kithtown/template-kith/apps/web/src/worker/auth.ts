/**
 * Sign-in (`kithtown/worker/auth`), with accounts and sessions in D1.
 * `src/pages/auth/[...path].ts` serves it. Accounts are Kith.town's: this site signs in through it,
 * on its own pages (`src/pages/sign-in.astro`), and ties each account here to the one there.
 *
 * - `GET /auth/hand-off/?from=kith&sign-in=1&to=` signs in with the Kith.town account and comes
 *   back to `to`, a path here.
 * - `GET /auth/sign-in/?to=` goes to Discord instead: the only way in on a local build.
 * - `GET /auth/session/` says who is signed in, or 401.
 * - `POST /auth/sign-out/` and `POST /auth/delete-account/` do what they say.
 * - `GET /auth/export-account/` is the account as one JSON file.
 */
import type { KithBinding } from 'kithtown/client'
import { type Auth, createAuth } from 'kithtown/worker/auth'
import { d1Sql } from 'kithtown/worker/d1'
import { HAND_OFF, SIGN_IN_PAGES } from '../lib/kith'
import { exportCampaigns, forgetCampaigns } from './campaigns'

/** The Worker's bindings and secrets (`cloudflare.config.ts`), as its routes read them. */
export interface SiteEnv {
  readonly ASSETS: Fetcher
  readonly SHARED: D1Database
  readonly ERROR_REPORT_LIMIT: RateLimit
  /** Kith.town's gateway. Unbound, on a local build, a campaign is the site's own. */
  readonly KITH?: KithBinding
  /** The Discord application's OAuth client. Unset, `/auth/sign-in/` answers 503. */
  readonly DISCORD_CLIENT_ID?: string
  readonly DISCORD_CLIENT_SECRET?: string
}

/** The site's sign-in. `authOf(env).identityOf(request)` tells any route who is calling. */
export function authOf(env: SiteEnv): Auth {
  const { DISCORD_CLIENT_ID: clientId, DISCORD_CLIENT_SECRET: clientSecret } = env
  return createAuth({
    sql: d1Sql(env.SHARED),
    discord: clientId && clientSecret ? { clientId, clientSecret } : undefined,
    // Never the player's email address: src/pages/privacy.astro says so.
    scopes: ['identify'],
    cookiePrefix: '{{worker}}',
    frontDoor: '/campaigns/',
    handOff: {
      ...HAND_OFF,
      ownSignIn: SIGN_IN_PAGES.signIn,
      health: '/healthz',
      ...(env.KITH ? { relay: env.KITH } : {})
    },
    // What the site saves next is deleted and exported here too, so a player can always take it
    // or remove it.
    removeAccount: who => forgetCampaigns(env, who),
    exportAccount: async who => ({ campaigns: await exportCampaigns(env, who) })
  })
}
