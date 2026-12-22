import { env } from 'cloudflare:test'
import { ACCOUNT_ID } from '../src/people.ts'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/http/app.ts'
import { visitor } from './helpers.ts'

/**
 * Kith without Discord: somebody who signs up by email is a person on Kith,
 * keyed by the kit's stand-in (`account:<id>`) as everybody else is by their
 * Discord id, so Kith's pages open for them.
 */
const app = createApp()

const call = visitor(() => env)

async function signUp(): Promise<string> {
  const made = await call('/auth/sign-up/', {
    method: 'POST',
    body: {
      name: 'Bea',
      email: 'bea@example.com',
      password: 'a long enough password'
    }
  })
  expect(made.status).toBe(200)
  return (made.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
}

/** Their address confirmed, as the link in Kith's email does. */
const confirm = () =>
  env.DB.prepare('UPDATE sign_in_accounts SET email_verified_at = ?').bind(Date.now()).run()

const people = async () =>
  (
    await env.DB.prepare('SELECT count(*) AS n FROM users WHERE discord_user_id IS NULL').first<{
      n: number
    }>()
  )?.n

beforeEach(async () => {
  for (const table of [
    'sign_in_sessions',
    'sign_in_tokens',
    'sign_in_attempts',
    'sign_in_accounts'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await env.DB.prepare('DELETE FROM users WHERE discord_user_id IS NULL').run()
})

describe('a person without Discord', () => {
  it('is nobody on Kith until their address is confirmed', async () => {
    const cookie = await signUp()
    const session = (await (await call('/api/v1/session', { cookie })).json()) as {
      signedIn: boolean
    }
    expect(session.signedIn).toBe(false)
    expect(await people()).toBe(0)
  })

  it('is signed in on Kith, by the name they signed up with', async () => {
    const cookie = await signUp()
    await confirm()
    const session = (await (await call('/api/v1/session', { cookie })).json()) as {
      signedIn: boolean
      user?: { id: string; name: string; avatarUrl: string | null }
    }
    expect(session.signedIn).toBe(true)
    expect(await people()).toBe(1)
    expect(session.user?.id).toMatch(ACCOUNT_ID)
    expect(session.user?.name).toBe('Bea')
    expect(session.user?.avatarUrl).toBeNull()
    // Nobody to DM: Kith reaches them in their Inbox.
    // Never asked about on Discord either: not a bot.
    const row = await env.DB.prepare(
      'SELECT dm_state, bot FROM users WHERE discord_user_id IS NULL'
    ).first<{ dm_state: string; bot: number }>()
    expect(row).toEqual({ dm_state: 'closed', bot: 0 })
  })

  it('deletes their data, sign-in and all, and does not come back', async () => {
    const cookie = await signUp()
    await confirm()
    await call('/api/v1/session', { cookie })
    const gone = await call('/console/me/delete', { method: 'POST', cookie })
    expect(gone.status).toBe(200)
    const left = await env.DB.prepare(
      'SELECT (SELECT count(*) FROM users WHERE discord_user_id IS NULL) AS people, (SELECT count(*) FROM sign_in_accounts) AS accounts'
    ).first<{ people: number; accounts: number }>()
    expect(left).toEqual({ people: 0, accounts: 0 })
    const after = (await (await call('/api/v1/session', { cookie })).json()) as {
      signedIn: boolean
    }
    expect(after.signedIn).toBe(false)
  })

  it('takes their Kith person with them when they delete the account on its page', async () => {
    const cookie = await signUp()
    await confirm()
    await call('/api/v1/session', { cookie })
    expect(await people()).toBe(1)
    const gone = await call('/auth/delete-account/', { method: 'POST', cookie })
    expect(gone.ok).toBe(true)
    expect(await people()).toBe(0)
  })

  it('carries their Kith person in the account download', async () => {
    const cookie = await signUp()
    await confirm()
    await call('/api/v1/session', { cookie })
    const file = (await (await call('/auth/export-account/', { cookie })).json()) as {
      data: Record<string, unknown>
    }
    expect(JSON.stringify(file.data)).toContain('Bea')
    // Their sign-in too, found by its account id.
    expect(file.data.signIn).toBeTruthy()
  })
})
