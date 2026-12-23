import type { DiscordId } from '../people.ts'
import type { Env } from '../env.ts'
import type { InteractionUser } from '../discord/types.ts'

/**
 * Console login. Discord is the only identity Kith has, and this is the only
 * place that fact is at risk of quietly stopping being true.
 *
 * **`identify` and nothing else.** Not `guilds`, not `guilds.members.read`. The
 * cheapest way to guarantee that roles never come from the user's own token is
 * never to have asked for them: membership and roles are read with the *bot*
 * token, from the guild member endpoint, which is a different PR and a different
 * file.
 *
 * **No PKCE.** Kith is a confidential client — it has a client secret — so a
 * verifier adds nothing, and whether Discord's token endpoint accepts one is
 * undocumented. Relying on an undocumented acceptance is how a login breaks
 * silently on somebody else's deploy.
 */
const DISCORD_AUTHORIZE = 'https://discord.com/oauth2/authorize'
const DISCORD_TOKEN = 'https://discord.com/api/v10/oauth2/token'
const DISCORD_ME = 'https://discord.com/api/v10/users/@me'

export const SCOPE = 'identify'

/** How long Discord may take, so a sign-in it never answers ends in words, not a blank page. */
const DISCORD_TIMEOUT_MS = 8_000

/** Where Discord sends the browser back. One value, derived, never configured twice. */
export function redirectUri(origin: string): string {
  return `${origin}/console/callback`
}

export function authorizeUrl(
  env: Env,
  origin: string,
  state: string,
  /** Which Discord account is asked, for somebody signed in here already. */
  choose = false
): string {
  const url = new URL(DISCORD_AUTHORIZE)
  url.searchParams.set('client_id', env.DISCORD_APPLICATION_ID)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('redirect_uri', redirectUri(origin))
  url.searchParams.set('scope', SCOPE)
  url.searchParams.set('state', state)
  // `none` skips Discord's consent screen for somebody who has already granted
  // `identify` — which is every login after the first. The friction that matters
  // is upstream: the link is short-lived and comes from a command only that
  // person can run, so making them re-approve the same scope weekly would buy
  // nothing and train them to click through it.
  url.searchParams.set('prompt', choose ? 'consent' : 'none')
  return url.toString()
}

/**
 * What the code buys: an access token, used once, to ask Discord who signed in.
 * Kith keeps neither it nor the refresh token Discord sends with it.
 */
export interface TokenPair {
  accessToken: string
}

export class OAuthError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'OAuthError'
    this.status = status
  }
}

export async function exchangeCode(env: Env, origin: string, code: string): Promise<TokenPair> {
  return tokenRequest(env, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri(origin)
  })
}

async function tokenRequest(env: Env, fields: Record<string, string>): Promise<TokenPair> {
  const response = await fetch(DISCORD_TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.DISCORD_APPLICATION_ID,
      client_secret: env.DISCORD_CLIENT_SECRET,
      ...fields
    }),
    signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS)
  })

  if (!response.ok) {
    throw new OAuthError(response.status, `token endpoint said ${response.status}`)
  }

  const body = (await response.json()) as { access_token?: string }

  if (!body.access_token) {
    throw new OAuthError(502, 'token response carried no access token')
  }

  return { accessToken: body.access_token }
}

/** Who the token belongs to. The only thing `identify` is for. */
export async function identify(accessToken: string): Promise<InteractionUser> {
  const response = await fetch(DISCORD_ME, {
    headers: { authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS)
  })
  if (!response.ok) throw new OAuthError(response.status, `/users/@me said ${response.status}`)

  const body = (await response.json()) as {
    id?: string
    username?: string
    global_name?: string | null
    avatar?: string | null
  }
  if (!body.id || !body.username) throw new OAuthError(502, '/users/@me carried no user')

  return {
    id: body.id as DiscordId,
    username: body.username,
    global_name: body.global_name ?? null,
    avatar: body.avatar ?? null
  }
}
