// Giving a pass: the hand-off's step on the site the visitor is signed in to (see ./hand-off.ts).
import { readCookie, redirect, sitePath } from '../http'
import { isWaiting, NONCE, type SignInAsk, signInAsk, siblingAt, TOKEN } from './auth-shared'
import type { AuthCtx } from './context'
import { discordClient, signedInHere } from './core'
import { sha256Hex } from './crypto'
import { type Account, issuePass } from './store'

/** Whether an account may be carried on to a sibling: not one waiting, nor an unconfirmed address. */
export const passable = (_c: AuthCtx, a: Account): boolean => {
  if (a.discordId !== null) return !isWaiting(a.discordId)
  if (a.passwordEmail) return typeof a.emailVerifiedAt === 'number'
  return true
}

/** Where the button's provider signs in here, or undefined for a button that names none, or one not set up. */
function providerFor(c: AuthCtx, url: URL, ask: SignInAsk | null): string | undefined {
  if (ask !== 'discord' && ask !== 'google') return undefined
  const own =
    ask === 'discord'
      ? discordClient(c, url) && c.paths.signIn
      : c.config.google && c.paths.googleSignIn
  return c.config.handOff?.providers?.[ask] ?? (own || undefined)
}

/** Names the request's session in a URL, and opens nothing. */
const sessionMark = async (c: AuthCtx, request: Request): Promise<string> =>
  (await sha256Hex(`tried:${readCookie(request, c.sessionCookie) ?? ''}`)).slice(0, 16)

/**
 * Step 2, on the site the visitor is signed in to: `?for=<sibling>&state&challenge`.
 * A pass for a Discord account, or an email account whose address is
 * confirmed, goes back to the sibling; anyone else goes back with `none`
 * (an unconfirmed address is anyone's to type). A sibling this site does not
 * list gets nothing.
 */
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
  // The sibling's "Continue with Discord" or "with Google": straight to it and
  // back here, once (`tried`), so a sign-in that fails cannot loop. Signed in
  // here already too, as it may be to another account they mean to go
  // (`choose`, for the provider to ask which; a sibling they signed out of sends
  // it too). `tried` names the session they
  // left on: back on the same one, they did not go through with it.
  const provider = providerFor(c, url, ask)
  const session = found === null ? '1' : await sessionMark(c, request)
  const tried = query.get('tried')
  if (provider !== undefined && tried === null) {
    const resume = new URL(url.href)
    resume.searchParams.set('tried', session)
    const to = `${resume.pathname}${resume.search}`
    const choose = query.get('choose') === '1' || (found !== null && passable(c, found.account))
    return redirect(
      `${sitePath(provider, c.frontDoor)}?${new URLSearchParams({ to, ...(choose ? { choose: '1' } : {}) })}`
    )
  }
  // `none`: a central site whose own sign-in says it was turned back, or failed.
  const stayed = (found !== null && tried === session) || query.get('none') === '1'
  if (found !== null && passable(c, found.account) && !stayed) {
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
      // Another try from there may go through.
      const resume = new URL(url.href)
      resume.searchParams.delete('none')
      const to = `${resume.pathname}${resume.search}`
      return redirect(
        `${sitePath(page, c.frontDoor)}?${new URLSearchParams({ site: audience, to })}`
      )
    }
    back.searchParams.set('none', '1')
  }
  return redirect(back.href)
}
