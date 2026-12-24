import type { Hono } from 'hono'
import { clear, readCookie, SESSION_COOKIE } from '../console/cookies.ts'
import { HAND_OFF_PATH } from '../console/hand-off.ts'
import { anySession, sessionFrom } from '../console/session.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { deleteUserData, describeReceipt } from '../privacy/delete.ts'
import { isOff, switchOff, switchOn } from '../privacy/switch-off.ts'

type App = { Bindings: Env; Variables: { userId: PersonId } }

/** What Account says once the account is switched off, on the signed-out front page. */
const SWITCHED_OFF =
  'Your Kith.town account is deactivated and you are signed out. Your game site accounts and characters are as they were, but the campaigns only you run are hidden there too. Signing in to Kith.town again brings it all back.'

/** The two ways to leave, both for whoever is signed in and nobody else: no id is ever read. */
export function accountRoutes(app: Hono<App>): void {
  /** Deactivate account: switched off, nothing erased (`switchOff`). */
  app.post('/console/me/off', async c => {
    if (c.req.header('origin') !== new URL(c.req.url).origin) return c.text('Forbidden', 403)
    const now = new Date()
    const session = await sessionFrom(c.env, c.req.header('cookie'), now)
    if (!session) return c.json({ error: 'Not signed in. Sign in on the front page.' }, 401)
    await switchOff(c.env, session.userId, now)
    c.header('set-cookie', clear(SESSION_COOKIE))
    return c.json({ said: SWITCHED_OFF })
  })

  /**
   * Delete account permanently: everything erased.
   *
   * The deleted id is the session's and comes from nowhere else. **The body
   * is not read at all** — an endpoint that accepts an id is an endpoint that
   * erases someone else's data.
   */
  app.post('/console/me/delete', async c => {
    if (c.req.header('origin') !== new URL(c.req.url).origin) return c.text('Forbidden', 403)
    const cookie = c.req.header('cookie')
    const now = new Date()
    // One switched off may be erased too, without being switched on for it.
    const person =
      (await sessionFrom(c.env, cookie, now))?.userId ?? (await anySession(c.env, cookie, now))
    if (!person) return c.json({ error: 'Not signed in. Sign in on the front page.' }, 401)

    const receipt = await deleteUserData(c.env, person)
    // The cookie goes with the row it authenticated. Leaving it set would mean a
    // console that greets somebody it no longer holds anything about.
    c.header('set-cookie', clear(SESSION_COOKIE))
    return c.json({ receipt, said: describeReceipt(receipt) })
  })
}

/** Whether a sign-in goes on to a game site, by way of the hand-off, rather than to Kith.town. */
export function passingThrough(next: string | undefined): boolean {
  if (!next) return false
  try {
    return decodeURIComponent(next).includes(HAND_OFF_PATH)
  } catch {
    return next.includes(HAND_OFF_PATH)
  }
}

/** Whether a sign-in goes on to a page of Kith.town's, rather than stopping at `/signed-in/`. */
function goesOn(to: string | undefined): boolean {
  if (!to) return false
  const page = new URL(to, 'https://kith.town')
  return !page.pathname.startsWith('/signed-in') || page.searchParams.has('to')
}

/** Switches a deactivated account back on at a sign-in, which must go through whatever comes of it. */
export async function onAgain(env: Env, person: PersonId): Promise<void> {
  try {
    if (await isOff(env, person)) await switchOn(env, person)
  } catch (error) {
    console.error('switching an account back on failed', person, error)
  }
}

const NOT_SIGN_INS = ['/auth/session', '/auth/password/change']

/**
 * The kit's answer to a sign-in by email or Google: one to Kith.town itself
 * switches a deactivated account back on, as Discord's does (`afterSignIn`).
 */
export async function backOn(env: Env, path: string, answer: Response): Promise<void> {
  // A session renewed, or a password changed, is nobody signing in.
  if (NOT_SIGN_INS.some(start => path.startsWith(start))) return
  const cookies = answer.headers
    .getSetCookie()
    .map(line => line.split(';')[0])
    .join('; ')
  if (!readCookie(cookies, SESSION_COOKIE)) return
  const told = answer.headers.get('location')
    ? undefined
    : ((await answer
        .clone()
        .json()
        .catch(() => null)) as { to?: string } | null)
  const to = answer.headers.get('location') ?? told?.to
  if (passingThrough(to)) return
  // A forgotten password set anew: Kith.town's own sign-in says where its reader was going.
  // Without that it was asked for at a game site, or nobody can tell: it stays off, and
  // the page it opens says how to bring the account back.
  if (path.startsWith('/auth/password/reset') && !goesOn(to)) return
  const person = await anySession(env, cookies, new Date())
  if (person !== undefined) await onAgain(env, person)
}
