import { Hono } from 'hono'
import type { Env } from '../env.ts'
import { v1Routes } from './v1/routes.ts'
import { otherDoorRefusal } from './doors.ts'
import { CURRENT_ORIGIN } from '../http/legacy-host.ts'
import { holderOf } from './tokens.ts'

/**
 * `api.kith.town/v1`: Kith's third door (phase 13), for anybody's program,
 * as the person whose token it presents (`Authorization: Bearer kith_…`, made
 * on their Account page). The same `/v1`, through the same functions, as kith.town;
 * it takes every read its person may make and a player's own answers only
 * (`src/api/doors.ts`). With no token it answers what anybody may read.
 *
 * Cross-origin pages may call it: a token is no cookie, so a page can only
 * send one its own user gave it.
 */
export const API_HOSTS: readonly string[] = ['api.kith.town', 'api.staging.kith.town']

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, PUT, POST',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-max-age': '86400'
}

type Code = 'unauthenticated' | 'forbidden' | 'not_found'
const STATUS: Record<Code, number> = { unauthenticated: 401, forbidden: 403, not_found: 404 }
const refuse = (code: Code, message: string, extra: Record<string, string> = {}) =>
  Response.json(
    { error: { code, message } },
    { status: STATUS[code], headers: { ...CORS, ...extra } }
  )

function withCors(response: Response): Response {
  const out = new Response(response.body, response)
  for (const [key, value] of Object.entries(CORS)) out.headers.set(key, value)
  return out
}

/** Hono's own idea of an execution context, which a test may leave out. */
type Ctx = Parameters<Hono['fetch']>[2]

export async function tokenDoorFetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  const url = new URL(request.url)
  if (url.pathname === '/' || url.pathname === '/v1' || url.pathname === '/v1/') {
    return Response.json(
      {
        api: 'Kith.town /v1',
        contract: `${url.origin}/v1/openapi.json`,
        tokens: `${CURRENT_ORIGIN}/account`
      },
      { headers: CORS }
    )
  }
  if (!url.pathname.startsWith('/v1/')) return refuse('not_found', 'No such route.')
  const refused = otherDoorRefusal(request.method, url.pathname.slice('/v1'.length))
  if (refused) return refuse('forbidden', refused)

  const authorization = request.headers.get('authorization')
  let viewer: string | undefined
  if (authorization !== null) {
    const bearer = authorization.match(/^Bearer\s+(\S+)$/i)
    viewer = bearer ? await holderOf(env, bearer[1]!, new Date()) : undefined
    // A token that is wrong is refused, never read as nobody: a program would
    // otherwise get public answers and think its token works.
    if (!viewer) {
      return refuse('unauthenticated', 'That is not a Kith.town token, or it was revoked.', {
        'www-authenticate': 'Bearer realm="kith"'
      })
    }
  }

  const app = new Hono<{ Bindings: Env }>()
  app.route('/v1', v1Routes({ via: 'token', viewer: async () => viewer }))
  app.all('*', () => refuse('not_found', 'No such route.'))
  return withCors(await app.fetch(request, env, ctx))
}
