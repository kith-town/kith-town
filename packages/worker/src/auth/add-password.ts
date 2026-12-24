// An email and password added to an account born by Discord or Google.
import { json, readCookie, sitePath } from '../http'
import type { WaitUntil } from './auth-config'
import type { AuthCtx } from './context'
import { isFresh } from './core'
import {
  addressIn,
  hashPassword,
  LIMITS,
  normalEmail,
  overLimit,
  passwordAccount,
  passwordProblem,
  savePasswordOn,
  useLink
} from './password'
import { bodyOf, callerOf, limited, sendLink } from './password-routes'
import { readSession } from './store'

const TAKEN = 'Another account already signs in with this email'
const HAS_ONE = 'This account already has an email and password'

/**
 * `POST email/add {email, to?}`, signed in within the last few minutes to an
 * account born by Discord or Google: a link sent to the address, which opens
 * the page that sets the password ({@link addPassword}). The account takes the
 * address only then, so nobody holds one they cannot read. Like sign-up, this
 * says when an address is taken, under the same limits.
 */
export async function addEmail(
  c: AuthCtx,
  request: Request,
  url: URL,
  ctx?: WaitUntil
): Promise<Response> {
  const raw = readCookie(request, c.sessionCookie)
  const found = raw ? await readSession(c.config.sql, raw, c.now(), false, c.tables) : null
  if (found === null) return json({ errorMessage: 'Not signed in' }, 401)
  const { accountId, passwordEmail } = found.account
  if (!(await isFresh(c, request, accountId)))
    return json({ errorMessage: 'Sign in again to change how you sign in' }, 403)
  if (passwordEmail) return json({ errorMessage: HAS_ONE }, 409)
  const body = await bodyOf(c, request)
  const email = normalEmail(body.email)
  if (email === null) return json({ errorMessage: 'Enter a valid email address' }, 400)
  const over = await limited(c, 'add-email', LIMITS.signUp, [callerOf(c, request), accountId])
  if (over !== null) return over
  if ((await passwordAccount(c.config.sql, c.tables.accounts, email)) !== null)
    return json({ errorMessage: TAKEN }, 409)
  // Counted with confirm links, so an address gets no more mail by this way than by those.
  if (await overLimit(c.config.sql, `verify-address:${email}`, LIMITS.forgotAddress, c.now()))
    return json({ errorMessage: 'Too many tries. Wait a while and try again.' }, 429)
  return (await sendLink(c, url, 'add', accountId, email, undefined, body.to, ctx))
    ? new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
    : json({ errorMessage: 'We couldn’t send the email. Try again in a while.' }, 503)
}

/**
 * `POST password/add {token, password, to?}`, signed in to the account that
 * asked for the link: its address, now confirmed, and the password sign in to
 * the account from here on, beside what already did. Signed in, as for
 * {@link verifyEmail}: the address's owner opening a stranger's link must not
 * set a password on the stranger's account.
 */
export async function addPassword(c: AuthCtx, request: Request): Promise<Response> {
  const raw = readCookie(request, c.sessionCookie)
  const found = raw ? await readSession(c.config.sql, raw, c.now(), false, c.tables) : null
  if (found === null)
    return json({ errorMessage: 'Sign in to the account to add this email to it' }, 401)
  const body = await bodyOf(c, request)
  const problem = passwordProblem(body.password)
  if (problem !== null) return json({ errorMessage: problem }, 400)
  const over = await limited(c, 'add-password', LIMITS.link, [callerOf(c, request)])
  if (over !== null) return over
  const { accountId, passwordEmail } = found.account
  if (passwordEmail) return json({ errorMessage: HAS_ONE }, 409)
  const at = c.now()
  // Hashed before the link is spent, so a failure here leaves the link working.
  const hash = await hashPassword(body.password as string)
  const email = addressIn(body.token)
  if (email === null || (await useLink(c.config.sql, body.token, 'add', at, accountId)) === null)
    return json(
      { errorMessage: 'This link has expired, was already used, or is for another account' },
      410
    )
  const saved = await savePasswordOn(
    c.config.sql,
    c.tables.accounts,
    { accountId, email, hash },
    at
  )
  if (saved !== 'added') return json({ errorMessage: saved === 'taken' ? TAKEN : HAS_ONE }, 409)
  return json({ to: sitePath(typeof body.to === 'string' ? body.to : null, c.frontDoor) })
}
