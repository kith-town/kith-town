import { env } from 'cloudflare:test'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { tryDm } from '../src/attendance/dm.ts'
import { jeopardyNotice } from '../src/attendance/render.ts'
import { attendanceRows } from '../src/attendance/rows.ts'
import { quorumOf } from '../src/attendance/quorum.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { attachDiscord } from '../src/console/attach.ts'
import { sessionFrom } from '../src/console/session.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { rememberUser } from '../src/db/users.ts'
import { encodeCustomId } from '../src/discord/custom-id.ts'
import { memberOf } from '../src/discord/to-person.ts'
import { createApp } from '../src/http/app.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { loadProjectionTarget } from '../src/projection/target.ts'
import { kithPersonOf, siteNamesOf } from '../src/site-names.ts'
import { fakeDiscord } from './discord.ts'
import { api, as, testEnv } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'
import {
  addMember,
  addPerson,
  AGE_OF_UMBRA,
  clicker,
  discord,
  seedRun,
  SESSION_12
} from './rows.ts'

/**
 * A person's id is Kith's own, and their Discord id only what Discord calls
 * them (#360). Everybody's are the same characters today, so these people's are
 * not: whatever takes one for the other shows here.
 */
const ADA = 'person-ada'
const ADA_DISCORD = '100000000000000001'
const GM = 'person-gm'
const GM_DISCORD = '100000000000000002'
/** Somebody without Discord, whose id doesn't say so. */
const BEA = 'person-bea'

const SESSION_ID = 'age-of-umbra-s12'
const CAMPAIGN = 'age-of-umbra'
const discordSide = await fakeDiscord()
const app = createApp()

let calls: { path: string; body: string }[] = []
let found: object[] = []

beforeEach(async () => {
  calls = []
  found = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    calls.push({ path: url.pathname.replace('/api/v10', ''), body: String(init?.body ?? '') })
    if (url.pathname.endsWith('/members/search')) return Response.json(found)
    return Response.json({ id: 'made-1', channel_id: 'dm-1', roles: [] })
  }) as typeof fetch
  for (const table of [
    'attendance',
    'campaign_members',
    'sessions',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'guild-1', FIRST_CIRCLE_ID)
  await seedRun(AGE_OF_UMBRA, {
    ...SESSION_12,
    startsAt: Math.floor(Date.now() / 1000) + 5 * 86_400,
    endsAt: Math.floor(Date.now() / 1000) + 5 * 86_400 + 3600
  })
  await addPerson(ADA, { discordId: discord(ADA_DISCORD), username: 'ada', globalName: 'Ada' })
  await addPerson(GM, { discordId: discord(GM_DISCORD), username: 'gm', globalName: 'Grace' })
  await addPerson(BEA, { discordId: null, username: null, globalName: 'Bea' })
  await addMember(CAMPAIGN, ADA)
  await addMember(CAMPAIGN, BEA)
  await addMember(CAMPAIGN, GM, { role: 'gm' })
})

const people = () => db(env).select({ id: schema.users.id }).from(schema.users).all()

describe('what comes from Discord', () => {
  it('is written down as the person', async () => {
    const res = await app.fetch(
      await discordSide.press(encodeCustomId({ action: 'attend', arg: 'in', target: SESSION_ID }), {
        user: { id: ADA_DISCORD, username: 'ada', global_name: 'Ada L' }
      }),
      discordSide.env(testEnv())
    )
    expect(res.status).toBe(200)
    const rows = await db(env).select().from(schema.attendance).all()
    expect(rows.map(row => [row.userId, row.intent])).toEqual([[ADA, 'in']])
    // Nobody new was made, and the name Discord sent is theirs.
    expect((await people()).length).toBe(3)
    const ada = await db(env).select().from(schema.users).where(eq(schema.users.id, ADA)).get()
    expect(ada?.globalName).toBe('Ada L')
  })

  it('makes somebody new a person who has that Discord', async () => {
    const id = await rememberUser(env, clicker('100000000000000009', 'new'))
    const row = await db(env).select().from(schema.users).where(eq(schema.users.id, id)).get()
    expect(row?.discordId).toBe('100000000000000009')
  })
})

describe('what goes to Discord', () => {
  const payload = { content: 'hi', components: [], allowed_mentions: { parse: [], roles: [] } }

  it('names them by their Discord id', async () => {
    expect(await tryDm(testEnv(), ADA, payload, FIRST_CIRCLE_ID)).toBe('sent')
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({ recipient_id: ADA_DISCORD })
    await memberOf(testEnv(), 'guild-1', ADA)
    expect(calls.at(-1)?.path).toBe(`/guilds/guild-1/members/${ADA_DISCORD}`)
  })

  it('never names somebody without one', async () => {
    expect(await tryDm(testEnv(), BEA, payload, FIRST_CIRCLE_ID)).toBe('closed')
    await expect(memberOf(testEnv(), 'guild-1', BEA)).rejects.toThrow()
    expect(calls).toEqual([])
  })

  it('mentions the one and says the other by name', async () => {
    const target = (await loadProjectionTarget(env, SESSION_ID))!
    const rows = await attendanceRows(env, SESSION_ID)
    const quorum = { ...quorumOf(target, rows), rule: 'quorum' as const }
    const notice = jeopardyNotice({
      target,
      rows,
      gm: { userId: GM, discordId: discord(GM_DISCORD) },
      quorum,
      asOf: new Date()
    })
    expect(notice.content).toContain(`<@${ADA_DISCORD}>`)
    expect(notice.content).toContain('**Bea**')
    expect(notice.content).not.toContain('person-')
    expect(notice.allowed_mentions.users?.sort()).toEqual([ADA_DISCORD, GM_DISCORD])
  })
})

describe('signing in', () => {
  it('through Discord is as the person', async () => {
    const cookie = await as(ADA)
    expect((await sessionFrom(testEnv(), cookie, new Date()))?.userId).toBe(ADA)
    const account = await db(env).select().from(schema.signInAccounts).get()
    expect(account?.discordId).toBe(ADA_DISCORD)
    const me = (await (await api('GET', '/me', cookie)).json()) as {
      user: { id: string; avatarUrl: string }
    }
    expect(me.user.id).toBe(ADA)
    expect(me.user.avatarUrl).toMatch(/^https:\/\/cdn\.discordapp\.com\/embed\/avatars\//)
  })

  it('goes with everything else when they delete their data', async () => {
    const cookie = await as(ADA)
    await deleteUserData(env, ADA)
    expect(await db(env).select().from(schema.signInAccounts).all()).toEqual([])
    expect(await sessionFrom(testEnv(), cookie, new Date())).toBeUndefined()
  })

  it('knows a Discord by whoever has it when somebody attaches it', async () => {
    await db(env)
      .insert(schema.signInAccounts)
      .values({ accountId: 'by-mail', createdAt: 1, updatedAt: 1 })
    await addPerson('account:by-mail', 'Ada by mail')
    expect(await attachDiscord(env, 'by-mail', discord(ADA_DISCORD))).toBe('merge')
    expect(await attachDiscord(env, 'by-mail', discord('100000000000000007'))).toBe('attached')
    const row = await db(env)
      .select()
      .from(schema.users)
      .where(eq(schema.users.discordId, discord('100000000000000007')))
      .get()
    expect(row?.globalName).toBe('Ada by mail')
  })
})

describe('the game sites', () => {
  it('are told the Discord id and answered as the person', async () => {
    expect(await siteNamesOf(env, ADA, true)).toEqual({ discordId: ADA_DISCORD, aliases: [] })
    expect(await kithPersonOf(env, ADA_DISCORD)).toBe(ADA)
  })
})

describe('picking somebody from the server', () => {
  it('names a person Kith knows, and seats them once however they are named', async () => {
    await env.DB.prepare('UPDATE circles SET owner_user_id = ?').bind(GM).run()
    found = [{ user: { id: ADA_DISCORD, username: 'ada', global_name: 'Ada' } }]
    const cookie = await as(GM)
    const res = await api('GET', `/circles/${FIRST_CIRCLE_ID}/server/people?q=ad`, cookie)
    const { people: picked } = (await res.json()) as { people: { id: string }[] }
    expect(picked.map(person => person.id)).toEqual([ADA])

    const put = await api(
      'PUT',
      `/campaigns/${CAMPAIGN}/members/${ADA_DISCORD}`,
      cookie,
      { characterName: 'Hollow' },
      { origin: 'https://kith.test' }
    )
    expect(put.status).toBe(200)
    const seat = await db(env)
      .select()
      .from(schema.campaignMembers)
      .where(
        and(eq(schema.campaignMembers.campaignId, CAMPAIGN), eq(schema.campaignMembers.userId, ADA))
      )
      .get()
    expect(seat?.characterName).toBe('Hollow')
    expect((await people()).length).toBe(3)
  })
})

describe('the release before, on this schema', () => {
  const held = (key: string) =>
    env.DB.prepare('SELECT discord_user_id AS discord FROM users WHERE discord_id = ?')
      .bind(key)
      .first<{ discord: string | null }>()

  it('keeps who somebody it adds is on Discord', async () => {
    await env.DB.prepare(
      "INSERT INTO users (discord_id, username, feed_token) VALUES ('1001', 'cy', 'ft-cy'), ('account:x', null, 'ft-x')"
    ).run()
    expect(await held('1001')).toEqual({ discord: '1001' })
    expect(await held('account:x')).toEqual({ discord: null })
  })

  it('and somebody it attaches a Discord to', async () => {
    await env.DB.prepare(
      "INSERT INTO users (discord_id, feed_token) VALUES ('account:x', 'ft-x')"
    ).run()
    await env.DB.prepare(
      "UPDATE users SET discord_id = '1001' WHERE discord_id = 'account:x'"
    ).run()
    expect(await held('1001')).toEqual({ discord: '1001' })
  })
})
