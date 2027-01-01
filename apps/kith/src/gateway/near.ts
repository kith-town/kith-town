/**
 * A game site's request, answered beside the database (`placement` in cloudflare.config.ts).
 *
 * Cloudflare moves only what reaches a Worker's default entrypoint over HTTP, so `KithGateway`
 * runs beside whoever is asking: from Sydney, each of a join's reads was a trip to Virginia and
 * back. So it hands the request to this Worker's own default entrypoint, through the `SELF`
 * binding, and the whole of it makes that trip once.
 *
 * That entrypoint is the public site, so the request carries who vouches for it: a MAC only
 * Kith can make, over the site the binding named, the person, what is asked and when.
 */
import { sign, verify } from '../console/cookies.ts'
import type { Env } from '../env.ts'
import { isSite } from '../game-sites.ts'
import type { Site } from '../sites/index.ts'

/** Under `/api/`, which reaches the Worker before the site's files do. */
const NEAR = '/api/near'
const SITE = 'kith-near-site'
/** The SHA-256 of its body, and a MAC over that and the rest: `<when>.<hex>`. */
const BODY = 'kith-near-body'
const MAC = 'kith-near-mac'
/** On what it answers there, as no other answer of the site's has. */
const ANSWERED = 'kith-near'
/** How long one is good for: a clock's difference and the trip, no more. */
const MAX_AGE_MS = 60_000

/** What the MAC covers; `viewer` is the header the site names its person in. */
function vouched(request: Request, viewer: string, at: string): string {
  const { pathname, search } = new URL(request.url)
  const { headers, method } = request
  return JSON.stringify([
    at,
    method,
    pathname + search,
    headers.get(SITE),
    headers.get(viewer),
    headers.get(BODY)
  ])
}

async function digest(body: ArrayBuffer): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', body))
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Whether the request is small enough to hold whole: an upload is answered where it came in. */
const small = (request: Request): boolean =>
  request.body === null ||
  (request.headers.get('content-type') ?? '').startsWith('application/json')

/** Ask it there, or null to answer it here: nothing of it was done. */
export async function askNear(
  request: Request,
  env: Env,
  site: Site,
  viewer: string
): Promise<Response | null> {
  if (env.SELF === undefined || !env.CONSOLE_SESSION_SECRET || !small(request)) return null
  const url = new URL(request.url)
  url.pathname = NEAR + url.pathname
  const body = request.body === null ? null : await request.clone().arrayBuffer()
  const { method, headers } = request
  const near = new Request(url, { method, headers, body })
  near.headers.set(SITE, site)
  if (body !== null) near.headers.set(BODY, await digest(body))
  const at = String(Date.now())
  near.headers.set(MAC, `${at}.${await sign(env, 'near', vouched(near, viewer, at))}`)
  const answer = await env.SELF.fetch(near)
  // The site's own "no such page": a version from before this, while a deploy spreads, or one
  // that did not let it in. Taken for Kith's answer, it would say a campaign is gone.
  if (answer.status !== 404 || answer.headers.has(ANSWERED)) return answer
  console.error('a game site’s request was not answered beside the database')
  return null
}

/** The request {@link askNear} sent, as the site made it, and the site; null for any other. */
export async function askedNear(
  request: Request,
  env: Env,
  viewer: string
): Promise<{ request: Request; site: Site } | null> {
  const site = request.headers.get(SITE)
  const [at = '', mac = ''] = (request.headers.get(MAC) ?? '').split('.')
  if (!isSite(site) || !env.CONSOLE_SESSION_SECRET) return null
  if (!/^\d+$/.test(at) || Math.abs(Date.now() - Number(at)) > MAX_AGE_MS) return null
  // Before the body is read, which a stranger may have made as long as they like.
  if (!(await verify(env, 'near', vouched(request, viewer, at), mac))) return null
  const body = request.body === null ? null : await request.arrayBuffer()
  if (request.headers.get(BODY) !== (body === null ? null : await digest(body))) return null
  const url = new URL(request.url)
  url.pathname = url.pathname.slice(NEAR.length)
  const { method, headers } = request
  return { request: new Request(url, { method, headers, body }), site }
}

/** Whether a request to the public site is for {@link askedNear} to read. */
export const isNear = (request: Request): boolean =>
  new URL(request.url).pathname.startsWith(`${NEAR}/`)

/** What was answered there, marked so; null refuses. */
export function nearAnswer(answer: Response | null): Response {
  if (answer === null) return new Response('Not found', { status: 404 })
  const marked = new Response(answer.body, answer)
  marked.headers.set(ANSWERED, '1')
  return marked
}
