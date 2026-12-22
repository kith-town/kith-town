import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { detachSignIn, signInsOf } from '../src/console/attach.ts'
import { openKithSession, personOfAccount, sessionFrom } from '../src/console/session.ts'
import { currentPerson, discordOf } from '../src/db/users.ts'
import { discordIdIn } from '../src/people.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { kithPersonOf, siteNamesOf } from '../src/site-names.ts'
import { openSession } from '@kithtown/worker/auth'
import { d1Sql } from '@kithtown/worker/d1'
import { SIGN_IN_TABLES } from '../src/console/session.ts'

/**
 * People keyed by their sign-in account's id (#360): this release reads them
 * as well as the ids of before, so the conversion can go out, or be undone,
 * apart from the code.
 */
const EMAIL = '0b6c8f0e-6f1e-4c39-9d0a-5a4f1c2b3d4e'
const DISCORD = '1c7d9f1f-7a2f-4d4a-8e1b-6b5a2d3c4e5f'
const NOW = new Date('2026-12-22T12:00:00Z')

beforeEach(async () => {
  for (const table of ['person_ids', 'sign_in_sessions', 'sign_in_accounts', 'users'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO sign_in_accounts (account_id, name, discord_id, password_email, email_verified_at, password_hash, created_at, updated_at)
       VALUES (?1, 'Bea', NULL, 'bea@example.com', 1, 'hash', 1, 1), (?2, 'Ada', '1001', NULL, NULL, NULL, 1, 1)`
    ).bind(EMAIL, DISCORD),
    env.DB.prepare(
      `INSERT INTO users (discord_id, discord_user_id, global_name, feed_token)
       VALUES (?1, NULL, 'Bea', 'feed-bea'), (?2, '1001', 'Ada', 'feed-ada')`
    ).bind(EMAIL, DISCORD),
    env.DB.prepare(
      `INSERT INTO person_ids (old_id, user_id) VALUES ('account:' || ?1, ?1), ('1001', ?2)`
    ).bind(EMAIL, DISCORD)
  ])
})

const cookieFor = async (accountId: string) =>
  `kith_session=${await openSession(d1Sql(env.DB), accountId, NOW.getTime(), SIGN_IN_TABLES)}`

describe('somebody keyed by their account', () => {
  it('signs in as themselves, by email or with Discord, and nobody new is made', async () => {
    expect(await sessionFrom(env, await cookieFor(EMAIL), NOW)).toEqual({ userId: EMAIL })
    expect(await sessionFrom(env, await cookieFor(DISCORD), NOW)).toEqual({ userId: DISCORD })
    const again = await openKithSession(env, DISCORD, NOW)
    expect(await sessionFrom(env, `kith_session=${again}`, NOW)).toEqual({ userId: DISCORD })
    const kept = await env.DB.prepare('SELECT count(*) AS n FROM users').first()
    expect(kept).toEqual({ n: 2 })
    expect(await personOfAccount(env, EMAIL)).toBe(EMAIL)
  })

  it('is found by every id they had before', async () => {
    expect(await currentPerson(env, `account:${EMAIL}`)).toBe(EMAIL)
    expect(await currentPerson(env, '1001')).toBe(DISCORD)
    expect(await currentPerson(env, DISCORD)).toBe(DISCORD)
  })

  it('is never taken for whoever has their old Discord now', async () => {
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET discord_user_id = NULL WHERE discord_id = ?').bind(DISCORD),
      env.DB.prepare("UPDATE users SET discord_user_id = '1001' WHERE discord_id = ?").bind(EMAIL)
    ])
    expect(await currentPerson(env, '1001')).toBe(EMAIL)
  })

  it('has the Discord they signed in with, and an account id is never one', async () => {
    expect(await discordOf(env, DISCORD)).toBe('1001')
    expect(await discordOf(env, EMAIL)).toBeNull()
    expect(discordIdIn(EMAIL)).toBeNull()
  })

  it('goes to the game sites by the permanent id, beside the same names as before', async () => {
    expect(await siteNamesOf(env, EMAIL, true)).toEqual({
      accountId: EMAIL,
      discordId: `account:${EMAIL}`,
      aliases: []
    })
    expect(await siteNamesOf(env, DISCORD, true)).toEqual({
      accountId: DISCORD,
      discordId: '1001',
      aliases: []
    })
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE sign_in_accounts SET linked_discord_id = '1002' WHERE account_id = ?"
      ).bind(EMAIL),
      env.DB.prepare("UPDATE users SET discord_user_id = '1002' WHERE discord_id = ?").bind(EMAIL)
    ])
    expect(await siteNamesOf(env, EMAIL, true)).toEqual({
      accountId: EMAIL,
      attachedDiscord: '1002',
      discordId: `account:${EMAIL}`,
      aliases: ['1002']
    })
    // Their own id is another account's by now (that Discord came off it): not theirs to send.
    await env.DB.prepare('UPDATE sign_in_accounts SET linked_discord_id = NULL').run()
    expect(await siteNamesOf(env, EMAIL, true)).toEqual({ discordId: '1002', aliases: [] })
    expect(await kithPersonOf(env, `account:${EMAIL}`)).toBe(EMAIL)
    expect(await kithPersonOf(env, '1001')).toBe(DISCORD)
  })

  it('takes an attached Discord off as themselves', async () => {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE sign_in_accounts SET linked_discord_id = '1002' WHERE account_id = ?"
      ).bind(EMAIL),
      env.DB.prepare("UPDATE users SET discord_user_id = '1002' WHERE discord_id = ?").bind(EMAIL),
      env.DB.prepare(
        "INSERT INTO person_ids (old_id, user_id) VALUES ('1002', ?1), ('merged-id', ?1), ('account:' || ?1, ?1) ON CONFLICT DO NOTHING"
      ).bind(EMAIL)
    ])
    const cookie = await cookieFor(EMAIL)
    const who = await signInsOf(env, cookie, NOW)
    if (!who) throw new Error('signed out')
    expect(who).toMatchObject({ person: EMAIL, attached: ['discord'] })
    expect(await detachSignIn(env, who, 'discord', cookie, NOW)).toBe(true)
    expect(await discordOf(env, EMAIL)).toBeNull()
    // Whoever turns up with that Discord next is not them.
    expect(await currentPerson(env, '1002')).toBe('1002')
    expect(await currentPerson(env, 'merged-id')).toBe('merged-id')
    expect(await currentPerson(env, `account:${EMAIL}`)).toBe(EMAIL)
  })

  it('is forgotten whole, sign-in and all', async () => {
    const cookie = await cookieFor(EMAIL)
    const receipt = await deleteUserData(env, EMAIL)
    expect(receipt.removed).toMatchObject({ users: 1, sign_in_accounts: 1, sign_in_sessions: 1 })
    expect(await sessionFrom(env, cookie, NOW)).toBeUndefined()
    const left = await env.DB.prepare('SELECT old_id FROM person_ids').all()
    expect(left.results).toEqual([{ old_id: '1001' }])
  })
})
