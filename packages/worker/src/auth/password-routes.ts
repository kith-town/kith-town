// Email-and-password sign-in, its rate limits, and what a new password closes.
import { json, readCookie, sitePath } from '../http'
import { reportError } from '../errors/server'
import { sha256Hex } from './crypto'
import type { Limit, LinkKind } from './password'
import {
  checkPassword,
  hashPassword,
  LIMITS,
  linkMail,
  markVerified,
  normalEmail,
  openLink,
  overLimit,
  passwordAccount,
  passwordProblem,
  savePasswordAccount,
  setPassword,
  storedHash,
  useLink
} from './password'
import { accountById, issuePass, openSession, readSession, SESSION_MS } from './store'
import { freshSet, missingColumn, openFresh, openWhileHeld, sessionSet } from './core'
import { dropPasses, passable } from './hand-off'
import type { WaitUntil } from './auth-config'
import { MAIL_TIMEOUT_MS, NoLongerHeld, TookTooLong, inTime } from './auth-shared'
import type { AuthCtx } from './context'
import { forgetUnconfirmed } from './unconfirmed'

/**
 * The caller, for the rate limits: its address as Cloudflare saw it, or for
 * IPv6 its /64, as one home or phone holds a whole /64 to hop around in.
 */
export const callerOf = (_c: AuthCtx, request: Request): string => {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown'
  if (!ip.includes(':')) return ip
  // An IPv4 address carried in IPv6 (`::ffff:1.2.3.4`) is that IPv4 caller.
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip)
  if (v4) return v4[1] ?? ip
  const [head = '', tail = ''] = ip.split('::')
  const left = head === '' ? [] : head.split(':')
  const right = tail === '' ? [] : tail.split(':')
  const groups = ip.includes('::')
    ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
    : left
  return `${groups
    .slice(0, 4)
    .map(g => g.toLowerCase().replace(/^0+(?=.)/, ''))
    .join(':')}::/64`
}

/** Counts this attempt under each key; the 429 to answer when any is over its limit. */
export async function limited(
  c: AuthCtx,
  route: string,
  limit: Limit,
  keys: readonly string[]
): Promise<Response | null> {
  const at = c.now()
  for (const key of keys)
    if (await overLimit(c.config.sql, `${route}:${key}`, limit, at))
      return new Response(
        JSON.stringify({ errorMessage: 'Too many tries. Wait a while and try again.' }),
        {
          status: 429,
          headers: {
            'content-type': 'application/json',
            'cache-control': 'no-store',
            'retry-after': String(Math.ceil(limit.windowMs / 1000))
          }
        }
      )
  return null
}

export const bodyOf = async (_c: AuthCtx, request: Request): Promise<Record<string, unknown>> => {
  const body = (await request.json().catch(() => null)) as unknown
  return body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {}
}

/** A signed-in answer: the new session in its cookie, and where to go next. */
export const signedInAs = async (
  c: AuthCtx,
  request: Request,
  url: URL,
  accountId: string,
  token: string,
  to: unknown
): Promise<Response> =>
  json({ to: sitePath(typeof to === 'string' ? to : null, c.frontDoor) }, 200, [
    sessionSet(c, request, url, token, SESSION_MS / 1000),
    ...(await freshSet(c, url, accountId))
  ])

/**
 * A sibling's sign-in relayed here (`relay`): the sibling's name, the
 * challenge its pass is bound to, and the sibling's pages its emails link to
 * (`url.origin` is then the sibling's).
 */
export interface Relayed {
  site: string
  challenge: string
  pages: { signIn: string; reset: string }
}

/** A pass for the relaying sibling, bound to its challenge: what a relayed sign-in answers. */
export async function passFor(c: AuthCtx, accountId: string, relayed: Relayed): Promise<Response> {
  const code = await issuePass(
    c.config.sql,
    { accountId, audience: relayed.site, challenge: relayed.challenge },
    c.now(),
    c.tables
  )
  return json({ code })
}

/** The longest way back an emailed link carries. */
const BACK_MAX = 512

/**
 * A path to come back to. The confirm page stands for where it was going: its
 * token is that tab's alone, and either link confirms the address by itself.
 */
function pastVerify(c: AuthCtx, to: string): string {
  const path = sitePath(to, '')
  if (path === '') return ''
  const { pathname, searchParams } = new URL(path, 'https://site.invalid')
  const verify = c.config.password?.pages?.verify ?? '/verify-email/'
  return pathname.replace(/\/?$/, '/') === verify
    ? sitePath(searchParams.get('to') ?? '', '')
    : path
}

/**
 * Emails a link of this kind to the address; `false` where no mailer is set or it refused twice.
 * A mailer still at it when the time is up may yet send: that counts as sent, is never sent
 * again, and goes on in `ctx`. Errors are reported, never thrown.
 */
export async function sendLink(
  c: AuthCtx,
  url: URL,
  kind: LinkKind,
  accountId: string,
  email: string,
  relayed?: Relayed,
  /** Where the visitor was going (a path on the site the link opens), kept on the link. */
  to?: unknown,
  ctx?: WaitUntil
): Promise<boolean> {
  const password = c.config.password
  if (!password?.mail) return false
  const page = relayed
    ? kind === 'reset'
      ? relayed.pages.reset
      : relayed.pages.signIn
    : kind === 'reset'
      ? (password.pages?.reset ?? '/reset-password/')
      : (password.pages?.verify ?? '/verify-email/')
  const failed = (err: unknown): false => {
    reportError(err, { step: `password-${kind}-mail` })
    return false
  }
  try {
    const token = await openLink(c.config.sql, accountId, kind, c.now())
    const asked = typeof to === 'string' && to.length <= BACK_MAX ? pastVerify(c, to) : ''
    // Never into a hand-off half done: its cookie is this browser's, and gone within the half hour.
    const { handOff } = c.paths
    const back = handOff !== undefined && asked.startsWith(handOff) ? '' : asked
    const query = new URLSearchParams({ token, ...(back === '' ? {} : { to: back }) })
    const link = `${url.origin}${sitePath(page, '/')}?${query}`
    const asking = relayed ? c.config.handOff?.siteNames?.[relayed.site] : undefined
    const mail = linkMail(kind, email, asking ?? password.site, link, password.site)
    // Once more before giving up: whoever asked is waiting for this email.
    const send = password.mail
    const once = async (): Promise<void> => send(mail)
    const sending = once().catch(once)
    try {
      await inTime(sending, 'The mailer', MAIL_TIMEOUT_MS)
    } catch (err) {
      if (!(err instanceof TookTooLong)) throw err
      reportError(err, { step: `password-${kind}-mail` })
      const rest = sending.catch(failed)
      ctx?.waitUntil(rest)
    }
    return true
  } catch (err) {
    return failed(err)
  }
}

/**
 * `POST sign-up {email, password, name?, to?}`: a new account that signs in by
 * email, signed in at once, and a confirm link sent. An address already
 * taken is a 409, so the page can offer to sign in or reset instead: this
 * route alone says an address has an account, a trade made for a clear
 * sign-up, and it is held to {@link LIMITS} an hour per caller.
 */
export async function signUp(
  c: AuthCtx,
  request: Request,
  url: URL,
  ctx?: WaitUntil,
  relayed?: Relayed
): Promise<Response> {
  const body = await bodyOf(c, request)
  const email = normalEmail(body.email)
  if (email === null) return json({ errorMessage: 'Enter a valid email address' }, 400)
  const problem = passwordProblem(body.password)
  if (problem !== null) return json({ errorMessage: problem }, 400)
  // Signing up would close this browser's session for a new, empty account.
  const current = readCookie(request, c.sessionCookie)
  if (current && (await readSession(c.config.sql, current, c.now(), false, c.tables)) !== null)
    return json({ errorMessage: 'You’re already signed in. Sign out first.' }, 409)
  const over = await limited(c, 'sign-up', LIMITS.signUp, [callerOf(c, request)])
  if (over !== null) return over
  if ((await passwordAccount(c.config.sql, c.tables.accounts, email)) !== null)
    return json({ errorMessage: 'An account already uses this email' }, 409)
  // Never part of the address: the name is shown to everyone at the table.
  const name =
    typeof body.name === 'string' && body.name.trim() !== ''
      ? body.name.trim().slice(0, 64)
      : 'Player'
  const accountId = crypto.randomUUID()
  const at = c.now()
  try {
    await savePasswordAccount(
      c.config.sql,
      c.tables.accounts,
      { accountId, email, hash: await hashPassword(body.password as string), name },
      at
    )
  } catch (error) {
    // Two sign-ups for one address at once: the other made it.
    if ((await passwordAccount(c.config.sql, c.tables.accounts, email)) !== null)
      return json({ errorMessage: 'An account already uses this email' }, 409)
    throw error
  }
  // Counted with resends, so signing up again and again cannot flood the address.
  const mailed =
    !(await overLimit(c.config.sql, `verify-address:${email}`, LIMITS.forgotAddress, at)) &&
    (await sendLink(c, url, 'verify', accountId, email, relayed, body.to, ctx))
  // Relayed, it signs in nowhere until its address is confirmed (`passable`).
  // With no email to confirm it by, the account just made goes again, so
  // signing up once more works instead of saying the address is taken.
  if (relayed && !mailed) {
    const left = await forgetUnconfirmed(c.config.sql, accountId, c.tables)
    // It arrived after all, and its link was opened.
    if (left === 'confirmed')
      return json({ message: 'Your email is confirmed. Sign in with your new password.' }, 202)
    return json(
      {
        errorMessage:
          left === 'gone'
            ? 'We couldn’t send the email to confirm your address, so your account isn’t made yet. Try again in a while.'
            : 'We couldn’t send the email to confirm your address. Your account may be made: in a while, reset your password, which confirms your address too. If no email comes, create your account again.'
      },
      503
    )
  }
  if (relayed)
    return json(
      { message: 'Check your email: open the link there to confirm your address and sign in.' },
      202
    )
  return signedInAs(c, request, url, accountId, await openFresh(c, request, accountId, at), body.to)
}

/**
 * `POST password/sign-in {email, password, to?}`. A wrong address and a wrong
 * password answer alike, in the same time, so neither says which accounts exist.
 */
export async function passwordSignIn(
  c: AuthCtx,
  request: Request,
  url: URL,
  relayed?: Relayed
): Promise<Response> {
  const body = await bodyOf(c, request)
  const email = normalEmail(body.email)
  const password = typeof body.password === 'string' ? body.password : ''
  // A whole table can share one network address, so it gets more tries than one account does.
  const over =
    (await limited(c, 'sign-in-caller', LIMITS.signInCaller, [callerOf(c, request)])) ??
    (email === null
      ? null
      : await limited(c, 'sign-in', LIMITS.signIn, [`${callerOf(c, request)} ${email}`]))
  if (over !== null) return over
  const found =
    email === null ? null : await passwordAccount(c.config.sql, c.tables.accounts, email)
  const ok = await checkPassword(password.slice(0, 1024), found?.hash ?? null)
  if (!ok || found === null)
    return json({ errorMessage: 'That email and password don’t match an account' }, 401)
  if (relayed) return relayedSignIn(c, found, body.confirm, relayed)
  // A new password set while this was being checked leaves no session.
  const token = await openWhileHeld(c, request, found.accountId, c.now(), async () => {
    return (await storedHash(c.config.sql, c.tables.accounts, found.accountId)) === found.hash
  }).catch(err => {
    if (err instanceof NoLongerHeld) return null
    throw err
  })
  if (token === null)
    return json({ errorMessage: 'That email and password don’t match an account' }, 401)
  return signedInAs(c, request, url, found.accountId, token, body.to)
}

/**
 * A relayed sign-in whose password matched: a pass for the sibling, once the
 * address is confirmed. An emailed confirm link's token (`confirm`) for this
 * account confirms it now: whoever holds the link and the password owns it.
 */
export async function relayedSignIn(
  c: AuthCtx,
  found: { accountId: string; hash: string | null },
  confirm: unknown,
  relayed: Relayed
): Promise<Response> {
  const account = await accountById(c.config.sql, found.accountId, c.tables)
  if (account === null)
    return json({ errorMessage: 'That email and password don’t match an account' }, 401)
  if (!passable(c, account)) {
    const at = c.now()
    if (
      !account.passwordEmail ||
      typeof account.emailVerifiedAt === 'number' ||
      (await useLink(c.config.sql, confirm, 'verify', at, found.accountId)) === null
    )
      return json(
        {
          errorMessage:
            'Confirm your email first: open the link we sent you. Lost it? Reset your password, which confirms it too.'
        },
        403
      )
    await markVerified(c.config.sql, c.tables.accounts, found.accountId, at)
  } else if (typeof confirm === 'string') {
    // Confirmed already (by a reset, say): the link is spent all the same.
    await useLink(c.config.sql, confirm, 'verify', c.now(), found.accountId)
  }
  const code = await issuePass(
    c.config.sql,
    { accountId: found.accountId, audience: relayed.site, challenge: relayed.challenge },
    c.now(),
    c.tables
  )
  // A new password set while this was being checked: this pass is spent.
  if ((await storedHash(c.config.sql, c.tables.accounts, found.accountId)) !== found.hash) {
    await c.config.sql.run(`delete from ${c.tables.passes} where id = ?`, await sha256Hex(code))
    return json({ errorMessage: 'That email and password don’t match an account' }, 401)
  }
  return json({ code })
}

/**
 * `POST password/forgot {email}`: a reset link to the address when an account
 * uses it. Answers 204 either way, so it says nothing of which accounts exist.
 */
export async function forgotPassword(
  c: AuthCtx,
  request: Request,
  url: URL,
  ctx?: WaitUntil,
  relayed?: Relayed
): Promise<Response> {
  if (!c.config.password?.mail)
    return json({ errorMessage: 'Password reset isn’t set up on this site yet' }, 503)
  if (!ctx) {
    // Mailing before answering would time out which addresses have accounts.
    reportError(new Error('Forgot-password needs handle(request, ctx)'), {
      step: 'password-forgot'
    })
    return json({ errorMessage: 'Password reset isn’t working right now' }, 500)
  }
  const body = await bodyOf(c, request)
  const email = normalEmail(body.email)
  if (email === null) return json({ errorMessage: 'Enter a valid email address' }, 400)
  const over =
    (await limited(c, 'forgot-caller', LIMITS.forgotCaller, [callerOf(c, request)])) ??
    (await limited(c, 'forgot', LIMITS.forgot, [`${callerOf(c, request)} ${email}`]))
  if (over !== null) return over
  const at = c.now()
  ctx.waitUntil(
    (async () => {
      // Past the address's own limit the mail stops, but the answer is the same.
      if (await overLimit(c.config.sql, `forgot-address:${email}`, LIMITS.forgotAddress, at)) return
      const found = await passwordAccount(c.config.sql, c.tables.accounts, email)
      if (found !== null)
        await sendLink(c, url, 'reset', found.accountId, email, relayed, body.to, ctx)
    })().catch(err => reportError(err, { step: 'password-forgot' }))
  )
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
}

/**
 * `POST password/reset {token, password, to?}`: the new password set, every
 * session of the account closed (whoever else was in is out), and this browser
 * signed in. Attached Google and Discord stay, unless the address was never
 * confirmed ({@link detachAll}). Opening the emailed link also
 * confirms the address.
 */
export async function resetPassword(
  c: AuthCtx,
  request: Request,
  url: URL,
  ctx?: WaitUntil,
  relayed?: Relayed
): Promise<Response> {
  const body = await bodyOf(c, request)
  const problem = passwordProblem(body.password)
  if (problem !== null) return json({ errorMessage: problem }, 400)
  const over = await limited(c, 'reset', LIMITS.link, [callerOf(c, request)])
  if (over !== null) return over
  const at = c.now()
  // Hashed before the link is spent, so a failure here leaves the link working.
  const hash = await hashPassword(body.password as string)
  const accountId = await useLink(c.config.sql, body.token, 'reset', at)
  if (accountId === null)
    return json({ errorMessage: 'This reset link has expired or was already used' }, 410)
  await shutOut(c, accountId)
  // Ahead of the password: should this fail, the owner has no way in yet and
  // asks for another link, rather than a password beside a stranger's sign-in.
  if (!(await confirmed(c, accountId))) await detachAll(c, accountId)
  await setPassword(c.config.sql, c.tables.accounts, accountId, hash, at)
  // A sign-in that checked the old password meanwhile is out too, and any
  // pass one gave a sibling meanwhile is spent.
  await closedAgain(c, accountId, ctx, at)
  if (relayed) return passFor(c, accountId, relayed)
  return signedInAs(c, request, url, accountId, await openFresh(c, request, accountId, at), body.to)
}

/**
 * Everyone who was in, out, before a new password: every session closes, and
 * reset links, recent sign-ins and hand-off passes are spent. Only the
 * password changes: attached Google and Discord stay and still sign in
 * (Jrvs, 22 Dec). The caller closes sessions once more after the new password
 * is saved, for a sign-in that checked the old one meanwhile.
 */
export async function shutOut(c: AuthCtx, accountId: string): Promise<void> {
  await c.config.sql.run(`delete from ${c.tables.sessions} where account_id = ?`, accountId)
  await c.config.sql.run(
    "delete from sign_in_tokens where account_id = ? and kind in ('reset', 'fresh')",
    accountId
  )
  await dropPasses(c, accountId)
}

/**
 * What a sign-in with the old password opened meanwhile, closed, and a reset's
 * address confirmed (`verified`). The siblings hear of it whatever failed, and
 * nobody waits for them where the Worker hands in its context.
 */
async function closedAgain(
  c: AuthCtx,
  accountId: string,
  ctx: WaitUntil | undefined,
  verified?: number
): Promise<void> {
  try {
    await c.config.sql.run(`delete from ${c.tables.sessions} where account_id = ?`, accountId)
    await dropPasses(c, accountId)
    if (verified !== undefined)
      await markVerified(c.config.sql, c.tables.accounts, accountId, verified)
  } finally {
    const told = c.config
      .onNewPassword?.(accountId, c.now())
      .catch((error: unknown) => reportError(error, { step: 'new-password' }))
    if (told && ctx) ctx.waitUntil(told)
    else await told
  }
}

/** Whether the account's address was ever confirmed. */
async function confirmed(c: AuthCtx, accountId: string): Promise<boolean> {
  const row = await c.config.sql.first<{ at: number | null }>(
    `select email_verified_at as at from ${c.tables.accounts} where account_id = ?`,
    accountId
  )
  return row?.at != null
}

/**
 * Attached Google and Discord taken off an account whose address nobody had
 * confirmed. Anyone can sign up with somebody else's address and attach their
 * own sign-in; the owner's reset link must not leave them one.
 */
async function detachAll(c: AuthCtx, accountId: string): Promise<void> {
  for (const column of ['google_id', 'linked_discord_id'])
    await c.config.sql
      .run(`update ${c.tables.accounts} set ${column} = null where account_id = ?`, accountId)
      .catch(missingColumn)
  await c.config.sql.run(`delete from ${c.tables.sessions} where account_id = ?`, accountId)
}

/**
 * `POST email/verify {token}`, signed in to the account the link names: the
 * address confirmed. Signed in, because anyone can sign up with an address:
 * the owner opening the link must not vouch for a stranger's account. Signed
 * out is a 401 (sign in, then open it again); a link for another account, or
 * spent or expired, is a 410.
 */
export async function verifyEmail(c: AuthCtx, request: Request): Promise<Response> {
  const raw = readCookie(request, c.sessionCookie)
  const found = raw ? await readSession(c.config.sql, raw, c.now(), false, c.tables) : null
  if (found === null)
    return json({ errorMessage: 'Sign in to the account to confirm its email' }, 401)
  const over = await limited(c, 'verify', LIMITS.link, [callerOf(c, request)])
  if (over !== null) return over
  const at = c.now()
  const { accountId } = found.account
  const token = (await bodyOf(c, request)).token
  if ((await useLink(c.config.sql, token, 'verify', at, accountId)) === null)
    return json({ errorMessage: 'This link has expired or was already used' }, 410)
  await markVerified(c.config.sql, c.tables.accounts, accountId, at)
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
}

/**
 * `POST password/change {current, password}`, signed in: the current password
 * checked, the new one set, and every session closed (this browser gets a
 * new one). Attached Google and Discord stay.
 * `POST {resend: true}` instead sends the confirm link again.
 */
export async function changePassword(
  c: AuthCtx,
  request: Request,
  url: URL,
  ctx?: WaitUntil
): Promise<Response> {
  const raw = readCookie(request, c.sessionCookie)
  const found = raw ? await readSession(c.config.sql, raw, c.now(), false, c.tables) : null
  if (raw === null || found === null) return json({ errorMessage: 'Not signed in' }, 401)
  const accountId = found.account.accountId
  const body = await bodyOf(c, request)
  const over = await limited(c, 'change', LIMITS.signIn, [callerOf(c, request), accountId])
  if (over !== null) return over
  if (body.resend === true) {
    const email = found.account.passwordEmail
    if (!email) return json({ errorMessage: 'This account has no email to confirm' }, 409)
    if (found.account.emailVerifiedAt != null)
      return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
    // As many confirm mails to one address as forgot sends it resets, no more.
    if (await overLimit(c.config.sql, `verify-address:${email}`, LIMITS.forgotAddress, c.now()))
      return json({ errorMessage: 'Too many tries. Wait a while and try again.' }, 429)
    return (await sendLink(c, url, 'verify', accountId, email, undefined, undefined, ctx))
      ? new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
      : json({ errorMessage: 'Email isn’t set up on this site yet' }, 503)
  }
  const stored = await storedHash(c.config.sql, c.tables.accounts, accountId)
  if (stored === null) return json({ errorMessage: 'This account has no password' }, 409)
  const current = typeof body.current === 'string' ? body.current.slice(0, 1024) : ''
  if (!(await checkPassword(current, stored)))
    return json({ errorMessage: 'Your current password is wrong' }, 403)
  const problem = passwordProblem(body.password)
  if (problem !== null) return json({ errorMessage: problem }, 400)
  const at = c.now()
  const hash = await hashPassword(body.password as string)
  // Every session closes, this one too (a copy of its cookie may be why the
  // password changes); this browser gets a new one.
  await shutOut(c, accountId)
  await setPassword(c.config.sql, c.tables.accounts, accountId, hash, at)
  // A sign-in that checked the old password meanwhile is out too.
  await closedAgain(c, accountId, ctx)
  const token = await openSession(c.config.sql, accountId, at, c.tables)
  const headers = new Headers({ 'cache-control': 'no-store' })
  headers.append('set-cookie', sessionSet(c, request, url, token, SESSION_MS / 1000))
  // The current password was just given: as recent a sign-in as any.
  for (const cookie of await freshSet(c, url, accountId)) headers.append('set-cookie', cookie)
  return new Response(null, { status: 204, headers })
}
