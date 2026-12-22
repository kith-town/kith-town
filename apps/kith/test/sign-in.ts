import type { Env } from '../src/env.ts'
import { openKithSession } from '../src/console/session.ts'

/** A kit session for this Discord id: the session cookie's value, as a sign-in leaves it. */
export async function signedIn(env: Env, userId: string, now: Date = new Date()): Promise<string> {
  const token = await openKithSession(env, userId, now)
  if (token === undefined) throw new Error('no session opened')
  return token
}
