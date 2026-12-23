import type { PersonId } from '../../people.ts'
import { z } from '@hono/zod-openapi'
import type { Context, MiddlewareHandler } from 'hono'
import type { Env } from '../../env.ts'
import { ErrorBody } from './schemas.ts'
import type { Refused } from './writes.ts'
import { CURRENT_ORIGIN } from '../../http/legacy-host.ts'

/** What every `/v1` route shares: the env, the refusal shape, the write guard. */
export type V1Env = { Bindings: Env; Variables: { userId: PersonId | undefined; via: Via } }

/**
 * Which door a request came through: kith.town's own (`site`, the viewer off
 * the sign-in cookie), a sister site's, through the KithGateway service
 * binding (`src/gateway/`), named by the binding, or a token's at api.kith.town.
 */
export type Via = 'site' | 'token' | `gateway:${string}`

type Code = z.infer<typeof ErrorBody>['error']['code']
const STATUS = {
  invalid: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  unsupported: 415,
  rate_limited: 429,
  internal: 500
} as const

/** A refusal in the one shape every `/v1` route answers with. */
export function refuse<C extends Code>(c: Context<V1Env>, code: C, message: string) {
  return c.json({ error: { code, message } }, STATUS[code])
}

/**
 * The origin for the links an answer carries (feeds): the site's own, or
 * kith.town for a sister site's door, whose request URL is the binding's.
 */
export const origin = (c: Context<V1Env>) =>
  otherDoor(c) ? CURRENT_ORIGIN : new URL(c.req.url).origin

/**
 * Whether a request came through a door other than kith.town's own (the
 * gateway, the token door). Only a door that says so: a route mounted without
 * one is treated as the site's.
 */
export const otherDoor = (c: Context<V1Env>) => {
  const via = c.get('via') as Via | undefined
  return via !== undefined && via !== 'site'
}

/** A refusal a route documents, under its status. */
export const refusal = (description: string) => ({
  content: { 'application/json': { schema: ErrorBody } },
  description
})

export const json = <T extends z.ZodTypeAny>(schema: T, description: string) => ({
  content: { 'application/json': { schema } },
  description
})
export const Id = z.object({ id: z.string().min(1).max(80) })

/**
 * Only this origin's JSON, signed in or not: for the one write a stranger may
 * make (a typed username on a public listing). On the route, not global, so an
 * unknown path or method still answers 404 first.
 */
export const originGuard: MiddlewareHandler<V1Env> = async (c, next) => {
  const refusedWrite = foreignWrite(c)
  if (refusedWrite) return refusedWrite
  await next()
  return undefined
}

/** Put on every write route, so an unknown path or method still answers 404 first. */
export const writeGuard: MiddlewareHandler<V1Env> = async (c, next) => {
  const refusedWrite = foreignWrite(c)
  if (refusedWrite) return refusedWrite
  if (!c.get('userId')) return refuse(c, 'unauthenticated', 'Sign in first.')
  await next()
  return undefined
}

export const body = <T extends z.ZodTypeAny>(schema: T) => ({
  body: { content: { 'application/json': { schema } }, required: true }
})

/** A shared write's refusal, in `/v1`'s words: somebody else's table is not found, as on every read. */
export function refused(c: Context<V1Env>, outcome: Refused) {
  switch (outcome.refused) {
    case 'closed':
      return refuse(c, 'conflict', outcome.message)
    default:
      return refuse(c, 'not_found', outcome.message)
  }
}

/**
 * A file sent as itself (an upload), signed in and from this origin. Its type
 * is never one a cross-origin page may send without a preflight this origin
 * never answers, which the route checks against what it keeps.
 */
export const uploadGuard: MiddlewareHandler<V1Env> = async (c, next) => {
  const refusedOrigin = foreignOrigin(c)
  if (refusedOrigin) return refusedOrigin
  if (!c.get('userId')) return refuse(c, 'unauthenticated', 'Sign in first.')
  await next()
  return undefined
}

/** The half of the write guard that asks where a request came from. */
function foreignOrigin(c: Context<V1Env>) {
  // Another door rides no cookie: a service binding is no browser, and a token
  // is sent by hand, so there is no origin to ask.
  // Only a door that names itself is excused: a route mounted without one keeps the check.
  if (otherDoor(c)) return undefined
  const fetchSite = c.req.header('sec-fetch-site')
  const from = c.req.header('origin')
  if ((fetchSite && fetchSite !== 'same-origin') || (from && from !== new URL(c.req.url).origin)) {
    return refuse(c, 'forbidden', 'That did not come from Kith.town.')
  }
  return undefined
}

/**
 * Writes come only from this origin. The cookie is SameSite=Lax, which a
 * sibling subdomain still gets sent, so a write must be exactly JSON (no page
 * sends that cross-origin without a preflight this origin never answers) and,
 * when the browser says where it came from, from here.
 */
function foreignWrite(c: Context<V1Env>) {
  const mediaType = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
  if (mediaType !== 'application/json') return refuse(c, 'unsupported', 'Send JSON.')
  return foreignOrigin(c)
}

/** The request's `waitUntil`, when it has one (a test calling the app directly has none). */
export function keepAliveOf(c: Context<V1Env>): ((work: Promise<unknown>) => void) | undefined {
  try {
    const ctx = c.executionCtx
    return work => ctx.waitUntil(work)
  } catch {
    return undefined
  }
}

/** The request's `waitUntil`, or none where there is no execution context (a test's `app.fetch`). */
export function waitUntilOf(c: Context<V1Env>): (work: Promise<unknown>) => void {
  try {
    const ctx = c.executionCtx
    return work => ctx.waitUntil(work)
  } catch {
    return () => undefined
  }
}
