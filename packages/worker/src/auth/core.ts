// The sign-in's core: freshness, identities, Discord's round trip, attaching and opening sessions.
import { Discord, generateCodeVerifier, generateState } from 'arctic'
import { readCookie, redirect, sameOrigin, setCookie, sitePath } from '../http'
import { reportError } from '../errors/server'
import { base64urlJson, fromBase64urlJson, randomToken, sha256Hex } from './crypto'
import type { Account, Attached, LinkColumn, Session } from './store'
import {
  personOfAccount,
  accountIdOf,
  attachSignIn,
  linkedAccountIdOf,
  closeSession,
  forgetAccount,
  openSession,
  readSession,
  saveAccount,
  accountIdOfCentral,
  waitingFor
} from './store'
import { centralOfAttached, forgetUnused, tiedToCentral } from './attached'
import { activityOrigin } from '../activity/mappings'
import type { Identity } from './auth-config'
import {
  type DiscordUser,
  FAILED_TTL_S,
  FRESH_S,
  LABEL,
  NoLongerHeld,
  OAUTH_TTL_S,
  type OAuthCookie,
  STATE_HOST,
  activityCookie,
  discordAvatar,
  withSlash
} from './auth-shared'
import type { AuthCtx } from './context'

/**
 * One cookie per hand-off, named by its state, so two at once (two tabs)
 * never overwrite each other. Only a state as arctic makes it names one.
 */
export const handOffCookie = (c: AuthCtx, state: string): string =>
  `${c.config.cookiePrefix}_handoff_${state}`

/**
 * Set beside every new session, where the site keeps one-time tokens: proof,
 * for {@link FRESH_S}, that this browser just signed in, which attaching or
 * detaching a sign-in asks for. A random token the server holds (hashed)
 * with its account and expiry, so a stolen session cookie cannot forge one.
 */
export async function freshSet(c: AuthCtx, url: URL, accountId: string): Promise<string[]> {
  if (!c.config.password && !c.config.google) return []
  const token = randomToken()
  const at = c.now()
  try {
    await c.config.sql.run(
      "delete from sign_in_tokens where account_id = ? and kind = 'fresh' and expires_at <= ?",
      accountId,
      at
    )
    await c.config.sql.run(
      "insert into sign_in_tokens (id, account_id, kind, expires_at) values (?, ?, 'fresh', ?)",
      await sha256Hex(token),
      accountId,
      at + FRESH_S * 1000
    )
  } catch (err) {
    // The sign-in stands; only attaching waits for the next one.
    reportError(err, { step: 'fresh-sign-in' })
    return []
  }
  return [setCookie(url, c.freshCookie, token, FRESH_S)]
}

/** Whether this browser signed in to this account within {@link FRESH_S}, by the server's clock. */
export async function isFresh(c: AuthCtx, request: Request, accountId: string): Promise<boolean> {
  const fresh = readCookie(request, c.freshCookie)
  if (!fresh || !/^[0-9a-f]{64}$/.test(fresh)) return false
  const row = await c.config.sql.first<{ account_id: string }>(
    "select account_id from sign_in_tokens where id = ? and kind = 'fresh' and account_id = ? and expires_at > ?",
    await sha256Hex(fresh),
    accountId,
    c.now()
  )
  return row !== null
}

/** The rooms' name for an account (`personOfAccount`): tied to the central site's, its name there. */
export const personOf = (c: AuthCtx, a: Account): Promise<string> =>
  personOfAccount(a, c.config.handOff?.centralNames ? c.config.handOff.trusts : undefined)

export const identityFor = async (c: AuthCtx, a: Account): Promise<Identity> => ({
  accountId: a.accountId,
  discordId: await personOf(c, a),
  name: a.name,
  avatarUrl: a.avatarUrl,
  admin: a.discordId !== null && c.admins.has(a.discordId),
  ...(a.passwordEmail ? { emailVerified: a.emailVerifiedAt != null } : {}),
  discord: realDiscord(c, a)
})

/** The real Discord id the account signs in with, born with it or attached; `null` with none. */
export function realDiscord(_c: AuthCtx, a: Account): string | null {
  if (a.discordId !== null && !a.discordId.startsWith('pending:')) return a.discordId
  return a.linkedDiscordId ?? null
}

export const callbackOrigin = (c: AuthCtx, url: URL): string =>
  c.config.callbackOrigin?.replace(/\/$/, '') || url.origin

export const discordClient = (c: AuthCtx, url: URL): Discord | null =>
  c.config.discord
    ? new Discord(
        c.config.discord.clientId,
        c.config.discord.clientSecret,
        `${callbackOrigin(c, url)}${c.paths.callback}`
      )
    : null

export const frame = (c: AuthCtx): string | null =>
  c.config.activity && c.config.discord ? activityOrigin(c.config.discord.clientId) : null

/**
 * Whether a request comes from the Activity's frame: its origin, or a GET's
 * referrer (Discord's proxy passes it on; a frame's same-origin GET sends no origin).
 */
export function inActivity(c: AuthCtx, request: Request): boolean {
  const origin = frame(c)
  if (origin === null) return false
  const sent = request.headers.get('origin')
  if (sent !== null) return sent === origin
  return (request.headers.get('referer') ?? '').startsWith(`${origin}/`)
}

/** A write from this site's own page, or from its Activity's frame. */
export const fromSite = (c: AuthCtx, request: Request, url: URL): boolean =>
  sameOrigin(request, url) || (frame(c) !== null && request.headers.get('origin') === frame(c))

/**
 * A GET that this site's own page (or the Activity's frame, which Discord
 * proxies on the site's behalf) or the address bar made, by its
 * `Sec-Fetch-Site`; a browser too old to send one is let through.
 */
export const fromPage = (_c: AuthCtx, request: Request): boolean => {
  const site = request.headers.get('sec-fetch-site')
  return site === null || site === 'same-origin' || site === 'none'
}

/** The session cookie as this request's browser keeps it: partitioned in the Activity's frame. */
export const sessionSet = (
  c: AuthCtx,
  request: Request,
  url: URL,
  value: string,
  maxAgeS: number
): string =>
  inActivity(c, request)
    ? activityCookie(c.sessionCookie, value, maxAgeS)
    : setCookie(url, c.sessionCookie, value, maxAgeS)

/**
 * The preview a round trip started on, when it came back here instead: the
 * callback answers it there, Discord's query unchanged. `null` for a state
 * this host keeps.
 */
export function handOn(c: AuthCtx, url: URL): Response | null {
  const suffix = previewSuffix(c)
  if (suffix === null) return null
  const state = url.searchParams.get('state') ?? ''
  const at = state.lastIndexOf(STATE_HOST)
  if (at < 0) return null
  const host = state.slice(0, at)
  // One label, then the site's own suffix: nothing else (a `/`, `#`, `@`, a
  // look-alike domain) can point the redirect at a host the site does not serve.
  if (host === url.host || !host.endsWith(suffix)) return null
  if (!LABEL.test(host.slice(0, -suffix.length))) return null
  return redirect(`https://${host}${c.paths.callback}${url.search}`)
}

/** The site's preview suffix, when it is one handing on can trust (it starts with `-` or `.`). */
export function previewSuffix(c: AuthCtx): string | null {
  const suffix = c.config.previewSuffix?.toLowerCase()
  return suffix && /^[-.]/.test(suffix) ? suffix : null
}

/**
 * The cookies that tell the page how a sign-in went: `failedMark`, or `mark` in its place.
 * The other of the site's marks is always taken away, and both once a sign-in holds.
 */
export function failed(
  c: AuthCtx,
  url: URL,
  on: boolean,
  mark: string | undefined = c.config.failedMark
): string[] {
  const set = new Map<string, string>()
  for (const known of [c.config.failedMark, c.config.awayMark, on ? mark : undefined]) {
    const at = known?.indexOf('=') ?? -1
    if (!known || at < 1 || at === known.length - 1) continue
    set.set(known.slice(0, at), on && known === mark ? known.slice(at + 1) : '')
  }
  return [...set].map(([name, value]) =>
    setCookie(url, name, value, value === '' ? 0 : FAILED_TTL_S, { httpOnly: false })
  )
}

export function signIn(c: AuthCtx, url: URL): Response {
  const discord = discordClient(c, url)
  if (discord === null) return new Response('Sign-in is not configured here', { status: 503 })
  // Marked whenever the callback is elsewhere: the callback's own previewSuffix decides.
  const own = callbackOrigin(c, url) === url.origin
  const state = own ? generateState() : `${url.host}${STATE_HOST}${generateState()}`
  const verifier = generateCodeVerifier()
  const to = sitePath(url.searchParams.get('to'), c.frontDoor)
  const link = url.searchParams.get('link') === '1'
  const authorize = discord.createAuthorizationURL(state, verifier, [
    ...(c.config.scopes ?? ['identify', 'email'])
  ])
  return redirect(authorize.href, [
    setCookie(
      url,
      c.oauthCookie,
      base64urlJson({ state, verifier, to, ...(link ? { link } : {}) }),
      OAUTH_TTL_S,
      { path: c.oauthPath }
    )
  ])
}

export function readOAuth(c: AuthCtx, request: Request): OAuthCookie | null {
  const raw = readCookie(request, c.oauthCookie)
  const value = raw ? (fromBase64urlJson(raw) as Partial<OAuthCookie> | null) : null
  return value && typeof value.state === 'string' && typeof value.verifier === 'string'
    ? {
        state: value.state,
        verifier: value.verifier,
        to: String(value.to ?? ''),
        ...(value.link === true ? { link: true } : {})
      }
    : null
}

/** The link outcome cookie a page reads once. */
export const linked = (c: AuthCtx, url: URL, outcome: Attached | 'signed-out' | 'stale'): string =>
  setCookie(url, c.linkedCookie, outcome, FAILED_TTL_S, { httpOnly: false })

/**
 * `?link=1`'s end: the provider's id attached to the account this browser is
 * signed in to, its session kept. Never signs in or merges anyone.
 */
export async function attachTo(
  c: AuthCtx,
  request: Request,
  column: LinkColumn,
  id: string,
  username?: string
): Promise<Attached | 'signed-out' | 'stale'> {
  const raw = readCookie(request, c.sessionCookie)
  const found = raw ? await readSession(c.config.sql, raw, c.now(), false, c.tables) : null
  if (found === null) return 'signed-out'
  const { accountId, discordId } = found.account
  if (!(await isFresh(c, request, accountId))) return 'stale'
  // An account born with Discord has one already; a pending stand-in is not one.
  if (column === 'linked_discord_id' && discordId !== null && !discordId.startsWith('pending:'))
    return discordId === id ? 'already' : 'has-other'
  try {
    const outcome = await attachSignIn(
      c.config.sql,
      column,
      accountId,
      id,
      c.now(),
      c.tables,
      column === 'linked_discord_id' && c.config.claimWaiting ? username : undefined
    )
    return outcome
  } catch (err) {
    reportError(err, { step: 'attach-sign-in' })
    return 'failed'
  }
}

/** For a GM to sort out: an account made ahead for a player who has another already. */
const reportWaiting = (waiting: string, linked: string | null): void =>
  reportError(new Error('An account waits for a Discord attached to another account'), {
    step: 'linked-discord-waiting',
    waiting,
    linked
  })

/**
 * The Discord user's account saved (made on its first sign-in, or taken over
 * from one made ahead where `claimWaiting` says so) and a session opened: its
 * token. The browser's earlier session, if any, ends with this one's start.
 */
export async function signInAs(
  c: AuthCtx,
  request: Request,
  user: DiscordUser,
  keepEmail: boolean
): Promise<{ token: string; accountId: string }> {
  const at = c.now()
  // Discord attached to an account born by email or Google signs in there, as it is.
  if (c.config.password || c.config.google) {
    const linked = await linkedAccountIdOf(c.config.sql, user.id, c.tables).catch(err => {
      // Without LINKED_DISCORD_SQL nothing can be attached: Discord sign-in still works.
      reportError(err, { step: 'linked-discord', message: 'Run LINKED_DISCORD_SQL' })
      return missingColumn(err)
    })
    if (linked !== null) {
      if (c.config.claimWaiting) {
        // Made ahead for this player after Discord was attached elsewhere: a GM's to sort out.
        const ahead = await accountIdOf(
          c.config.sql,
          waitingFor(user.username),
          undefined,
          c.tables
        )
        if (ahead !== null) reportWaiting(ahead, linked)
      }
      const token = await openWhileHeld(c, request, linked, at, async () => {
        return (await linkedAccountIdOf(c.config.sql, user.id, c.tables)) === linked
      })
      return { token, accountId: linked }
    }
  }
  const username = c.config.claimWaiting ? user.username : undefined
  const known = await accountIdOf(c.config.sql, user.id, username, c.tables)
  const { handOff } = c.config
  /** Signed in to the account here of the central site's account that has this Discord. */
  const openTied = async (central: string) => {
    const tied = await tiedToCentral(c, central, user, at)
    const held = async () => (await centralOfAttached(handOff, user.id)) === central
    return { token: await openWhileHeld(c, request, tied, at, held), accountId: tied }
  }
  // Nobody here by this Discord yet: at most an account a GM made ahead for the username.
  const ahead =
    username !== undefined && known !== null
      ? (await accountIdOf(c.config.sql, user.id, undefined, c.tables)) === null
      : false
  if (known === null || ahead) {
    // But attached to an account of the central site's: theirs, as a hand-off
    // lands. Asked each time, since it may come off there. Not answered, it throws, to try again:
    // an account made now would split them in two for good.
    const central = await centralOfAttached(handOff, user.id)
    const tied = central && (await accountIdOfCentral(c.config.sql, central, c.tables))
    // One made ahead is claimed only by somebody with no account here already.
    if (central !== null && (known === null || tied !== null)) {
      if (known !== null) reportWaiting(known, tied)
      return openTied(central)
    }
  }
  const save = (accountId: string) =>
    saveAccount(
      c.config.sql,
      {
        accountId,
        discordId: user.id,
        name: user.global_name || user.username,
        avatarUrl: discordAvatar(user),
        email: user.email || null
      },
      at,
      keepEmail,
      c.tables
    )
  const fresh = crypto.randomUUID()
  let accountId = known ?? fresh
  try {
    await save(accountId)
  } catch (error) {
    // A first sign-in racing another (two tabs): the other made the account.
    const made =
      known === null ? await accountIdOf(c.config.sql, user.id, undefined, c.tables) : null
    if (made === null) throw error
    accountId = made
    await save(accountId)
  }
  if (known === null && (c.config.password || c.config.google)) {
    // Attached to another account while this one was being made: that one wins.
    const linked = await linkedAccountIdOf(c.config.sql, user.id, c.tables).catch(missingColumn)
    if (linked !== null && linked !== accountId) {
      await forgetAccount(c.config.sql, accountId, c.tables)
      const token = await openWhileHeld(c, request, linked, at, async () => {
        return (await linkedAccountIdOf(c.config.sql, user.id, c.tables)) === linked
      })
      return { token, accountId: linked }
    }
  }
  if (known === null && handOff?.relay) {
    // Attached at the central site while this one was being made: that one wins there too.
    // Not answered this time, the first answer, a moment ago, stands.
    const central = await centralOfAttached(handOff, user.id).catch(err => {
      reportError(err, { step: 'attached-discord' })
      return null
    })
    if (central !== null) {
      // Kept where another tab is signed in to it already.
      if (accountId === fresh) await forgetUnused(c.config.sql, fresh, c.tables)
      return openTied(central)
    }
  }
  return { token: await openFresh(c, request, accountId, at), accountId }
}

/**
 * A session opened through a sign-in that may be detached meanwhile: opened,
 * then the sign-in checked again, and closed (an error) if it came off.
 */
export async function openWhileHeld(
  c: AuthCtx,
  request: Request,
  accountId: string,
  at: number,
  held: () => Promise<boolean>
): Promise<string> {
  const token = await openSession(c.config.sql, accountId, at, c.tables)
  if (!(await held())) {
    await closeSession(c.config.sql, token, c.tables)
    throw new NoLongerHeld('The sign-in was detached while signing in')
  }
  const earlier = readCookie(request, c.sessionCookie)
  if (earlier)
    await closeSession(c.config.sql, earlier, c.tables).catch(err =>
      reportError(err, { step: 'close-earlier-session' })
    )
  return token
}

/** Whether the request's cookie names a live session here. Renews nothing. */
export async function signedInHere(c: AuthCtx, request: Request): Promise<Session | null> {
  const raw = readCookie(request, c.sessionCookie)
  return raw ? await readSession(c.config.sql, raw, c.now(), false, c.tables) : null
}

/**
 * Where a provider's sign-in that did not finish goes back to. A sibling's
 * hand-off hears so (`none`): whoever is signed in here by now, turning back
 * signs nobody in there.
 */
export function unfinished(c: AuthCtx, url: URL, to: string): string {
  const page = new URL(to, url.origin)
  if (c.paths.handOff === undefined || withSlash(page.pathname) !== withSlash(c.paths.handOff))
    return to
  page.searchParams.set('none', '1')
  return `${page.pathname}${page.search}`
}

/** Signed in here again: a sign-out before it is over with. */
export const backHere = (c: AuthCtx, request: Request, url: URL): string[] =>
  readCookie(request, c.leftCookie) ? [setCookie(url, c.leftCookie, '', 0)] : []

/** A new session for the account; then the one the request's cookie named is closed. */
export async function openFresh(
  c: AuthCtx,
  request: Request,
  accountId: string,
  at: number
): Promise<string> {
  const token = await openSession(c.config.sql, accountId, at, c.tables)
  const earlier = readCookie(request, c.sessionCookie)
  // The new session stands even if the earlier one cannot be closed now; it expires.
  if (earlier)
    await closeSession(c.config.sql, earlier, c.tables).catch(err =>
      reportError(err, { step: 'close-earlier-session' })
    )
  return token
}

/** Throws when `err` is not a column the site never added. */
export function missingColumn(err: unknown): null {
  if (!/no such column/i.test(String(err))) throw err
  return null
}
