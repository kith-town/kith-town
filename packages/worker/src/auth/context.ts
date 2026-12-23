// The one context every part of the sign-in reads (see ./auth.ts).
import type { SignInTables } from './store'
import { SIGN_IN_TABLES, signInTables } from './store'
import {
  AUTH_PATHS,
  type AuthConfig,
  type AuthPaths,
  GOOGLE_ROUTES,
  PASSWORD_ROUTES
} from './auth-config'
import { LINKED_COOKIE, directoryOf } from './auth-shared'

/**
 * What every part of the sign-in reads: the site's config with its paths
 * resolved, and the cookie names and paths made from it. `createAuth` makes
 * one; each route takes it as its first argument.
 */
export interface AuthCtx {
  readonly config: AuthConfig
  readonly paths: AuthPaths
  readonly tables: SignInTables
  readonly frontDoor: string
  readonly sessionCookie: string
  /** Signed out of this site on purpose, until the next sign-in here (`leaveForSibling`). */
  readonly leftCookie: string
  readonly oauthCookie: string
  /** The hand-off's directory, as the OAuth cookie's. */
  readonly handOffPath: string
  readonly oauthPath: string
  readonly googleCookie: string
  /** The Google state cookie's path: its callback's folder, wherever the site puts it. */
  readonly googlePath: string
  readonly linkedCookie: string
  readonly freshCookie: string
  /** Discord ids that are the site's admins. */
  readonly admins: ReadonlySet<string>
  readonly now: () => number
}

/** The context a site's config makes. */
export function authContext(config: AuthConfig): AuthCtx {
  const given = config.paths ?? AUTH_PATHS
  // An opt-in a site turns on is answered at its default path when its own paths name none.
  const paths: AuthPaths = {
    ...given,
    exportAccount:
      given.exportAccount ?? (config.exportAccount ? AUTH_PATHS.exportAccount : undefined),
    activity: given.activity ?? (config.activity ? AUTH_PATHS.activity : undefined),
    testSignIn: given.testSignIn ?? (config.testSignIn ? AUTH_PATHS.testSignIn : undefined),
    ...Object.fromEntries(
      PASSWORD_ROUTES.map(name => [
        name,
        given[name] ?? (config.password ? AUTH_PATHS[name] : undefined)
      ])
    ),
    handOff: given.handOff ?? (config.handOff ? AUTH_PATHS.handOff : undefined),
    detach: given.detach ?? (config.password || config.google ? AUTH_PATHS.detach : undefined),
    ...Object.fromEntries(
      GOOGLE_ROUTES.map(name => [
        name,
        given[name] ?? (config.google ? AUTH_PATHS[name] : undefined)
      ])
    )
  }
  return {
    config,
    paths,
    tables: signInTables(config.tables ?? SIGN_IN_TABLES),
    frontDoor: config.frontDoor ?? '/',
    sessionCookie: `${config.cookiePrefix}_session`,
    leftCookie: `${config.cookiePrefix}_left`,
    oauthCookie: `${config.cookiePrefix}_oauth`,
    // Matched with or without its closing slash, and a cookie for `/a/b/` is not sent to `/a/b`.
    handOffPath: paths.handOff === undefined ? '/' : directoryOf(paths.handOff),
    oauthPath: directoryOf(paths.callback),
    googleCookie: `${config.cookiePrefix}_google`,
    googlePath: directoryOf(paths.googleCallback ?? AUTH_PATHS.googleCallback ?? '/'),
    linkedCookie: `${config.cookiePrefix}_${LINKED_COOKIE}`,
    freshCookie: `${config.cookiePrefix}_fresh`,
    admins: new Set(
      (config.adminIds ?? '')
        .split(',')
        .map(id => id.trim())
        .filter(Boolean)
    ),
    now: () => (config.now ?? Date.now)()
  }
}
