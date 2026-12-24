import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { Context } from 'hono'
import { MAX_TOKENS, mintToken, revokeToken, tokensOf } from '../tokens.ts'
import { body, json, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { ApiTokens, MadeToken } from './schemas.ts'

/**
 * Your API tokens, for `api.kith.town/v1` (phase 13). Only kith.town's own
 * door, behind the sign-in cookie, makes, lists or revokes them: a token
 * never makes another token, and a sister site never sees them.
 */
const listRoute = createRoute({
  method: 'get',
  path: '/me/tokens',
  summary: 'Your API tokens, without the tokens themselves; kith.town only',
  responses: {
    200: json(ApiTokens, 'Your tokens'),
    401: refusal('Not signed in'),
    403: refusal('Not kith.town’s own door')
  }
})

const makeRoute = createRoute({
  method: 'post',
  path: '/me/tokens',
  middleware: [writeGuard] as const,
  summary: 'Make an API token for api.kith.town; the answer is the only time it is shown',
  request: { ...body(z.object({ name: z.string().trim().min(1).max(60) }).strict()) },
  responses: {
    201: json(MadeToken, 'The new token'),
    400: refusal('No name, or a name too long'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    409: refusal(`Already ${MAX_TOKENS} tokens; revoke one first`),
    415: refusal('Not JSON')
  }
})

const revokeRoute = createRoute({
  method: 'delete',
  path: '/me/tokens/{id}',
  middleware: [writeGuard] as const,
  summary: 'Revoke one of your API tokens: it stops working at once',
  request: { params: z.object({ id: z.string().min(1).max(40) }) },
  responses: {
    200: json(ApiTokens, 'Your tokens now'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not one of your tokens')
  }
})

const notHere = (c: Context<V1Env>) =>
  c.get('via') === 'site'
    ? undefined
    : refuse(c, 'forbidden', 'Tokens are made and revoked on kith.town.')

export function tokenRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(listRoute, async c => {
    const refused = notHere(c)
    if (refused) return refused
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json({ tokens: await tokensOf(c.env, userId) }, 200)
  })

  v1.openapi(makeRoute, async c => {
    const refused = notHere(c)
    if (refused) return refused
    const userId = c.get('userId')!
    const made = await mintToken(c.env, userId, c.req.valid('json').name)
    if (made.ok) return c.json({ ...made.view, token: made.token }, 201)
    if (made.reason === 'too-many')
      return refuse(c, 'conflict', `You have ${MAX_TOKENS} tokens already. Revoke one first.`)
    return refuse(c, 'unauthenticated', 'Sign in first.')
  })

  v1.openapi(revokeRoute, async c => {
    const refused = notHere(c)
    if (refused) return refused
    const userId = c.get('userId')!
    if (!(await revokeToken(c.env, userId, c.req.valid('param').id)))
      return refuse(c, 'not_found', 'That token is already revoked.')
    return c.json({ tokens: await tokensOf(c.env, userId) }, 200)
  })
}
