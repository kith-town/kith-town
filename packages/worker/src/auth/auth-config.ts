// The sign-in's public types and paths (`createAuth` is in ./auth.ts).
import type { Sql } from '../d1/sql'
import type { Mailer } from './password'
import type { SignInTables } from './store'

/** The sign-in's addresses. Matched with or without a closing slash. */
export interface AuthPaths {
  signIn: string
  callback: string
  session: string
  signOut: string
  deleteAccount: string
  /** The account's data as a file ({@link AccountExport}); unnamed, `AUTH_PATHS.exportAccount`. */
  exportAccount?: string | undefined
  /** The Discord Activity's sign-in (`AuthConfig.activity`); unnamed, `AUTH_PATHS.activity`. */
  activity?: string | undefined
  /** The test seam (`AuthConfig.testSignIn`); unnamed, `AUTH_PATHS.testSignIn`. */
  testSignIn?: string | undefined
  /** Email-and-password sign-in's routes (`AuthConfig.password`); unnamed, `AUTH_PATHS`'s. */
  signUp?: string | undefined
  passwordSignIn?: string | undefined
  forgotPassword?: string | undefined
  resetPassword?: string | undefined
  verifyEmail?: string | undefined
  changePassword?: string | undefined
  /** The hand-off between sibling sites (`AuthConfig.handOff`); unnamed, `AUTH_PATHS.handOff`. */
  handOff?: string | undefined
  /** Google sign-in (`AuthConfig.google`); unnamed, `AUTH_PATHS`'s. */
  googleSignIn?: string | undefined
  googleCallback?: string | undefined
  /** Taking an attached sign-in off (with `password` or `google`); unnamed, `AUTH_PATHS.detach`. */
  detach?: string | undefined
  /**
   * The folder of a site's own sign-in routes relayed to the central site
   * (`HandOffConfig.relay`): `sign-in/`, `sign-up/`, `forgot/` and `reset/`
   * under it. Unnamed, `AUTH_PATHS.relay`.
   */
  relay?: string | undefined
}

/** Where the sign-in lives unless a site says otherwise: under `/auth/`, each ending in a slash. */
export const AUTH_PATHS: AuthPaths = {
  signIn: '/auth/sign-in/',
  callback: '/auth/callback/',
  session: '/auth/session/',
  signOut: '/auth/sign-out/',
  deleteAccount: '/auth/delete-account/',
  exportAccount: '/auth/export-account/',
  activity: '/auth/activity/',
  testSignIn: '/auth/test-sign-in/',
  signUp: '/auth/sign-up/',
  passwordSignIn: '/auth/password/sign-in/',
  forgotPassword: '/auth/password/forgot/',
  resetPassword: '/auth/password/reset/',
  verifyEmail: '/auth/email/verify/',
  changePassword: '/auth/password/change/',
  handOff: '/auth/hand-off/',
  googleSignIn: '/auth/google/sign-in/',
  googleCallback: '/auth/google/callback/',
  detach: '/auth/detach/',
  relay: '/auth/relay/'
}

/** Who issues Google's ID tokens. */
export const GOOGLE_ISSUERS: readonly string[] = [
  'https://accounts.google.com',
  'accounts.google.com'
]

/** Whether an ID token's `aud` (a string or a list) names this client. */
export const audienceIs = (aud: unknown, azp: unknown, clientId: string): boolean =>
  // Where an authorized party is named, it is this client (OpenID Connect §3.1.3.7).
  (azp === undefined || azp === clientId) &&
  (aud === clientId ||
    (Array.isArray(aud) && aud.includes(clientId) && (aud.length === 1 || azp === clientId)))

/** The Google routes, which answer only where `AuthConfig.google` is set. */
export const GOOGLE_ROUTES: readonly ('googleSignIn' | 'googleCallback')[] = [
  'googleSignIn',
  'googleCallback'
] as const satisfies readonly (keyof AuthPaths)[]

/** The password routes, which answer only where `AuthConfig.password` is set. */
export const PASSWORD_ROUTES: readonly (
  | 'signUp'
  | 'passwordSignIn'
  | 'forgotPassword'
  | 'resetPassword'
  | 'verifyEmail'
  | 'changePassword'
)[] = [
  'signUp',
  'passwordSignIn',
  'forgotPassword',
  'resetPassword',
  'verifyEmail',
  'changePassword'
] as const satisfies readonly (keyof AuthPaths)[]

/** Who a Worker route's caller is. The family's Identity contract. */
export interface Identity {
  accountId: string
  /**
   * The Discord id. For an account with none, a stable stand-in no Discord id
   * can equal: a test account's is `test:` and the SHA-256 of its email; an
   * email-and-password account's is `account:` and its account id. Only
   * {@link isDiscordId} ones may go to Discord or Kith.
   */
  discordId: string
  name: string | null
  avatarUrl: string | null
  /** A Discord id `AuthConfig.adminIds` lists. */
  admin: boolean
  /**
   * For an account that signs in by email and password: whether its address
   * is confirmed. Anyone can sign up with an address they do not own, so a
   * route that trusts the address (mails it, shows it) checks this first.
   */
  emailVerified?: boolean | undefined
  /**
   * The account's real Discord id, wherever it signs in with one: born with it
   * (then the same as `discordId`) or attached later, which leaves `discordId`
   * as `account:<id>`. `null` with none. What goes to Discord, bots and Kith.
   */
  discord?: string | null | undefined
}

/**
 * What `export-account` answers: one file a person keeps. Sessions and any
 * secret stay out, so a copy of the file is never a way into the account.
 */
export interface AccountExport {
  /** Which site's file this is: `AuthConfig.cookiePrefix`. */
  site: string
  exportedAt: string
  /** The sign-in the site keeps. */
  account: {
    accountId: string
    discordId: string | null
    name: string | null
    avatarUrl: string | null
    email: string | null
  }
  /** What the site keeps for the account (`AuthConfig.exportAccount`), by section. */
  data: Record<string, unknown>
}

/** What `session` answers when signed in. */
export interface SessionAnswer {
  /** The account's id. */
  account: string
  /** Who the account is to the site's rooms: {@link Identity.discordId}. */
  person: string
  /** Discord's display name and avatar, for the header. */
  name: string | null
  avatarUrl: string | null
  /** The address it signs in with by password, where it has one. */
  email?: string | undefined
  /** Whether that address is confirmed (a link sent to it was opened). */
  emailVerified?: boolean | undefined
  /**
   * How the account signs in, for an account page that offers to attach the
   * rest. `google` and `password` only where the site has their columns.
   */
  methods?: { discord: boolean; google?: boolean; password?: boolean } | undefined
}

/** Email-and-password sign-in, for a site that turns it on. */
export interface PasswordConfig {
  /** The site's name, as the emails say it: `SalvageUnion.io`. */
  site: string
  /** Sends the reset and confirm emails. Unset, forgot-password answers 503 and no confirm email goes. */
  mail?: Mailer | undefined
  /**
   * The site's own pages: the emails link to `reset` and `verify`, each
   * reading `?token=` (default `/reset-password/` and `/verify-email/`).
   * `signIn` is no longer read: a new password takes no sign-in off.
   */
  pages?:
    | { reset?: string | undefined; verify?: string | undefined; signIn?: string | undefined }
    | undefined
}

/**
 * The family sites a site hands its visitors on to, and takes them from
 * (`AuthConfig.handOff`). Each lists the others, never itself.
 */
export interface HandOffConfig {
  /** This site's name to its siblings, e.g. `su`. */
  self: string
  /**
   * The one sibling whose accounts this site takes (`kith`): only a hand-off
   * from it signs anyone in here, and this site's accounts are tied to its.
   * Unset, the site only gives passes (the central site). A site never takes
   * from more than one, so a Discord id only ever comes from the central
   * site's own Discord sign-in, never passed along from a third site.
   */
  trusts?: string | undefined
  /**
   * Name an account tied to the trusted site's, with no Discord, as that site
   * does (`account:<its account id>`), so the person is one and the same on
   * both (`personOfAccount`). Unset, it is `account:<this site's account id>`.
   * Turning it on renames such accounts already tied: a site moves what they
   * saved, or checks there is none, first.
   */
  centralNames?: boolean | undefined
  /**
   * Each sibling's hand-off address, by its name:
   * `{ kith: 'https://kith.town/auth/hand-off/' }`. Only `https:` addresses
   * are used, and `http://localhost` only while this site is itself on localhost.
   */
  sites: Readonly<Record<string, string>>
  /**
   * Where a visitor signed out here signs in, when a sibling's "Sign in with"
   * button sent them (`sign-in=1`): a path on this site, given `site` (the
   * sibling's name, so the page wears its brand) and `to` (the hand-off, to
   * resume once signed in). Unset, such a visitor goes back signed out.
   */
  signInPage?: string | undefined
  /**
   * On a site that takes hand-offs: its own sign-in page, a path here. A
   * "Sign in" button (`sign-in=1`) then signs a visitor in at once when they
   * are signed in on the trusted site, and otherwise brings them back here to
   * sign in on this page, in this site's look, never the trusted site's.
   */
  ownSignIn?: string | undefined
  /**
   * On a site that takes hand-offs: a path on the trusted site that answers
   * well while it works (`/healthz`). A "Sign in" button then asks it before
   * the visitor is sent there; while it doesn't, they stay on this site, on
   * `ownSignIn` where there is one, told by {@link AuthConfig.awayMark}. Unset,
   * they are sent there unasked.
   */
  health?: string | undefined
  /**
   * On a site that takes hand-offs: how its Worker reaches the trusted site's
   * {@link Auth.relay}, over a service binding (`env.KITH.fetch`). With it the
   * site answers its own sign-in routes (`paths.relay`) for an account kept
   * there: email and password checked server to server, and the visitor signed
   * in here by a pass, as a hand-off does. The binding itself (`relay:
   * env.KITH`): the kit makes each request, with the visitor's address in
   * {@link RELAY_CALLER_HEADER} for the trusted site's rate limits.
   */
  relay?: { fetch(request: Request): Promise<Response> } | undefined
  /**
   * On the central site: where a visitor signed out here signs in when a
   * sibling's "Continue with Discord" or "Continue with Google" sent them
   * (`sign-in=discord|google`), as a path that reads `to`; they come straight
   * back to the hand-off, never seeing a page of this site. Unset, this
   * site's own Discord and Google sign-in routes.
   */
  providers?: Readonly<Partial<Record<'discord' | 'google', string>>> | undefined
  /**
   * On the central site: the sibling's pages its relayed emails link to, given
   * `?token=`: `signIn` confirms an address (by signing in there with it),
   * `reset` sets a new password. Default `/sign-in/` and `/reset-password/`.
   */
  relayPages?: Readonly<{ signIn: string; reset: string }> | undefined
  /**
   * On the central site: each sibling's name as its players know it, by its
   * key in `sites` (`{ su: 'SalvageUnion.io' }`). An email it asked for then
   * names it first, and this site only as the one that keeps the account.
   */
  siteNames?: Readonly<Record<string, string>> | undefined
  /**
   * On the central site: the Discord username of the account with this
   * Discord id, sent with its pass. A `claimWaiting` site then hands over what
   * was made ahead for it at once, rather than after a second Discord sign-in.
   * Only one Discord gave just now, else `null`: a username can change hands.
   */
  usernameOf?: ((discordId: string) => Promise<string | null>) | undefined
}

/** The sign-in routes a site relays to the central site (`HandOffConfig.relay`). */
export type RelayRoute = 'sign-in' | 'sign-up' | 'forgot' | 'reset'

/** The relayed routes, by the last folder of their path. */
export const RELAY_ROUTES: readonly RelayRoute[] = ['sign-in', 'sign-up', 'forgot', 'reset']

/**
 * The header a relaying site names its visitor's address in, for the central
 * site's rate limits. Trusted only because a service binding is the one way to
 * {@link Auth.relay}: never answer it from the internet.
 */
export const RELAY_CALLER_HEADER = 'relay-caller'

/** What a site's `POST hand-off` answers for a pass redeemed: who the visitor is there. */
export interface HandOffProfile {
  /** The account's id on the site that gave the pass. */
  account: string
  /** Its Discord id, where it was born with one. */
  discordId: string | null
  /**
   * A Discord attached to it, born without one. Only ever a route: the site
   * sends a visitor with one it knows to Discord sign-in, and never ties or
   * saves it (it can be detached on the giving site).
   */
  attachedDiscord?: string | null | undefined
  /** The Discord username of `discordId` or `attachedDiscord` (`HandOffConfig.usernameOf`). */
  username?: string | null | undefined
  name: string | null
  avatarUrl: string | null
}

export interface AuthConfig {
  /** The site's D1 database, as {@link Sql}. */
  sql: Sql
  /** The tables accounts and sessions live in, where the database has its own of those names. Default `SIGN_IN_TABLES`. */
  tables?: SignInTables | undefined
  /** The Discord application's OAuth client. Unset, sign-in answers 503. */
  discord?: { clientId: string; clientSecret: string } | undefined
  /** Prefix of the cookies: `su` gives `su_session` and `su_oauth`. */
  cookiePrefix: string
  /** Where a sign-in with no `to` lands. Default `/`. */
  frontDoor?: string | undefined
  /** Default {@link AUTH_PATHS}. */
  paths?: AuthPaths | undefined
  /** Default `identify` and `email`. Kith asks `identify` only. */
  scopes?: readonly string[] | undefined
  /** Comma-separated Discord ids that are admins (`ADMIN_DISCORD_IDS`). */
  adminIds?: string | undefined
  /**
   * A cookie the page's script reads after a failed sign-in (not HttpOnly),
   * holding `name=value`, e.g. `signin=failed`. Unset, nothing is marked.
   */
  failedMark?: string | undefined
  /** As `failedMark`, for a sign-in not started since the trusted site is away (`handOff.health`). Unset, `failedMark`. */
  awayMark?: string | undefined
  /**
   * On the central site: the account has a new password (`at`, epoch ms), and
   * everybody who was in is out here. Tells the siblings, whose own sessions
   * last until they end them (`signOutPerson`). Never undoes the password:
   * what it throws is reported. A sign-in taken off (`detach`) is the site's own to tell.
   */
  onNewPassword?: ((accountId: string, at: number) => Promise<void>) | undefined
  /**
   * Deletes everything the site keeps for the account before its sign-in
   * goes: `null` once done, or the answer that refuses the deletion.
   */
  removeAccount?: ((who: Identity) => Promise<Response | null>) | undefined
  /**
   * Everything else the site keeps for the account, by section, for
   * `export-account` (the counterpart of `removeAccount`), or the answer that
   * refuses the export. Leave out anything that signs in: tokens, secrets.
   * Unset, `export-account` is not served.
   */
  exportAccount?: ((who: Identity) => Promise<Record<string, unknown> | Response>) | undefined
  /**
   * Let a first sign-in take over an account made ahead under its Discord
   * username (`waitingFor`). Off by default: a username can be given up and
   * claimed by someone else before its owner first signs in.
   */
  claimWaiting?: boolean | undefined
  /** Sign-in from the Discord Activity's frame (`paths.activity`). Needs `discord`. */
  activity?: boolean | undefined
  /**
   * Whose callback Discord returns to (`AUTH_CALLBACK_ORIGIN`), when it is not
   * this origin's: a preview build's round trip goes through it.
   */
  callbackOrigin?: string | undefined
  /**
   * The host suffix of the site's preview builds, beginning with `-` or `.`,
   * on a domain only the site can serve (`-su-srd.example.workers.dev`). A
   * callback hands a round trip on only to one DNS label followed by exactly this.
   */
  previewSuffix?: string | undefined
  /**
   * The test seam (`paths.testSignIn`): accounts by email and password, with
   * no Discord. Needs `TEST_SIGN_IN_SQL`'s columns. Never on in production.
   */
  testSignIn?: boolean | undefined
  /**
   * Email-and-password sign-in: create account, sign in, forgot and reset
   * password, confirm email, change password. Needs `PASSWORD_SIGN_IN_SQL`'s
   * columns and tables, and `LINKED_DISCORD_SQL`'s column. Every route is
   * rate-limited per caller and per address.
   */
  password?: PasswordConfig | undefined
  /**
   * The hand-off to and from sibling sites (`paths.handOff`). Needs
   * `HAND_OFF_SQL`'s table. With `claimWaiting`, a visitor this site has no
   * account for yet signs in with Discord instead, so an account made ahead
   * under their username is taken over, never left behind.
   */
  handOff?: HandOffConfig | undefined
  /**
   * Google sign-in (OpenID Connect with PKCE): `GET google/sign-in?to=`, back
   * through `google/callback`. Needs `GOOGLE_SIGN_IN_SQL`'s and `LINKED_DISCORD_SQL`'s columns. Its
   * redirect URI is this origin's `paths.googleCallback`, listed in the Google
   * client. Unset, the routes are not answered.
   */
  google?: { clientId: string; clientSecret: string } | undefined
  now?: (() => number) | undefined
}

/** The slice of a Worker's `ExecutionContext` the sign-in uses. */
export interface WaitUntil {
  waitUntil(promise: Promise<unknown>): void
}

export interface Auth {
  /** The answer for a sign-in request, or `null` for a path that is not one. */
  /**
   * `ctx`: the Worker's. Forgot-password needs it, to send its email after
   * answering, so the answer takes as long whether an account uses the address
   * or not; without it that route answers 500.
   */
  handle(request: Request, ctx?: WaitUntil): Promise<Response | null>
  /** Who the request's session cookie signs in, or `null`. Mints nothing. */
  identityOf(request: Request): Promise<Identity | null>
  /**
   * On the central site, a sibling's relayed sign-in (`HandOffConfig.relay`):
   * `POST <any folder>/<route>/` with the sibling's JSON body plus `challenge`,
   * and its visitor's address in {@link RELAY_CALLER_HEADER}. `site` is the
   * sibling's name, as the binding that reached this says, never as the request
   * does. A sign-in or a reset answers `{code}`, a pass for that sibling bound
   * to the challenge; a sign-up 202 (confirm the address, then sign in);
   * forgot 204. Only ever behind a service binding.
   */
  relay(request: Request, ask: { site: string; ctx?: WaitUntil | undefined }): Promise<Response>
}

/**
 * Whether an {@link Identity.discordId} is a real Discord id, not the stand-in
 * of an account with no Discord. Check it before sending one to Discord or Kith.
 */
export const isDiscordId = (id: string): boolean => /^\d{15,25}$/.test(id)
