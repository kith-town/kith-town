import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { postDayOfOnce } from '../src/attendance/day-of-post.ts'
import { emailNews } from '../src/notify/table-news.ts'
import { dmPlayers } from '../src/attendance/player-dm.ts'
import { openPoll } from '../src/polls/open.ts'
import { dmPoll, postPollPost } from '../src/polls/post.ts'
import { loadProjectionTarget } from '../src/projection/target.ts'
import { resetSettings } from './reset-settings.ts'
import { as, call as ask, testEnv } from './helpers.ts'
import { addCampaign, bothIds } from './rows.ts'

/**
 * A table's Reminders tab (phase 11 step 7): its own day-of hour, whether its
 * players are DMed, its public calendar feed; and a player's own "no" to bot DMs.
 */
const app = createApp()
const GM = '100000000000000001'
const ADA = '100000000000000002'
const BEA = '100000000000000003'
let dms: { to: string; content: string }[] = []

const call = async (method: string, path: string, who?: string, body?: unknown) =>
  ask(method, path, who && (await as(who)), body)

const remind = (content = 'Umbra is today') =>
  dmPlayers(testEnv(), { campaignId: 'umbra', targetId: 's1', label: 'day-of-dm:1', content })

beforeEach(async () => {
  dms = []
  let open = ''
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/users/@me/channels')) {
      open = (JSON.parse(String(init?.body)) as { recipient_id: string }).recipient_id
      return Response.json({ id: `dm-${open}` })
    }
    const dm = url.match(/\/channels\/dm-(\d+)\/messages$/)
    if (dm) {
      dms.push({
        to: dm[1]!,
        content: (JSON.parse(String(init?.body)) as { content: string }).content
      })
      return Response.json({ id: `m${dms.length}` })
    }
    if (/\/members\/\d+/.test(url)) return Response.json({ roles: [] })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch
  for (const table of [
    'poll_dates',
    'date_polls',
    'sessions',
    'jobs',
    'publications',
    'audit_log',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await db(env)
    .insert(schema.users)
    .values(
      [GM, ADA, BEA].map((id, i) => ({
        ...bothIds(id),
        username: `u${i}`,
        globalName: ['Gale', 'Ada', 'Bea'][i]!,
        feedToken: `t${i}`
      }))
    )
  await addCampaign('umbra', { name: 'Umbra', visibility: 'public', circleId: FIRST_CIRCLE_ID })
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'umbra', userId: GM, role: 'gm' },
      { campaignId: 'umbra', userId: ADA, role: 'player' },
      { campaignId: 'umbra', userId: BEA, role: 'player' }
    ])
})

describe('player DMs', () => {
  it("are off until the campaign's GM turns them on", async () => {
    expect(await remind()).toEqual([])
    expect(dms).toEqual([])
  })

  it('reach each player once, and not the GM', async () => {
    await env.DB.prepare("UPDATE campaigns SET player_dms = 1 WHERE id = 'umbra'").run()
    expect((await remind()).sort()).toEqual([ADA, BEA])
    await remind()
    expect(dms.map(d => d.to).sort()).toEqual([ADA, BEA])
  })

  it('point at Kith.town when the campaign has no channel, whatever its circle has', async () => {
    await setSetting(env, SETTING_KEYS.schedulingChannelId, 'everybody', FIRST_CIRCLE_ID)
    await env.DB.prepare("UPDATE campaigns SET player_dms = 1 WHERE id = 'umbra'").run()
    const startsAt = Math.floor(Date.now() / 1000) + 3600
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 's1',
        kind: 'campaign_session',
        campaignId: 'umbra',
        startsAt,
        endsAt: startsAt + 3600
      })
    const today = (await loadProjectionTarget(env, 's1'))!
    // Not while it is on hold: its GM may yet call it off.
    const held = { ...today, session: { ...today.session, state: 'JEOPARDY' as const } }
    await expect(postDayOfOnce(testEnv(), held)).rejects.toThrow(/nowhere to remind/)
    expect(dms).toEqual([])
    // Still looked at again until it starts, in case a channel is picked today; the DM goes once.
    for (let run = 0; run < 2; run++)
      await expect(postDayOfOnce(testEnv(), today)).rejects.toThrow(/nowhere to remind/)
    expect(dms.map(d => d.to).sort()).toEqual([ADA, BEA])
    for (const { content } of dms) expect(content).toContain('/inbox')

    dms = []
    const opened = await openPoll(env, {
      actor: { person: GM as never },
      targetSessionId: 's1',
      campaignId: 'umbra',
      winRule: 'quorum_of_roster',
      winThreshold: 100,
      channelId: undefined,
      dates: [{ startsAt: startsAt + 86_400, endsAt: startsAt + 90_000, source: 'x' }],
      now: new Date()
    })
    if (!opened.ok) throw new Error(opened.reason)
    expect(await postPollPost(testEnv(), opened.pollId)).toBeUndefined()
    await dmPoll(testEnv(), opened.pollId, undefined)
    expect(dms.map(d => d.to).sort()).toEqual([ADA, BEA])
    for (const { content } of dms) expect(content).toContain('/inbox')
  })

  it('reach a player who asked for them, whatever the GM chose, and stop when they say so', async () => {
    const choose = (body: object) => call('PUT', '/api/v1/me/dms', ADA, body)
    const answered = async () =>
      (await (await call('GET', '/api/v1/me/email-reminders', ADA)).json()) as { answered: boolean }
    // Refused by Discord once: asking for them is worth another try.
    await env.DB.prepare("UPDATE users SET dm_state = 'closed'").run()
    expect((await answered()).answered).toBe(false)
    expect(await (await choose({ botDms: true, always: true })).json()).toEqual({
      botDms: true,
      always: true
    })
    // That is their answer to how they want to hear.
    expect((await answered()).answered).toBe(true)
    expect(await remind()).toEqual([ADA])
    // The box on Account alone goes back to the GM's choice.
    await choose({ botDms: true })
    expect(await remind('again')).toEqual([])
  })

  it('are off, and nothing asks again, for whoever keeps it on Kith.town', async () => {
    await env.DB.prepare("UPDATE campaigns SET player_dms = 1 WHERE id = 'umbra'").run()
    await call('PUT', '/api/v1/me/dms', ADA, { botDms: false, always: false, answers: true })
    expect(await (await call('GET', '/api/v1/me/email-reminders', ADA)).json()).toMatchObject({
      emailReminders: false,
      answered: true
    })
    expect(await remind()).toEqual([BEA])
  })

  it('say a session is off, and back on, only to whoever asked for them', async () => {
    await call('PUT', '/api/v1/me/dms', ADA, { botDms: true, always: true })
    await env.DB.prepare("UPDATE campaigns SET player_dms = 1 WHERE id = 'umbra'").run()
    const startsAt = Math.floor(Date.now() / 1000) + 86_400
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 's1',
        kind: 'campaign_session',
        campaignId: 'umbra',
        startsAt,
        endsAt: startsAt + 3600,
        state: 'CANCELLED'
      })
    let mailed = 0
    const EMAIL = { send: async () => ({ messageId: `m${++mailed}` }) } as never
    const mailing = { ...testEnv(), EMAIL }
    const off = { what: 'called-off', sessionId: 's1', label: 'cancelled' } as const
    await emailNews(mailing, off)
    await emailNews(mailing, off)
    expect(dms.map(d => d.to)).toEqual([ADA])
    // In each reader's own zone, as Discord shows it.
    expect(dms[0]!.content).toContain(`<t:${startsAt}:F>, has been called off`)

    await env.DB.prepare("UPDATE sessions SET state = 'SCHEDULED'").run()
    // Whoever a DM told it was off hears it is on, email or none.
    await env.DB.prepare('UPDATE publications SET claimed_at = claimed_at - 60').run()
    // The email of it went and the DM didn't: only the DM is still owed.
    await env.DB.prepare(
      `INSERT INTO publications (id, surface, kind, target_id, state, remote_id, claimed_at)
       VALUES ('email:message:s1:cancelled:' || ?1, 'email', 'message', 's1', 'published', 'x', 1),
              ('email:message:s1:back-on:9:' || ?1, 'email', 'message', 's1', 'published', 'x', unixepoch())`
    )
      .bind(ADA)
      .run()
    await emailNews(mailing, { what: 'back-on', sessionId: 's1', startsAt, at: startsAt - 9 })
    expect(dms.map(d => d.to)).toEqual([ADA, ADA])
    expect(dms[1]!.content).toContain('happening after all')
    // Said by email already, that way owes nothing more.
    expect(mailed).toBe(0)

    // Told by email that it is off again, then changed to DMs: the DM says it is on.
    await env.DB.prepare(
      `INSERT INTO publications (id, surface, kind, target_id, state, remote_id, claimed_at)
       VALUES ('email:message:s1:cancelled:2:' || ?1, 'email', 'message', 's1', 'published', 'x', unixepoch() + 60)`
    )
      .bind(ADA)
      .run()
    await emailNews(mailing, { what: 'back-on', sessionId: 's1', startsAt, at: startsAt - 8 })
    expect(dms).toHaveLength(3)
  })

  it('skip a player who said no on Account, and every player of a test campaign', async () => {
    await env.DB.prepare("UPDATE campaigns SET player_dms = 1 WHERE id = 'umbra'").run()
    expect((await call('PUT', '/api/v1/me/dms', ADA, { botDms: false })).status).toBe(200)
    expect(await (await call('GET', '/api/v1/me/dms', ADA)).json()).toEqual({
      botDms: false,
      always: false
    })
    expect(await remind()).toEqual([BEA])

    await env.DB.prepare("UPDATE campaigns SET staging = 1 WHERE id = 'umbra'").run()
    expect(
      await dmPlayers(testEnv(), {
        campaignId: 'umbra',
        targetId: 's2',
        label: 'day-of-dm:2',
        content: 'x'
      })
    ).toEqual([])
  })

  it('go on past a player Discord refuses, then fail so the retry reaches only them', async () => {
    await env.DB.prepare("UPDATE campaigns SET player_dms = 1 WHERE id = 'umbra'").run()
    const mocked = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/users/@me/channels') && String(init?.body).includes(ADA))
        return new Response('boom', { status: 500 })
      return mocked(input, init)
    }) as typeof fetch
    await expect(remind()).rejects.toThrow()
    expect(dms.map(d => d.to)).toEqual([BEA])
    globalThis.fetch = mocked
    expect(await remind()).toEqual([ADA])
    expect(dms.map(d => d.to).sort()).toEqual([ADA, BEA])
  })
})

describe('the Reminders tab', () => {
  it("saves the campaign's hour and DMs, for whoever runs it", async () => {
    const res = await call('PATCH', '/api/v1/campaigns/umbra', GM, {
      dayOfHour: 7,
      playerDms: true
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      dayOfHour: 7,
      playerDms: true,
      circleDayOfHour: 8,
      publicFeed: 'https://kith.town/ics/table/umbra.ics'
    })
    expect((await call('PATCH', '/api/v1/campaigns/umbra', ADA, { playerDms: false })).status).toBe(
      404
    )
    const back = await call('PATCH', '/api/v1/campaigns/umbra', GM, { dayOfHour: null })
    expect(await back.json()).toMatchObject({ dayOfHour: null, playerDms: true })
  })
})

describe("a campaign's public calendar feed", () => {
  beforeEach(async () => {
    const at = Math.floor(Date.now() / 1000) + 86_400
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 's1',
        kind: 'campaign_session',
        campaignId: 'umbra',
        startsAt: at,
        endsAt: at + 3600,
        location: 'Ada’s flat'
      })
  })

  it("lists a public campaign's sessions, without where they meet", async () => {
    const res = await call('GET', '/ics/table/umbra.ics')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('public, max-age=900')
    const body = await res.text()
    expect(body).toContain('BEGIN:VEVENT')
    expect(body).not.toContain('Ada’s flat')
  })

  it('is a bare 404 for a members-only or test campaign', async () => {
    await env.DB.prepare("UPDATE campaigns SET visibility = 'members' WHERE id = 'umbra'").run()
    expect((await call('GET', '/ics/table/umbra.ics')).status).toBe(404)
    await env.DB.prepare(
      "UPDATE campaigns SET visibility = 'public', staging = 1 WHERE id = 'umbra'"
    ).run()
    expect((await call('GET', '/ics/table/umbra.ics')).status).toBe(404)
    expect((await call('GET', '/ics/table/umbra')).status).toBe(404)
  })
})
