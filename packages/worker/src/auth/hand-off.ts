// The hand-off between family sites (see ./auth.ts): giving, arriving and redeeming a pass.
import { generateCodeVerifier, generateState } from 'arctic'
import { json, readCookie, redirect, setCookie, sitePath } from '../http'
import { reportError } from '../errors/server'
import { base64urlJson, fromBase64urlJson, sha256Hex } from './crypto'
import { sameText } from './password'
import type { Account, Session } from './store'
import {
  accountById,
  accountIdOf,
  accountIdOfCentral,
  issuePass,
  redeemPass,
  refreshProfile,
  saveTiedAccount,
  tieAccount,
  waitingFor,
  linkedAccountIdOf,
  forgetAccount,
  readSession,
  SESSION_MS
} from './store'
import { discordClient, failed, handOffCookie, missingColumn, openFresh } from './core'
import type { HandOffProfile } from './auth-config'
import {
  ACCOUNT,
  HAND_OFF_TTL_S,
  type HandOffCookie,
  NAME_MAX,
  NONCE,
  SIBLING_TIMEOUT_MS,
  SNOWFLAKE,
  SPENT,
  type SignInAsk,
  TOKEN,
  httpsUrl,
  isWaiting,
  isWell,
  siblingAt,
  signInAsk
} from './auth-shared'
import type { AuthCtx } from './context'

/** Whether the request's cookie names a live session here. Renews nothing. */
export async function signedInHere(c: AuthCtx, request: Request): Promise<Session | null> {
  const raw = readCookie(request, c.sessionCookie)
  return raw ? await readSession(c.config.sql, raw, c.now(), false, c.tables) : null
}

/** `GET hand-off`: whichever step the query names. */
export function handOffGet(c: AuthCtx, request: Request, url: URL): Promise<Response> {
  const query = url.searchParams
  if (query.has('for')) return giveHandOff(c, request, url)
  if (query.has('state')) return arrive(c, request, url)
  return leaveForSibling(c, request, url)
}

/**
 * Step 1, on the site the link goes to: `?from=<sibling>&to=<path>`. Signed in
 * here already, or from a sibling this site does not list: straight to `to`.
 */
export async function leaveForSibling(c: AuthCtx, request: Request, url: URL): Promise<Response> {
  const to = sitePath(url.searchParams.get('to'), c.frontDoor)
  const from = url.searchParams.get('from')
  const sibling = siblingAt(c.config.handOff, from, url)
  if (
    sibling === null ||
    from === null ||
    c.config.handOff === undefined ||
    from !== c.config.handOff.trusts
  )
    return redirect(to)
  if ((await signedInHere(c, request)) !== null) return redirect(to)
  const state = generateState()
  const verifier = generateCodeVerifier()
  sibling.searchParams.set('for', c.config.handOff.self)
  sibling.searchParams.set('state', state)
  sibling.searchParams.set('challenge', await sha256Hex(verifier))
  // A "Sign in with" button, not a link: a sibling may ask the visitor to sign in.
  // With its own sign-in page, this site signs them in itself when they are not there.
  const asked = signInAsk(url.searchParams.get('sign-in'))
  const ask: SignInAsk | null =
    asked === '1' && c.config.handOff.ownSignIn !== undefined ? 'here' : asked
  const signIn = ask !== null
  // Never sent to a page that can't answer: said here instead.
  const { health, ownSignIn } = c.config.handOff
  if (signIn && health !== undefined && !(await isWell(new URL(health, sibling.origin), from))) {
    const away = failed(c, url, true, c.config.awayMark)
    if (ownSignIn === undefined) return redirect(to, away)
    return redirect(`${sitePath(ownSignIn, c.frontDoor)}?${new URLSearchParams({ to })}`, away)
  }
  if (ask !== null) sibling.searchParams.set('sign-in', ask)
  const saved: HandOffCookie = {
    state,
    verifier,
    from,
    to,
    ...(signIn ? { signIn } : {}),
    ...(ask !== null && ask !== '1' ? { ask } : {})
  }
  return redirect(sibling.href, [
    setCookie(url, handOffCookie(c, state), base64urlJson(saved), HAND_OFF_TTL_S, {
      path: c.handOffPath
    })
  ])
}

/**
 * The account's passes not yet redeemed, gone: a new password means no one
 * who was in carries the account on to a sibling. Sessions a sibling already
 * opened are the sibling's to end (`AuthConfig.onNewPassword`).
 */
export async function dropPasses(c: AuthCtx, accountId: string): Promise<void> {
  if (!c.config.handOff) return
  await c.config.sql.run(`delete from ${c.tables.passes} where account_id = ?`, accountId)
}

/**
 * Step 2, on the site the visitor is signed in to: `?for=<sibling>&state&challenge`.
 * A pass for a Discord account, or an email account whose address is
 * confirmed, goes back to the sibling; anyone else goes back with `none`
 * (an unconfirmed address is anyone's to type). A sibling this site does not
 * list gets nothing.
 */
/** Whether an account may be carried on to a sibling: not one waiting, nor an unconfirmed address. */
export const passable = (_c: AuthCtx, a: Account): boolean => {
  if (a.discordId !== null) return !isWaiting(a.discordId)
  if (a.passwordEmail) return typeof a.emailVerifiedAt === 'number'
  return true
}

export async function giveHandOff(c: AuthCtx, request: Request, url: URL): Promise<Response> {
  const query = url.searchParams
  const audience = query.get('for')
  const back = siblingAt(c.config.handOff, audience, url)
  const state = query.get('state') ?? ''
  const challenge = query.get('challenge') ?? ''
  if (back === null || audience === null || !NONCE.test(state) || !TOKEN.test(challenge))
    return new Response('Not a hand-off this site gives', { status: 400 })
  back.searchParams.set('from', c.config.handOff?.self ?? '')
  back.searchParams.set('state', state)
  // Echoed, so the sibling can say a button's sign-in failed even without its cookie.
  const ask = signInAsk(query.get('sign-in'))
  if (ask !== null) back.searchParams.set('sign-in', ask)
  const found = await signedInHere(c, request)
  if (found !== null && passable(c, found.account)) {
    const code = await issuePass(
      c.config.sql,
      { accountId: found.account.accountId, audience, challenge },
      c.now(),
      c.tables
    )
    // Signed out meanwhile (a new password closes sessions, then spends passes): no pass.
    if ((await signedInHere(c, request)) === null) {
      await c.config.sql.run(`delete from ${c.tables.passes} where id = ?`, await sha256Hex(code))
      back.searchParams.set('none', '1')
      return redirect(back.href)
    }
    back.searchParams.set('code', code)
  } else {
    const page = c.config.handOff?.signInPage
    if (found === null && page !== undefined && ask === '1') {
      const resume = `${url.pathname}${url.search}`
      return redirect(
        `${sitePath(page, c.frontDoor)}?${new URLSearchParams({ site: audience, to: resume })}`
      )
    }
    // The sibling's "Continue with Discord" or "with Google": straight to it
    // and back here, once (`tried`), so a sign-in that fails cannot loop. An
    // unconfirmed sign-up left signed in here does not stand in its way.
    if ((ask === 'discord' || ask === 'google') && !query.has('tried')) {
      const provider =
        c.config.handOff?.providers?.[ask] ??
        (ask === 'discord'
          ? discordClient(c, url)
            ? c.paths.signIn
            : undefined
          : c.config.google
            ? c.paths.googleSignIn
            : undefined)
      if (provider !== undefined) {
        const resume = new URL(url.href)
        resume.searchParams.set('tried', '1')
        return redirect(
          `${sitePath(provider, c.frontDoor)}?${new URLSearchParams({ to: `${resume.pathname}${resume.search}` })}`
        )
      }
    }
    back.searchParams.set('none', '1')
  }
  return redirect(back.href)
}

export function readHandOff(c: AuthCtx, request: Request, state: string): HandOffCookie | null {
  if (!NONCE.test(state)) return null
  const raw = readCookie(request, handOffCookie(c, state))
  const value = raw ? (fromBase64urlJson(raw) as Partial<HandOffCookie> | null) : null
  return value &&
    typeof value.state === 'string' &&
    typeof value.verifier === 'string' &&
    typeof value.from === 'string'
    ? {
        state: value.state,
        verifier: value.verifier,
        from: value.from,
        to: String(value.to ?? ''),
        ...(value.signIn === true ? { signIn: true } : {}),
        ...(signInAsk(typeof value.ask === 'string' ? value.ask : null) !== null
          ? { ask: value.ask as SignInAsk }
          : {})
      }
    : null
}

/** Who a pass from the sibling names: redeemed from this Worker, with the verifier its challenge holds. Throws on any failure. */
export async function profileFor(
  c: AuthCtx,
  sibling: URL,
  from: string,
  code: string,
  verifier: string
): Promise<HandOffProfile> {
  const res = await fetch(sibling.href, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ code, verifier, for: c.config.handOff?.self ?? '' }),
    redirect: 'manual',
    signal: AbortSignal.timeout(SIBLING_TIMEOUT_MS)
  })
  if (!res.ok) throw new Error(`${from}'s hand-off answered ${res.status}`)
  const body = (await res.json()) as Partial<HandOffProfile> | null
  if (typeof body?.account !== 'string' || !ACCOUNT.test(body.account))
    throw new Error(`${from}'s hand-off named no account`)
  const discordId = typeof body.discordId === 'string' ? body.discordId : null
  if (discordId !== null && !SNOWFLAKE.test(discordId))
    throw new Error(`${from}'s hand-off named a Discord id that is not one`)
  const attached = typeof body.attachedDiscord === 'string' ? body.attachedDiscord : null
  return {
    account: body.account,
    discordId,
    attachedDiscord: attached !== null && SNOWFLAKE.test(attached) ? attached : null,
    ...((discordId ?? attached) !== null &&
    typeof body.username === 'string' &&
    body.username.length <= NAME_MAX
      ? { username: body.username }
      : {}),
    name: typeof body.name === 'string' && body.name.length <= NAME_MAX ? body.name : null,
    avatarUrl: httpsUrl(body.avatarUrl)
  }
}

/**
 * Step 3 and 4, back on the site the link went to: `?state&code` (or `none`).
 * The code is redeemed with the sibling the cookie names, never one the query
 * names, and the visitor lands on `to`, signed in where it all held.
 */
export async function arrive(c: AuthCtx, request: Request, url: URL): Promise<Response> {
  const state = url.searchParams.get('state') ?? ''
  const saved = readHandOff(c, request, state)
  // Only this hand-off's own cookie is cleared; another tab's stays.
  const clear = NONCE.test(state)
    ? setCookie(url, handOffCookie(c, state), '', 0, { path: c.handOffPath })
    : setCookie(url, handOffCookie(c, 'none'), '', 0, { path: c.handOffPath })
  const to = sitePath(saved?.to, c.frontDoor)
  const code = url.searchParams.get('code') ?? ''
  const sibling = siblingAt(c.config.handOff, saved?.from ?? null, url)
  // A "Sign in with" button that comes back signed out is marked failed
  // (`failedMark`); a plain link only lands, whatever went wrong. The sibling
  // echoes the button's ask, so a lost cookie still knows it.
  // A stranger's link can show the message too, but never sign anyone in or out.
  const echoed = signInAsk(url.searchParams.get('sign-in'))
  const button = saved?.signIn === true || echoed !== null
  const ask = saved?.ask ?? echoed
  const own = c.config.handOff?.ownSignIn
  const backSignedOut = (broke = false): Response => {
    // Signed out there too: sign in here, on this site's own page. Only a
    // provider's round trip that came back without a sign-in, or a hand-back
    // that broke, is a failure.
    if (own !== undefined && ask !== null && ask !== '1')
      return redirect(`${sitePath(own, c.frontDoor)}?${new URLSearchParams({ to })}`, [
        clear,
        ...(ask === 'here' && !broke ? [] : failed(c, url, true))
      ])
    return redirect(to, [clear, ...(button ? failed(c, url, true) : [])])
  }
  if (saved !== null && !TOKEN.test(code) && url.searchParams.get('none') === '1')
    return backSignedOut()
  if (
    saved === null ||
    sibling === null ||
    c.config.handOff === undefined ||
    saved.from !== c.config.handOff.trusts ||
    !sameText(saved.state, state) ||
    !TOKEN.test(code)
  ) {
    // A pass this browser did not ask for (another's state, or none): spent
    // now, so the code, if it is ever seen, redeems nothing.
    if (TOKEN.test(code))
      await spend(c, siblingAt(c.config.handOff, c.config.handOff?.trusts ?? null, url), code)
    return backSignedOut()
  }
  let profile: HandOffProfile
  // Saved as `<sibling>:<its account id>`, so two siblings' ids never meet.
  const central = `${saved.from}:`
  // Before the pass is spent: one from before a new password never opens a session dated after it.
  const at = c.now()
  try {
    profile = await profileFor(c, sibling, saved.from, code, saved.verifier)
  } catch (err) {
    reportError(err, { step: 'hand-off', message: 'Hand-off from a sibling site failed' })
    return backSignedOut(true)
  }
  try {
    const centralId = `${central}${profile.account}`
    const accountId = await tiedAccount(c, centralId, profile, at, ask === 'discord')
    if (accountId === 'discord') {
      // An account made ahead waits for its owner's username, which only
      // Discord gives: a first visit to such a site signs in with Discord.
      if (discordClient(c, url) === null) return backSignedOut()
      return redirect(`${c.paths.signIn}?${new URLSearchParams({ to })}`, [clear])
    }
    const token = await openFresh(c, request, accountId, at)
    return redirect(to, [
      clear,
      ...failed(c, url, false),
      setCookie(url, c.sessionCookie, token, SESSION_MS / 1000)
    ])
  } catch (err) {
    reportError(err, { step: 'hand-off', message: 'Hand-off sign-in could not be saved' })
    return backSignedOut(true)
  }
}

/**
 * The account here tied to the sibling's: the account its Discord id signs in
 * to here, tied now if it was not; else the one already tied; else a new one.
 * A blank name or avatar from the sibling never wipes a saved one, and a
 * Discord id is never added to an account that has none, and a tie that
 * names one (`account:<the central site's id>`) never moves, so its name to
 * the rooms never changes under it.
 * `discord` where a first visit must sign in with Discord (`claimWaiting`).
 */
/** Whether a Discord id is attached here to an account born without it. */
export async function attachedHere(c: AuthCtx, discordId: string): Promise<boolean> {
  if (!c.config.password && !c.config.google) return false
  // Only a site without LINKED_DISCORD_SQL reads as none; any other failure throws.
  return (await linkedAccountIdOf(c.config.sql, discordId, c.tables).catch(missingColumn)) !== null
}

/**
 * Whether the account is named to the rooms by its tie (`account:<the
 * central site's id>`): no Discord, not a test account. Such a tie never
 * moves, so nothing it saved loses its owner.
 */
export async function namedByTie(c: AuthCtx, accountId: string): Promise<boolean> {
  if (!c.config.handOff?.centralNames) return false
  const held = await accountById(c.config.sql, accountId, c.tables)
  return held !== null && held.discordId === null && !held.testEmail
}

/**
 * The account made ahead under this Discord username, theirs from now on by the
 * Discord id and the tie, both in one write so another tab finds it whole;
 * `null` where none waits.
 */
async function claimAhead(
  c: AuthCtx,
  centralId: string,
  discordId: string,
  username: string,
  at: number
): Promise<string | null> {
  // Attached here to an account born without it: that one is theirs, by Discord sign-in.
  if (await attachedHere(c, discordId)) return null
  const row = await c.config.sql.first<{ account_id: string }>(
    `update ${c.tables.accounts} set discord_id = ?, central_id = ?, updated_at = ?
     where discord_id = ? returning account_id`,
    discordId,
    centralId,
    at,
    waitingFor(username)
  )
  return row?.account_id ?? null
}

/**
 * The account signing in with this Discord here opens, or `null` where it is
 * nobody yet: its own, one it is attached to, or (`claimWaiting`) one made
 * ahead under its username.
 */
async function discordHere(
  c: AuthCtx,
  discordId: string,
  username: string | null | undefined
): Promise<string | null> {
  const ahead = c.config.claimWaiting && username ? username : undefined
  return (
    (c.config.password || c.config.google
      ? await linkedAccountIdOf(c.config.sql, discordId, c.tables).catch(missingColumn)
      : null) ?? (await accountIdOf(c.config.sql, discordId, ahead, c.tables))
  )
}

/**
 * The account another request made for this person since they were looked up:
 * by a hand-off in another tab, or by the site itself under their Discord id
 * (`accountForPerson`), which is tied here. `null` where there is none.
 */
async function madeMeanwhile(
  c: AuthCtx,
  centralId: string,
  discordId: string | null
): Promise<string | null> {
  const tied = await accountIdOfCentral(c.config.sql, centralId, c.tables)
  if (tied !== null || discordId === null) return tied
  const made = await accountIdOf(c.config.sql, discordId, undefined, c.tables)
  if (made !== null) await tieAccount(c.config.sql, made, centralId, c.tables)
  return made
}

export async function tiedAccount(
  c: AuthCtx,
  centralId: string,
  profile: HandOffProfile,
  at: number,
  /** They pressed "Continue with Discord" here. */
  byDiscordButton = false
): Promise<string | 'discord'> {
  const tied = await accountIdOfCentral(c.config.sql, centralId, c.tables)
  const byDiscord =
    profile.discordId === null
      ? null
      : await accountIdOf(c.config.sql, profile.discordId, undefined, c.tables)
  if (tied !== null && (byDiscord === null || byDiscord === tied || (await namedByTie(c, tied)))) {
    // Kept for what it saved, though the Discord now signs in to another account here: reported, to merge by hand.
    if (byDiscord !== null && byDiscord !== tied)
      reportError(
        new Error(`Hand-off: ${centralId} kept on ${tied}, its Discord on ${byDiscord}`),
        {
          step: 'hand-off'
        }
      )
    // Discord, attached there to an account that has its own here, is somebody
    // else here: what they saved with it is reached by signing in with it.
    if (
      byDiscordButton &&
      c.config.discord &&
      profile.discordId === null &&
      profile.attachedDiscord
    ) {
      // Not one only made ahead for their username: this one is theirs already.
      const theirs = await discordHere(c, profile.attachedDiscord, null)
      if (theirs !== null && theirs !== tied) return 'discord'
    }
    await refreshProfile(c.config.sql, tied, profile, at, c.tables)
    return tied
  }
  if (byDiscord !== null) {
    // The Discord id is who it is: an earlier tie moves to the account that
    // signs in with it (a sibling account deleted and made again, or one
    // that has since added Discord). The account left untied is reported,
    // so what it holds can be merged by hand.
    if (tied !== null)
      reportError(new Error(`Hand-off: ${centralId} moved from ${tied} to ${byDiscord}`), {
        step: 'hand-off'
      })
    await tieAccount(c.config.sql, byDiscord, centralId, c.tables)
    await refreshProfile(c.config.sql, byDiscord, profile, at, c.tables)
    return byDiscord
  }
  // Made ahead for them under their Discord username: theirs from now on. A
  // central site that sends no username leaves it to a Discord sign-in here.
  if (profile.discordId !== null && c.config.claimWaiting) {
    if (!profile.username) return 'discord'
    const ahead = await claimAhead(c, centralId, profile.discordId, profile.username, at).catch(
      async error => {
        const made = await madeMeanwhile(c, centralId, profile.discordId)
        if (made === null) throw error
        return made
      }
    )
    if (ahead !== null) {
      await refreshProfile(c.config.sql, ahead, profile, at, c.tables)
      return ahead
    }
  }
  // Attached here to an account born without it: that account is the
  // player's, but an attached Discord never ties (it can be
  // detached, and a tie would outlast it), so they sign in with it here instead.
  if (profile.discordId !== null && (await attachedHere(c, profile.discordId))) return 'discord'
  // Attached to the account there: where that Discord is someone here, or an
  // account was made ahead under its username, the player signs in with it,
  // rather than land in a new, empty account. A site with no Discord sign-in
  // has nowhere to send them: they land there.
  const attached = profile.discordId === null ? (profile.attachedDiscord ?? null) : null
  if (
    attached !== null &&
    c.config.discord &&
    ((c.config.claimWaiting && !profile.username) ||
      (await discordHere(c, attached, profile.username)) !== null)
  )
    return 'discord'
  const accountId = crypto.randomUUID()
  try {
    await saveTiedAccount(c.config.sql, { accountId, centralId, ...profile }, at, c.tables)
    // Attached to another account here meanwhile (another tab): that one wins.
    if (profile.discordId !== null && (await attachedHere(c, profile.discordId))) {
      await forgetAccount(c.config.sql, accountId, c.tables)
      return 'discord'
    }
    return accountId
  } catch (error) {
    // A first hand-off racing another (two tabs): the other made the account.
    // The other was forgotten for a Discord attached meanwhile: so is this one.
    if (profile.discordId !== null && (await attachedHere(c, profile.discordId))) return 'discord'
    const made = await madeMeanwhile(c, centralId, profile.discordId)
    if (made === null) throw error
    return made
  }
}

/** A pass redeemed with no verifier that can match it, so the sibling spends it. */
export async function spend(c: AuthCtx, sibling: URL | null, code: string): Promise<void> {
  if (sibling === null || c.config.handOff === undefined) return
  await fetch(sibling.href, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ code, verifier: SPENT, for: c.config.handOff.self }),
    redirect: 'manual',
    signal: AbortSignal.timeout(SIBLING_TIMEOUT_MS)
  }).catch(err => reportError(err, { step: 'hand-off', message: 'Could not spend a pass' }))
}

/**
 * `POST hand-off {code, verifier, for}`: a sibling's Worker redeeming a pass
 * this site gave. Spent whatever the answer; answered only for the sibling it
 * was given to, with the verifier whose challenge it holds.
 */
export async function redeem(c: AuthCtx, request: Request): Promise<Response> {
  const refused = (): Response => json({ errorMessage: 'No such pass' }, 401)
  const body = (await request.json().catch(() => null)) as {
    code?: unknown
    verifier?: unknown
    for?: unknown
  } | null
  const { code, verifier } = body ?? {}
  const audience = body?.for
  if (
    typeof code !== 'string' ||
    typeof verifier !== 'string' ||
    typeof audience !== 'string' ||
    !TOKEN.test(code) ||
    !NONCE.test(verifier)
  )
    return json({ errorMessage: 'code, verifier and for' }, 400)
  const pass = await redeemPass(c.config.sql, code, c.now(), c.tables)
  if (
    pass === null ||
    pass.audience !== audience ||
    !sameText(pass.challenge, await sha256Hex(verifier))
  )
    return refused()
  const account = await accountById(c.config.sql, pass.accountId, c.tables)
  if (account === null || isWaiting(account.discordId)) return refused()
  // Only a Discord the account was born with: an attached one can be taken
  // off here by a new password, and the sibling would keep it.
  const discordId = account.discordId
  const attached = account.linkedDiscordId ?? null
  const born = discordId !== null && SNOWFLAKE.test(discordId) ? discordId : null
  const linked = attached !== null && SNOWFLAKE.test(attached) ? attached : null
  const theirs = born ?? linked
  const usernameOf = c.config.handOff?.usernameOf
  // Missing, the sibling asks Discord itself: never a reason to refuse the pass.
  const username =
    theirs === null || usernameOf === undefined
      ? null
      : await usernameOf(theirs).catch(err => {
          reportError(err, { step: 'hand-off', message: 'Could not read a Discord username' })
          return null
        })
  const answer: HandOffProfile = {
    account: account.accountId,
    discordId: born,
    ...(username === null ? {} : { username }),
    attachedDiscord: linked,
    name: account.name,
    avatarUrl: account.avatarUrl
  }
  return new Response(JSON.stringify(answer), {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  })
}
