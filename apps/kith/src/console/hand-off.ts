import { AUTH_PATHS, type Auth, cloudflareMailer, createAuth } from '@kithtown/worker/auth'
import { d1Sql } from '@kithtown/worker/d1'
import type { Env } from '../env.ts'
import { HAND_OFF_SITE_NAMES, HAND_OFF_SITES } from '../hand-off-sites.ts'
import { deleteUserData } from '../privacy/delete.ts'
import { exportUserData } from '../privacy/export.ts'
import { personOfAccount, SIGN_IN_TABLES } from './session.ts'

/**
 * Sign in with Kith: Kith is the central account, and the game sites (vassal
 * sites) sign their visitors in through it. A site's "Sign in with Kith" (or a
 * link from Kith) runs the kit's hand-off (`@kithtown/worker/auth`, `handOff`):
 * the site asks `HAND_OFF_PATH` here for a one-minute pass for whoever is
 * signed in to Kith, and redeems it from its own Worker. Kith only gives; it
 * trusts no site's sign-in.
 */
export const HAND_OFF_PATH = AUTH_PATHS.handOff ?? '/auth/hand-off/'

/**
 * Where a visitor signed out of Kith signs in when a site's button sent them:
 * given `site` (which site, so the page can say so) and `to` (the hand-off,
 * resumed once signed in).
 */
export const SIGN_IN_PAGE = '/sign-in/'

/** Whether Google's client is set, so it can sign in or be linked. */
export const googleOffered = (env: Env): boolean =>
  Boolean(env.GOOGLE_SIGN_IN_CLIENT_ID && env.GOOGLE_SIGN_IN_CLIENT_SECRET)

/** The sign-ins the shared sign-in page offers (`methods`), as JSON. */
export const SIGN_IN_METHODS_PATH = '/auth/methods/'

/** Where an account born by email or Google is shown, signed out of and deleted. */
export const SIGNED_IN_PAGE = '/signed-in/'

/** The kit's sign-in routes Kith answers, besides the hand-off. */
export const KIT_AUTH_PATHS: string[] = (
  [
    'signUp',
    'passwordSignIn',
    'forgotPassword',
    'resetPassword',
    'verifyEmail',
    'changePassword',
    'addEmail',
    'addPassword',
    'googleSignIn',
    'googleCallback',
    // For an account born by email or Google: who it is, signing out, and
    // deleting it (`removeAccount` refuses one born by Discord, whose data
    // only Kith's own Delete permanently removes).
    'session',
    'signOut',
    'deleteAccount',
    'exportAccount'
  ] as const
).map(name => {
  const path = AUTH_PATHS[name]
  if (path === undefined) throw new Error(`No kit path for ${name}`)
  return path
})

/** Kith's own pages for the emailed links. */
export const EMAIL_PAGES = {
  reset: '/reset-password/',
  verify: '/verify-email/',
  add: '/add-password/',
  signIn: SIGN_IN_PAGE
} as const

/** How long a username counts as Discord's word for whose it is: a sign-in made on the way here. */
const USERNAME_FRESH_S = 2 * 60

/**
 * The username Discord gave for this id a moment ago (a sign-in, or
 * something they pressed), or null: only `rememberUser` writes `updated_at`.
 * A username can change hands, and a site gives away what waits under it, so
 * an older one is not passed on: the site asks Discord itself.
 */
async function confirmedUsername(env: Env, discordId: string): Promise<string | null> {
  const seen = await env.DB.prepare(
    'SELECT username FROM users WHERE discord_user_id = ? AND updated_at > unixepoch() - ?'
  )
    .bind(discordId, USERNAME_FRESH_S)
    .first<{ username: string | null }>()
  return seen?.username ?? null
}

/** Whether the account has a Discord: Account's own Delete permanently and Download are theirs. */
async function bornByDiscord(env: Env, accountId: string): Promise<boolean> {
  // Attached later counts too: another account may sign in as the same person.
  const row = await d1Sql(env.DB).first<{ discord_id: string | null }>(
    `select coalesce(discord_id, linked_discord_id) as discord_id from ${SIGN_IN_TABLES.accounts} where account_id = ?`,
    accountId
  )
  return row?.discord_id != null
}

/**
 * The kit's sign-in over Kith's tables and cookie: the hand-off, and the
 * email-and-password (and, once its client is set, Google) sign-in that makes
 * a Kith account without Discord: the central account a game site's player
 * signs in with. Discord sign-in stays Kith's own (`/console/login`).
 */
export function kithAuth(env: Env): Auth {
  const google =
    env.GOOGLE_SIGN_IN_CLIENT_ID && env.GOOGLE_SIGN_IN_CLIENT_SECRET
      ? { clientId: env.GOOGLE_SIGN_IN_CLIENT_ID, clientSecret: env.GOOGLE_SIGN_IN_CLIENT_SECRET }
      : undefined
  return createAuth({
    sql: d1Sql(env.DB),
    tables: SIGN_IN_TABLES,
    // `kith_session`, Kith's own cookie (`SESSION_COOKIE`).
    cookiePrefix: 'kith',
    handOff: {
      self: 'kith',
      sites: HAND_OFF_SITES,
      signInPage: SIGN_IN_PAGE,
      // A site's "Continue with Discord": Kith's own Discord sign-in, then back.
      providers: { discord: '/console/login' },
      // The emails a site's player asks for name that site, not only Kith.town.
      siteNames: HAND_OFF_SITE_NAMES,
      usernameOf: discordId => confirmedUsername(env, discordId)
    },
    // A sign-in by email or Google with nowhere to go lands on its account's page.
    frontDoor: SIGNED_IN_PAGE,
    // One born by Discord deletes and downloads from its Account page. One born
    // by email or Google is a stand-in person on Kith (`account:<id>`): Delete
    // this account forgets everything Kith holds for them first, and Download
    // carries it.
    removeAccount: async who => {
      if (await bornByDiscord(env, who.accountId))
        return Response.json(
          {
            errorMessage: 'Delete this account from your Account page: Delete account permanently.'
          },
          { status: 409 }
        )
      const person = await personOfAccount(env, who.accountId)
      if (person !== undefined) await deleteUserData(env, person)
      return null
    },
    exportAccount: async who => {
      if (await bornByDiscord(env, who.accountId))
        return Response.json(
          { errorMessage: 'Download your data from your Account page.' },
          { status: 409 }
        )
      const person = await personOfAccount(env, who.accountId)
      return (person && (await exportUserData(env, person, new Date()))) ?? {}
    },
    password: {
      site: 'Kith.town',
      ...(env.EMAIL
        ? { mail: cloudflareMailer(env.EMAIL, env.EMAIL_FROM ?? 'kith@kith.town', 'Kith.town') }
        : {}),
      pages: EMAIL_PAGES
    },
    ...(google ? { google } : {})
  })
}
