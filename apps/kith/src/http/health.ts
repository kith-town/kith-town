import type { Context } from 'hono'
import type { Env } from '../env.ts'

/**
 * `/healthz`: whether Kith can do anything at all, which is whether its
 * database answers. The deploy and the daily smoke (`bin/smoke`) read only the
 * status, so a database that doesn't is a 503.
 */
export async function health(c: Context<{ Bindings: Env }>): Promise<Response> {
  const environment = c.env.ENVIRONMENT
  // Read by a game site's page too, before it sends somebody here (`/auth/sign-out-from/`).
  c.header('Access-Control-Allow-Origin', '*')
  try {
    await c.env.DB.prepare('SELECT 1').first()
    return c.json({ ok: true, environment })
  } catch (error) {
    console.error('healthz: the database did not answer', error)
    return c.json({ ok: false, environment }, 503)
  }
}
