import type { Context, Hono } from 'hono'
import { siteNamesOf } from '../site-names.ts'
import { armSignOuts, signOutAsks, tellSignOuts } from '../site-sign-out.ts'
import { executionOf } from './execution.ts'
import {
  detachSignIn,
  join,
  MERGE_COOKIE,
  readMergeCookie,
  signedInJustNow,
  signInsOf,
  standInAccountOf
} from '../console/attach.ts'
import { clear } from '../console/cookies.ts'
import { getUser, personOfDiscord } from '../db/users.ts'
import { settleCampaigns } from '../privacy/switch-off.ts'
import type { Env } from '../env.ts'
import { confirmClaimsFor } from '../hub/interest-claims.ts'
import { track } from '../obs/funnel.ts'
import type { PersonId } from '../people.ts'

type App = { Bindings: Env; Variables: { userId: PersonId } }

/** Account's own routes for a Discord or Google attached beside another sign-in. */
export function attachRoutes(
  app: Hono<App>,
  afterSignIn: (c: Context<App>, person: PersonId) => Promise<void>
): void {
  /**
   * The merge offered after "Attach Discord" found Kith already knew that
   * Discord as somebody: who, for Account to ask; then the yes. Only for the
   * account the offer was made to, signed in, within its ten minutes.
   */
  app.get('/console/me/merge', async c => {
    const now = new Date()
    const cookies = c.req.header('cookie')
    const offer = await readMergeCookie(c.env, cookies, now)
    const account = await standInAccountOf(c.env, cookies, now)
    if (!offer || offer.accountId !== account) return c.json({ offer: null })
    const who = await getUser(c.env, await personOfDiscord(c.env, offer.discordId))
    if (!who) return c.json({ offer: null })
    return c.json({
      offer: { name: who.globalName ?? who.username ?? 'your Discord', username: who.username }
    })
  })

  app.post('/console/me/merge', async c => {
    if (c.req.header('origin') !== new URL(c.req.url).origin) return c.text('Forbidden', 403)
    const now = new Date()
    const cookies = c.req.header('cookie')
    const offer = await readMergeCookie(c.env, cookies, now)
    const account = await standInAccountOf(c.env, cookies, now)
    if (!offer || offer.accountId !== account)
      return c.json({ error: 'That offer ran out. Attach Discord again.' }, 409)
    const answer = (await c.req.json<{ merge?: unknown }>().catch(() => ({}))) as {
      merge?: unknown
    }
    c.header('set-cookie', clear(MERGE_COOKIE))
    if (answer.merge !== true) return c.json({ merged: false })
    if (!(await getUser(c.env, await personOfDiscord(c.env, offer.discordId))))
      return c.json({ error: 'That Discord is no longer on Kith.' }, 409)
    if ((await join(c.env, offer.accountId, offer.discordId, true)) !== 'attached')
      return c.json({ error: 'Another account attached that Discord first.' }, 409)
    const person = await personOfDiscord(c.env, offer.discordId)
    await track(c.env, 'signin.done', { userId: person, detail: 'attach:merged' })
    const merged = await getUser(c.env, person)
    if (merged?.username)
      try {
        await confirmClaimsFor(c.env, { id: person, username: merged.username })
      } catch (error) {
        console.warn('merge: could not confirm interest claims', person, error)
      }
    // What a switched-off account ran is run by somebody here again; the hourly settle is the net.
    await settleCampaigns(c.env).catch(error => console.error('merge: settling failed', error))
    await afterSignIn(c, person)
    return c.json({ merged: true })
  })

  /** What is attached and can come off, for Account's "Other ways you sign in". */
  app.get('/console/me/sign-ins', async c => {
    const who = await signInsOf(c.env, c.req.header('cookie'), new Date())
    if (!who) return c.json({ error: 'Not signed in. Sign in on the front page.' }, 401)
    return c.json({ attached: who.attached, elsewhere: who.elsewhere })
  })

  /**
   * Takes one off, for somebody who signed in within the last ten minutes: a
   * new password leaves them on, so this is how somebody else's comes off.
   */
  app.post('/console/me/sign-ins/detach', async c => {
    if (c.req.header('origin') !== new URL(c.req.url).origin) return c.text('Forbidden', 403)
    const now = new Date()
    const cookies = c.req.header('cookie')
    const who = await signInsOf(c.env, cookies, now)
    if (!who) return c.json({ error: 'Not signed in. Sign in on the front page.' }, 401)
    if (!(await signedInJustNow(c.env, cookies, who.account, now)))
      return c.json(
        { error: 'Sign in again with your email or Google to change how you sign in.' },
        403
      )
    const { method } = (await c.req.json<{ method?: unknown }>().catch(() => ({}))) as {
      method?: unknown
    }
    if (method !== 'discord' && method !== 'google')
      return c.json({ error: 'Nothing to take off.' }, 400)
    // Read while the Discord is on: a site may keep an account of its own for it.
    const names = await siteNamesOf(c.env, who.person)
    // A little ahead: a sign-in with it can still land there until this is written.
    const asks = signOutAsks(who.account, Date.now() + 5000, names)
    if (!(await detachSignIn(c.env, who, method, cookies, now, armSignOuts(c.env, asks))))
      return c.json({ error: 'That’s not attached, or it’s the only way you sign in.' }, 409)
    // Whoever had used it to sign in to a game site is out of there too.
    const told = tellSignOuts(c.env, asks).catch(error =>
      console.error('game sites not told a sign-in was taken off', error)
    )
    const execution = executionOf(c)
    if (execution) execution.waitUntil(told)
    else await told
    return c.json({ attached: (await signInsOf(c.env, cookies, now))?.attached ?? [] })
  })
}
