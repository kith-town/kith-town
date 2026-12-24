import type { Context, Hono } from 'hono'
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
import { googleOffered, SIGN_IN_PAGE } from '../console/hand-off.ts'
import type { Env } from '../env.ts'
import { confirmClaimsFor } from '../hub/interest-claims.ts'
import { AUTH_PATHS } from '@kithtown/worker/auth'
import { track } from '../obs/funnel.ts'
import type { PersonId } from '../people.ts'

type App = { Bindings: Env; Variables: { userId: PersonId } }

/** Where Account's "Link Google" goes. */
const LINK_GOOGLE_PATH = '/console/link/google'

/** Account's own routes for a Discord or Google attached beside another sign-in. */
export function attachRoutes(
  app: Hono<App>,
  afterSignIn: (c: Context<App>, person: PersonId) => Promise<void>
): void {
  /**
   * The merge offered after "Link Discord" found Kith already knew that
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
      return c.json({ error: 'That offer ran out. Link Discord again.' }, 409)
    const answer = (await c.req.json<{ merge?: unknown }>().catch(() => ({}))) as {
      merge?: unknown
    }
    c.header('set-cookie', clear(MERGE_COOKIE))
    if (answer.merge !== true) return c.json({ merged: false })
    if (!(await getUser(c.env, await personOfDiscord(c.env, offer.discordId))))
      return c.json({ error: 'That Discord is no longer on Kith.' }, 409)
    if ((await join(c.env, offer.accountId, offer.discordId, true)) !== 'attached')
      return c.json({ error: 'Another account linked that Discord first.' }, 409)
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

  /** How they sign in, what can come off and what can be linked, for Account's "How you sign in". */
  app.get('/console/me/sign-ins', async c => {
    const now = new Date()
    const cookies = c.req.header('cookie')
    const who = await signInsOf(c.env, cookies, now)
    if (!who) return c.json({ error: 'Not signed in. Sign in on the front page.' }, 401)
    return c.json({
      attached: who.attached,
      elsewhere: who.elsewhere,
      has: who.has,
      own: who.own,
      fresh: await signedInJustNow(c.env, cookies, who.account, now),
      google: googleOffered(c.env)
    })
  })

  /**
   * Account's "Link Google": the kit's Google sign-in, which attaches to the
   * account signed in (`link=1`) and says how it went in `kith_linked`. Only
   * for somebody who signed in just now, as the kit asks once they are back;
   * anybody else signs in first, by a way the account already has.
   */
  app.get(LINK_GOOGLE_PATH, async c => {
    const now = new Date()
    const cookies = c.req.header('cookie')
    const who = await signInsOf(c.env, cookies, now)
    if (who && (who.has.google || !googleOffered(c.env))) return c.redirect('/account', 302)
    if (!who || !(await signedInJustNow(c.env, cookies, who.account, now))) {
      const query = new URLSearchParams({ to: LINK_GOOGLE_PATH, ...(who ? { with: who.own } : {}) })
      return c.redirect(`${SIGN_IN_PAGE}?${query}`, 302)
    }
    const query = new URLSearchParams({ link: '1', to: '/account' })
    return c.redirect(`${AUTH_PATHS.googleSignIn}?${query}`, 302)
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
      return c.json({ error: 'Sign in again to change how you sign in.' }, 403)
    const { method } = (await c.req.json<{ method?: unknown }>().catch(() => ({}))) as {
      method?: unknown
    }
    if (method !== 'discord' && method !== 'google')
      return c.json({ error: 'Nothing to take off.' }, 400)
    if (!(await detachSignIn(c.env, who, method, cookies, now)))
      return c.json({ error: 'That’s not attached, or it’s the only way you sign in.' }, 409)
    return c.json({ attached: (await signInsOf(c.env, cookies, now))?.attached ?? [] })
  })
}
