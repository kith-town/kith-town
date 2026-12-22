/**
 * Sign-in (`kithtown/worker/auth`), with accounts and sessions in D1.
 * `src/pages/auth/[...path].ts` serves it.
 *
 * - `GET /auth/sign-in/?to=` goes to Discord and back to `to`, a path here.
 * - `GET /auth/session/` says who is signed in, or 401.
 * - `POST /auth/sign-out/` and `POST /auth/delete-account/` do what they say.
 * - `GET /auth/export-account/` is the account as one JSON file.
 */
import { type Auth, createAuth } from 'kithtown/worker/auth'
import { d1Sql } from 'kithtown/worker/d1'

/** The bindings (`worker-configuration.d.ts`) and the secrets, which wrangler can't see. */
export type SiteEnv = Env & {
  /** The Discord application's OAuth client. Unset, sign-in answers 503. */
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
    frontDoor: '/build/',
    // Nothing is saved for an account yet. What the site saves next is deleted and
    // exported here too, so a player can always take it or remove it.
    removeAccount: async () => null,
    exportAccount: async () => ({})
  })
}
