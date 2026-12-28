/**
 * What nearly every test needs: Kith's bindings with its secrets set, a call to
 * the app as a browser would make it, and a signed-in person's cookie. Rows are
 * in `rows.ts`, Discord in `discord.ts`, the queues in `outbox.ts`.
 */
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { SESSION_COOKIE } from '../src/console/cookies.ts'
import type { Env } from '../src/env.ts'
import { createApp } from '../src/http/app.ts'
import { homeBase } from '../src/hub/home-base.ts'
import type { PersonId } from '../src/people.ts'
import { signedIn } from './sign-in.ts'

/** Bindings a test sets over the real ones; `undefined` takes one away. */
type Over = { [K in keyof Env]?: Env[K] | undefined }

/** Kith as deployed, with stand-in secrets. */
export function testEnv(over: Over = {}): Env {
  return {
    ...env,
    CONSOLE_SESSION_SECRET: 'a-secret',
    DISCORD_APPLICATION_ID: 'app-1',
    DISCORD_CLIENT_SECRET: 'shh',
    DISCORD_BOT_TOKEN: 'bot-token',
    ...over
  } as Env
}

/** No game site linked, for {@link testEnv}: `invite-sites.test.ts` has them. */
export const NO_SITES = { SALVAGEUNION: undefined, DUALITY_TOWN: undefined }

/** The cookie header of somebody signed in. */
export async function as(userId: string): Promise<string> {
  return `${SESSION_COOKIE}=${await signedIn(testEnv(), userId)}`
}

const app = createApp()

export interface CallerOptions {
  /** The bindings each call is answered with; {@link testEnv} without. */
  env?: () => Env
  /** What every path starts with, e.g. `/api/v1`. */
  base?: string
  /** Run what the app leaves for after its answer (`waitUntil`) before the call answers. */
  settle?: boolean
}

export type Call = (
  method: string,
  path: string,
  cookie?: string,
  body?: unknown,
  headers?: Record<string, string>
) => Promise<Response>

/** A `call(method, path, cookie, body)` on the app: JSON, or a file's bytes as they are. */
export function caller({
  env: bindings = testEnv,
  base = '',
  settle = false
}: CallerOptions = {}): Call {
  return async (method, path, cookie, body, headers = {}) => {
    const raw = body instanceof Uint8Array
    const request = new Request(`https://kith.test${base}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        ...(body === undefined || raw ? {} : { 'content-type': 'application/json' }),
        // A browser sends a file's length; the Worker refuses an upload without one.
        ...(raw ? { 'content-length': String(body.byteLength) } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers
      },
      body: body === undefined ? null : raw ? body : JSON.stringify(body)
    })
    if (!settle) return app.fetch(request, bindings())
    const ctx = createExecutionContext()
    const res = await app.fetch(request, bindings(), ctx)
    await waitOnExecutionContext(ctx)
    return res
  }
}

/** A call to any path. */
export const call = caller()

/** A call to `/api/v1`. */
export const api = caller({ base: '/api/v1' })

/** A page's own request, from kith.test itself: `visit(path, { method, cookie, body })`. */
export function visitor(bindings: () => Env = testEnv) {
  const ask = caller({ env: bindings })
  return (path: string, init: { method?: string; cookie?: string; body?: unknown } = {}) =>
    ask(init.method ?? 'GET', path, init.cookie, init.body, { origin: 'https://kith.test' })
}

/** Whether somebody is one of a campaign's people, as its page says it. */
export async function isIn(slug: string, userId: PersonId): Promise<boolean> {
  const viewer = { userId, organiser: false }
  return (await homeBase(env, slug, viewer, 'https://kith.test'))?.member ?? false
}

/** An old migration's SQL to run on today's tables: `users.discord_id` is `person_id` since 0090. */
export const onTodaysTables = (sql: string): string =>
  sql.replace(/(sign_in_accounts`?\.)?(`?)\bdiscord_id\b`?/g, (name, signIn, tick) =>
    signIn === undefined ? `${tick}person_id${tick}` : name
  )
