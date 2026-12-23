// The sign-in's constants, cookie shapes and pure helpers, shared by its parts.
import { activityOrigin } from '../activity/mappings'
import { reportError } from '../errors/server'
import { type HandOffConfig, RELAY_ROUTES, type RelayRoute } from './auth-config'

export const OAUTH_TTL_S: number = 10 * 60
/**
 * How long a hand-off may take, from leaving for the sibling to coming back:
 * long enough to sign in there, even to make an account.
 */
export const HAND_OFF_TTL_S: number = 30 * 60
/** A Discord id: a snowflake. */
export const SNOWFLAKE: RegExp = /^\d{1,20}$/
/** A session token or pass code: 32 random bytes, hex. */
export const TOKEN: RegExp = /^[0-9a-f]{64}$/
/** An OAuth state or PKCE verifier, as arctic makes them (base64url). */
export const NONCE: RegExp = /^[A-Za-z0-9_-]{16,128}$/
/** The verifier a site sends to spend a pass it will not use: no challenge is its hash. */
export const SPENT: string = '0'.repeat(43)
/** The longest name a hand-off may bring. */
export const NAME_MAX = 100
/** An avatar a hand-off brought: an `https:` address of a sane length, else `null`. */
/** Whether a picture address is one Google serves account pictures from. */
export function isGooglePicture(url: string): boolean {
  try {
    return new URL(url).hostname.endsWith('.googleusercontent.com')
  } catch {
    return false
  }
}

export function httpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 512) return null
  try {
    return new URL(raw).protocol === 'https:' ? raw : null
  } catch {
    return null
  }
}
/** A sibling's account id, as it may be tied here. */
export const ACCOUNT: RegExp = /^[A-Za-z0-9_-]{1,64}$/
/** An account made ahead for someone who has not signed in (`waitingFor`): it is nobody yet. */
export const isWaiting = (discordId: string | null): boolean =>
  discordId?.startsWith('pending:') ?? false
export const FAILED_TTL_S = 60
/** Between a preview's host and the random state, in a round trip handed on. */
export const STATE_HOST = '~'
/** One DNS label: what may stand before a site's preview suffix. */
export const LABEL: RegExp = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/** How long a site waits on a sibling's Worker. */
export const SIBLING_TIMEOUT_MS = 5000

/** How long Discord, Google or the central site's relay may take to answer a sign-in. */
export const SIGN_IN_TIMEOUT_MS = 8000

/**
 * How long an answer waits on its email being sent, a second try included: well inside the
 * {@link SIGN_IN_TIMEOUT_MS} a relaying site waits. The sending itself goes on.
 */
export const MAIL_TIMEOUT_MS = 4000

/** `who` took longer than it was given: what it was asked may still happen. */
export class TookTooLong extends Error {
  constructor(who: string) {
    super(`${who} did not answer in time`)
  }
}

/** `work`'s answer, or an error once `ms` is out: for a call that takes no signal. */
export function inTime<T>(
  work: Promise<T>,
  who: string,
  ms: number = SIGN_IN_TIMEOUT_MS
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TookTooLong(who)), ms)
    work.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

/** Whether the trusted site says it works, well before a visitor gives up. */
export async function isWell(health: URL, from: string): Promise<boolean> {
  try {
    const res = await fetch(health.href, { signal: AbortSignal.timeout(SIBLING_TIMEOUT_MS) })
    await res.body?.cancel()
    if (res.ok) return true
    throw new Error(`answered ${res.status}`)
  } catch (err) {
    reportError(err, {
      step: 'hand-off',
      message: `${from} is away, so nobody can sign in with it`
    })
    return false
  }
}

export { activityOrigin }

/**
 * A cookie for the Activity's frame. Discord shows it on discord.com, so the
 * frame is a third party there: the browser keeps only a cookie that is
 * `SameSite=None`, `Secure` and `Partitioned` (CHIPS), kept for discord.com alone.
 */
export const activityCookie = (name: string, value: string, maxAgeS: number): string =>
  `${name}=${value}; Path=/; Max-Age=${maxAgeS}; HttpOnly; SameSite=None; Secure; Partitioned`

/** The directory a path is in, with its closing slash: `/auth/hand-off/` is in `/auth/`. */
export function directoryOf(path: string): string {
  const bare = path.endsWith('/') ? path.slice(0, -1) : path
  return bare.slice(0, bare.lastIndexOf('/') + 1) || '/'
}

/** The path with its closing slash, given or not. */
export const withSlash = (path: string): string => `${path.replace(/\/$/, '')}/`

/** Discord's `/users/@me`, the fields read. */
export interface DiscordUser {
  id: string
  username: string
  global_name?: string | null
  discriminator?: string
  avatar?: string | null
  email?: string | null
}

/** Discord's CDN avatar, or the default one it draws for an account without. */
export function discordAvatar(user: DiscordUser): string {
  if (user.avatar)
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith('a_') ? 'gif' : 'png'}`
  const index =
    !user.discriminator || user.discriminator === '0'
      ? Number((BigInt(user.id) >> 22n) % 6n)
      : Number(user.discriminator) % 5
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`
}

export interface OAuthCookie {
  state: string
  verifier: string
  to: string
  /** Attach this sign-in to the signed-in account instead of signing in with it. */
  link?: boolean
}

/** What a site keeps while its visitor is away at the sibling it asked. */
export interface HandOffCookie {
  state: string
  verifier: string
  /** The sibling's name. */
  from: string
  to: string
  /** A "Sign in with" button, not a link: coming back signed out is then a failure. */
  signIn?: boolean
  /** What the button asked the sibling for (`sign-in=`): `here`, `discord` or `google`; unset, `1`. */
  ask?: SignInAsk
}

/** Where a site's Worker asks the central site, over `HandOffConfig.relay`, whose attached Discord one is. */
export const ATTACHED_PATH = '/auth/relay/attached/'

/** The relayed route a path ends in (`…/sign-in/`), or `null`. */
export function relayRouteOf(pathname: string): RelayRoute | null {
  const last = pathname.replace(/\/+$/, '').split('/').pop() ?? ''
  return (RELAY_ROUTES as readonly string[]).includes(last) ? (last as RelayRoute) : null
}

/** What a hand-off's `sign-in=` asks of the site giving it. */
export type SignInAsk = '1' | 'here' | 'discord' | 'google'
export const signInAsk = (raw: string | null): SignInAsk | null =>
  raw === '1' || raw === 'here' || raw === 'discord' || raw === 'google' ? raw : null

/**
 * The sibling's hand-off address, when `name` is one this site lists and the
 * address is one it will use (`https:`, or `http://localhost`); else `null`.
 */
export function siblingAt(
  handOff: HandOffConfig | undefined,
  name: string | null,
  here: URL
): URL | null {
  if (!handOff || name === null || name === handOff.self) return null
  if (!Object.hasOwn(handOff.sites, name)) return null
  const raw = handOff.sites[name]
  if (typeof raw !== 'string') return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  const local =
    url.protocol === 'http:' && url.hostname === 'localhost' && here.hostname === 'localhost'
  if (url.protocol !== 'https:' && !local) return null
  if (url.username || url.password) return null
  url.search = ''
  url.hash = ''
  return url
}
/**
 * The cookie a page reads after `?link=1` (not HttpOnly, a minute): `attached`,
 * `already`, `taken` (another account signs in with it), `has-other` (this
 * account has a different one), `waiting`, `signed-out`, `stale` (signed in
 * too long ago: sign in again first) or `failed`.
 */
export const LINKED_COOKIE = 'linked'

/** How long after signing in a browser may attach or detach a sign-in. */
export const FRESH_S: number = 10 * 60

/** A sign-in whose way in came off (or whose password changed) while it was opening. */
export class NoLongerHeld extends Error {}
