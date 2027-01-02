import { drainJobs } from '../src/jobs/drain.ts'
import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import type { OutboxMessage } from '../src/env.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { changeSession } from '../src/sessions/change.ts'
import { leaveForming } from '../src/campaigns/forming-signup.ts'
import { dropLostAnswers } from '../src/campaigns/starting.ts'
import { carryOver } from '../src/polls/carry-over.ts'
import { moveSession } from '../src/polls/move.ts'
import { RESCHEDULE_JOB } from '../src/polls/reschedule.ts'
import { cancelSession } from '../src/sessions/lifecycle.ts'
import { restoreSession } from '../src/sessions/restore.ts'
import { resetSettings } from './reset-settings.ts'
import { as, caller, testEnv } from './helpers.ts'
import { addPerson, bothIds, seedRun } from './rows.ts'
import { outboxInto } from './outbox.ts'

/**
 * The inbox: what waits on whom, and the answers it gives in place. Each kind
 * belongs to the people the bot DMs about it, and goes once it is dealt with.
 */
const app = createApp()
const SESSION_ID = 'age-of-umbra-s12'
const CAMPAIGN = 'age-of-umbra'
const NOW = Math.floor(Date.now() / 1000)
const STARTS_AT = NOW + 10 * 86_400
let sent: OutboxMessage[] = []

const bindings = () => testEnv({ OUTBOX: outboxInto(() => sent) })

const api = caller({ env: bindings, base: '/api/v1' })

async function inbox(userId: string) {
  const res = await api('GET', '/me/inbox', await as(userId))
  expect(res.status).toBe(200)
  return ((await res.json()) as { items: { id: string; kind: string }[] }).items
}

const kinds = async (userId: string) => (await inbox(userId)).map(item => item.id)

beforeEach(async () => {
  sent = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    // Nobody holds the organiser role.
    if (/\/members\/\w+/.test(url)) return Response.json({ roles: [] })
    return Response.json({ id: 'msg-1', channel_id: 'chan-1' })
  }) as typeof fetch

  for (const table of [
    'suggestions',
    'stop_signs',
    'server_requests',
    'session_logs',
    'publications',
    'poll_responses',
    'poll_dates',
    'date_polls',
    'attendance',
    'audit_log',
    'jobs',
    'signups',
    'sessions',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users',
    'settings',
    'circle_settings'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.timezone, 'America/New_York', FIRST_CIRCLE_ID)
  await seedRun(
    { name: 'Age of Umbra', discordChannelId: 'chan-1', discordRoleId: 'role-1' },
    { number: 12, startsAt: STARTS_AT, endsAt: STARTS_AT + 3 * 3600, location: 'The Wreck' }
  )
  await env.DB.prepare('DELETE FROM jobs').run()

  const people = ['gm-1', 'p-1', 'p-2', 'stranger']
  await db(env)
    .insert(schema.users)
    .values(
      people.map(id => ({
        ...bothIds(id),
        username: `u${id}`,
        globalName: id.toUpperCase(),
        feedToken: `tok${id}`
      }))
    )
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: CAMPAIGN, userId: 'gm-1', role: 'gm' as const, joinedAt: 1 },
      { campaignId: CAMPAIGN, userId: 'p-1', role: 'player' as const, joinedAt: 2 },
      { campaignId: CAMPAIGN, userId: 'p-2', role: 'player' as const, joinedAt: 3 }
    ])
})

async function putOnHold() {
  await db(env)
    .insert(schema.attendance)
    .values({ sessionId: SESSION_ID, userId: 'p-1', intent: 'out' })
  await db(env)
    .update(schema.sessions)
    .set({ state: 'JEOPARDY' })
    .where(eq(schema.sessions.id, SESSION_ID))
}

describe('GET /api/v1/me/inbox', () => {
  it('refuses somebody not signed in', async () => {
    expect((await api('GET', '/me/inbox')).status).toBe(401)
  })

  it('is empty when nothing waits', async () => {
    expect(await inbox('gm-1')).toEqual([])
  })
})

describe('an evening on hold', () => {
  it('waits on the GM, naming who is out, and on nobody else in the campaign', async () => {
    await putOnHold()
    const [item] = await inbox('gm-1')
    expect(item).toMatchObject({
      kind: 'on-hold',
      id: `on-hold:${SESSION_ID}`,
      table: { id: CAMPAIGN, name: 'Age of Umbra' },
      session: { id: SESSION_ID, startsAt: STARTS_AT },
      out: ['P-1']
    })
    expect(await inbox('p-2')).toEqual([])
    expect(await inbox('p-1')).toEqual([])
  })

  it('tells the GM it is short, where the campaign asks for a number of players', async () => {
    await db(env)
      .update(schema.campaigns)
      .set({ quorum: 2 })
      .where(eq(schema.campaigns.id, CAMPAIGN))
    await putOnHold()
    const [item, ...rest] = await inbox('gm-1')
    expect(rest).toEqual([])
    expect(item).toMatchObject({
      kind: 'short',
      session: { id: SESSION_ID },
      saidIn: 0,
      required: 2
    })
    // P-1 said no; only the quiet ones are named.
    expect(JSON.stringify(item)).toContain('P-2')
    expect(JSON.stringify(item)).not.toContain('P-1')
    expect(await inbox('p-2')).toEqual([])
    // On a break, it isn't going ahead anyway.
    await db(env).update(schema.campaigns).set({ state: 'HIATUS' })
    expect(await inbox('gm-1')).toEqual([])
    await db(env).update(schema.campaigns).set({ state: 'RUNNING' })
    // Enough have said yes since: nothing to know.
    await db(env)
      .insert(schema.attendance)
      .values(
        ['gm-1', 'p-2'].map(userId => ({ sessionId: SESSION_ID, userId, intent: 'in' as const }))
      )
    expect(await inbox('gm-1')).toEqual([])
  })

  it('waits on the first GM only, the one the DM goes to and who may answer it', async () => {
    await db(env)
      .insert(schema.users)
      .values({ ...bothIds('gm-2'), username: 'ugm-2', feedToken: 'tokgm-2' })
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: CAMPAIGN, userId: 'gm-2', role: 'gm' as const, joinedAt: 9 })
    await putOnHold()
    expect(await kinds('gm-1')).toEqual([`on-hold:${SESSION_ID}`])
    expect(await inbox('gm-2')).toEqual([])
  })

  it('waits on whoever runs the circle only when it has no GM and names no admin', async () => {
    await env.DB.prepare("UPDATE circles SET owner_user_id = 'stranger' WHERE id = ?")
      .bind(FIRST_CIRCLE_ID)
      .run()
    try {
      await putOnHold()
      expect(await inbox('stranger')).toEqual([])
      await db(env)
        .update(schema.campaignMembers)
        .set({ role: 'player' })
        .where(eq(schema.campaignMembers.userId, 'gm-1'))
      expect(await kinds('stranger')).toEqual([`on-hold:${SESSION_ID}`])
      await setSetting(env, SETTING_KEYS.adminUserId, 'p-2', FIRST_CIRCLE_ID)
      expect(await inbox('stranger')).toEqual([])
    } finally {
      await env.DB.prepare('UPDATE circles SET owner_user_id = NULL WHERE id = ?')
        .bind(FIRST_CIRCLE_ID)
        .run()
    }
  })

  it("waits on the circle's admin too", async () => {
    await setSetting(env, SETTING_KEYS.adminUserId, 'p-2', FIRST_CIRCLE_ID)
    await putOnHold()
    expect(await kinds('p-2')).toEqual([`on-hold:${SESSION_ID}`])
  })

  it('is not on hold while nobody on the roster is out', async () => {
    await db(env)
      .update(schema.sessions)
      .set({ state: 'JEOPARDY' })
      .where(eq(schema.sessions.id, SESSION_ID))
    expect(await inbox('gm-1')).toEqual([])
  })

  it('is called off from the inbox, the same way as from the DM', async () => {
    await putOnHold()
    const res = await api('POST', `/sessions/${SESSION_ID}/gm-call`, await as('gm-1'), {
      choice: 'cancel',
      startsAt: STARTS_AT
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      outcome: 'cancelled',
      message: expect.not.stringContaining('**')
    })
    const row = await db(env)
      .select({ state: schema.sessions.state })
      .from(schema.sessions)
      .where(eq(schema.sessions.id, SESSION_ID))
      .get()
    expect(row?.state).toBe('CANCELLED')
    expect(await inbox('gm-1')).toEqual([])
  })

  it('goes ahead without them, and is asked no more', async () => {
    await putOnHold()
    const res = await api('POST', `/sessions/${SESSION_ID}/gm-call`, await as('gm-1'), {
      choice: 'play',
      startsAt: STARTS_AT,
      out: ((await inbox('gm-1')) as { outKey?: string }[])[0]?.outKey
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ outcome: 'playing' })
    expect(await inbox('gm-1')).toEqual([])
  })

  it('finds another date by arming the same reschedule job', async () => {
    await putOnHold()
    const res = await api('POST', `/sessions/${SESSION_ID}/gm-call`, await as('gm-1'), {
      choice: 'move',
      startsAt: STARTS_AT
    })
    expect(res.status).toBe(200)
    const job = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `${RESCHEDULE_JOB}:${SESSION_ID}`))
      .get()
    expect(job).toBeDefined()
    // Answered: still on hold until the poll settles it, but nothing more is asked.
    expect(await inbox('gm-1')).toEqual([])
  })

  const askAbout = async (slots: { startsAt: number; endsAt: number }[], who = 'gm-1') =>
    api('POST', `/sessions/${SESSION_ID}/gm-call`, await as(who), {
      choice: 'move',
      startsAt: STARTS_AT,
      slots
    })
  const later = (days: number) => ({
    startsAt: STARTS_AT + days * 86_400,
    endsAt: STARTS_AT + days * 86_400 + 7200
  })

  it('asks the table about the days its GM picked, there and then', async () => {
    await putOnHold()
    const res = await askAbout([later(2), later(5)])
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      outcome: 'asking',
      message: expect.stringContaining('a poll with 2 days')
    })
    const dates = await db(env).select().from(schema.pollDates).all()
    expect(dates.map(date => date.startsAt).sort()).toEqual([later(2).startsAt, later(5).startsAt])
    expect(await kinds('gm-1')).not.toContain(`on-hold:${SESSION_ID}`)
  })

  it('asks about a day once, and not while a poll is being opened', async () => {
    await putOnHold()
    expect((await askAbout([later(2), later(2)])).status).toBe(400)
    const id = `${RESCHEDULE_JOB}:${SESSION_ID}`
    await db(env)
      .insert(schema.jobs)
      .values({
        id,
        kind: RESCHEDULE_JOB,
        payload: { sessionId: SESSION_ID },
        runAt: 0,
        state: 'claimed',
        claimedUntil: Math.floor(Date.now() / 1000) + 30,
        idempotencyKey: id
      })
    expect((await askAbout([later(2)])).status).toBe(409)
    expect(await db(env).select().from(schema.datePolls).all()).toEqual([])
  })

  it('is asked about the same days by the drain when the press died halfway', async () => {
    await putOnHold()
    await env.DB.prepare(
      `CREATE TRIGGER poll_dies BEFORE INSERT ON date_polls BEGIN SELECT RAISE(ABORT, 'gone'); END`
    ).run()
    try {
      expect((await askAbout([later(3)])).status).toBe(500)
    } finally {
      await env.DB.prepare('DROP TRIGGER poll_dies').run()
    }
    await db(env).update(schema.jobs).set({ claimedUntil: 1 })
    await drainJobs(env)
    const dates = await db(env).select().from(schema.pollDates).all()
    expect(dates.map(date => date.startsAt)).toEqual([later(3).startsAt])

    // The days were for that poll: the bot's own next one doesn't ask about them.
    const poll = await db(env).select().from(schema.datePolls).get()
    await api('POST', `/polls/${poll!.id}/settle`, await as('gm-1'), { dateId: null })
    await api('POST', `/sessions/${SESSION_ID}/gm-call`, await as('gm-1'), {
      choice: 'move',
      startsAt: STARTS_AT
    })
    await drainJobs(env)
    expect((await db(env).select().from(schema.pollDates).all()).length).toBeGreaterThan(2)
  })

  it('drops the days of a press cut off once nobody is out', async () => {
    await putOnHold()
    await env.DB.prepare(
      `CREATE TRIGGER poll_dies BEFORE INSERT ON date_polls BEGIN SELECT RAISE(ABORT, 'gone'); END`
    ).run()
    try {
      expect((await askAbout([later(3)])).status).toBe(500)
    } finally {
      await env.DB.prepare('DROP TRIGGER poll_dies').run()
    }
    const out = await db(env)
      .select({ userId: schema.attendance.userId })
      .from(schema.attendance)
      .where(eq(schema.attendance.intent, 'out'))
      .get()
    await env.SESSION_LOCK.get(env.SESSION_LOCK.idFromName(SESSION_ID)).setIntent({
      sessionId: SESSION_ID,
      actor: { person: out!.userId as never },
      intent: 'in'
    })
    const job = await db(env)
      .select({ state: schema.jobs.state })
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `${RESCHEDULE_JOB}:${SESSION_ID}`))
      .get()
    expect(job?.state).toBe('cancelled')
  })

  it('stays stopped, though the press that opened it was cut off', async () => {
    await putOnHold()
    await env.DB.prepare(
      `CREATE TRIGGER release_dies BEFORE UPDATE ON jobs WHEN OLD.state = 'claimed'
         AND NEW.state = 'pending' BEGIN SELECT RAISE(ABORT, 'gone'); END`
    ).run()
    try {
      expect((await askAbout([later(3)])).status).toBe(500)
    } finally {
      await env.DB.prepare('DROP TRIGGER release_dies').run()
    }
    const poll = await db(env).select().from(schema.datePolls).get()
    await api('POST', `/polls/${poll!.id}/settle`, await as('gm-1'), { dateId: null })
    await db(env).update(schema.jobs).set({ claimedUntil: 1 })
    await drainJobs(env)
    expect(await db(env).select().from(schema.datePolls).all()).toHaveLength(1)
  })

  it('is theirs to decide again once they stop that poll', async () => {
    await putOnHold()
    await askAbout([later(2)])
    const poll = await db(env).select().from(schema.datePolls).get()
    const stopped = await api('POST', `/polls/${poll!.id}/settle`, await as('gm-1'), {
      dateId: null
    })
    expect(await stopped.json()).toEqual({ outcome: 'kept' })
    expect(await kinds('gm-1')).toContain(`on-hold:${SESSION_ID}`)
  })

  it('asks nobody about a day gone by, or a session it is not theirs to move', async () => {
    await putOnHold()
    expect((await askAbout([later(-9000)])).status).toBe(400)
    expect((await askAbout([later(2)], 'p-2')).status).toBe(404)
    expect(await db(env).select().from(schema.datePolls).all()).toEqual([])
  })

  it('offers its GM the next few evenings, and nobody else', async () => {
    await putOnHold()
    const res = await api('GET', `/sessions/${SESSION_ID}/days`, await as('gm-1'))
    expect(res.status).toBe(200)
    const offer = (await res.json()) as { suggested: { startsAt: number }[]; minutes: number }
    expect(offer.suggested.length).toBeGreaterThan(0)
    expect(offer.suggested.map(day => day.startsAt)).not.toContain(STARTS_AT)
    expect(offer).toMatchObject({ minutes: expect.any(Number), busy: [] })
    const player = await api('GET', `/sessions/${SESSION_ID}/days`, await as('p-2'))
    expect(player.status).toBe(404)
  })

  it('refuses a player as if there were no such session, and a stale date as a conflict', async () => {
    await putOnHold()
    const player = await api('POST', `/sessions/${SESSION_ID}/gm-call`, await as('p-2'), {
      choice: 'cancel',
      startsAt: STARTS_AT
    })
    expect(player.status).toBe(404)
    const stale = await api('POST', `/sessions/${SESSION_ID}/gm-call`, await as('gm-1'), {
      choice: 'move',
      startsAt: STARTS_AT - 60
    })
    expect(stale.status).toBe(409)
  })

  it('refuses a write that did not come from Kith', async () => {
    await putOnHold()
    const res = await api(
      'POST',
      `/sessions/${SESSION_ID}/gm-call`,
      await as('gm-1'),
      { choice: 'cancel', startsAt: STARTS_AT },
      {
        origin: 'https://elsewhere.test'
      }
    )
    expect(res.status).toBe(403)
  })
})

describe('a recap that is due', () => {
  async function played() {
    await db(env)
      .update(schema.sessions)
      .set({ state: 'PLAYED', startsAt: NOW - 2 * 86_400, endsAt: NOW - 2 * 86_400 + 3 * 3600 })
      .where(eq(schema.sessions.id, SESSION_ID))
  }

  it('waits on the GM until it is written, then goes', async () => {
    await played()
    expect(await kinds('gm-1')).toEqual([`recap:${SESSION_ID}`])
    expect(await inbox('p-1')).toEqual([])
    const res = await api('POST', `/sessions/${SESSION_ID}/recap`, await as('gm-1'), {
      body: 'The mech fell over.'
    })
    expect(res.status).toBe(201)
    expect(await inbox('gm-1')).toEqual([])
  })

  it('is not asked of a player, whose own leaves the GM asked, and an empty one writes nothing', async () => {
    await played()
    expect(
      (await api('POST', `/sessions/${SESSION_ID}/recap`, await as('p-1'), { body: 'Mine.' }))
        .status
    ).toBe(201)
    expect(
      (await api('POST', `/sessions/${SESSION_ID}/recap`, await as('gm-1'), { body: '   ' })).status
    ).toBe(400)
  })

  it('is not asked for again once its GM says there won’t be one', async () => {
    await played()
    const none = async (who: string) =>
      (await api('PUT', `/sessions/${SESSION_ID}/no-recap`, await as(who), {})).status
    expect(await none('p-1')).toBe(404)
    await db(env).update(schema.sessions).set({ state: 'CONFIRMED' })
    expect(await none('gm-1')).toBe(404)
    await db(env).update(schema.sessions).set({ state: 'PLAYED' })
    expect(await kinds('gm-1')).toEqual([`recap:${SESSION_ID}`])
    expect(await none('gm-1')).toBe(200)
    expect(await none('gm-1')).toBe(200)
    expect(await inbox('gm-1')).toEqual([])
    const said = await db(env).select().from(schema.auditLog).all()
    expect(said.filter(row => row.action === 'session.no-recap')).toHaveLength(1)
  })

  it('can be put right by whoever wrote it, and by nobody else', async () => {
    await played()
    await api('POST', `/sessions/${SESSION_ID}/recap`, await as('gm-1'), { body: 'The mech fel.' })
    const plan = async () =>
      (await (await api('GET', `/sessions/${SESSION_ID}/plan`, await as('gm-1'))).json()) as {
        logs: { id: number; body: string; mine: boolean }[]
        can: { recap: boolean }
      }
    const [log] = (await plan()).logs
    expect(log).toMatchObject({ body: 'The mech fel.', mine: true })
    expect((await plan()).can.recap).toBe(true)
    const change = async (who: string, body: string) =>
      (await api('PUT', `/sessions/${SESSION_ID}/recap/${log!.id}`, await as(who), { body })).status
    expect(await change('p-1', 'Mine now.')).toBe(404)
    expect(await change('gm-1', '  ')).toBe(400)
    expect(await change('gm-1', 'The mech fell.')).toBe(200)
    // Not up in Discord yet, so sent again it is the same one.
    await api('POST', `/sessions/${SESSION_ID}/recap`, await as('gm-1'), { body: 'The mech fell.' })
    expect((await plan()).logs).toHaveLength(1)
    // Half of it is up in Discord, and the rest is still trying.
    const [job] = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `recap.post:${log!.id}`))
      .all()
    await db(env)
      .insert(schema.publications)
      .values({
        id: `discord:message:${SESSION_ID}:recap:${log!.id}:0`,
        surface: 'discord',
        kind: 'message',
        targetId: SESSION_ID
      })
    expect(await change('gm-1', 'It got up again.')).toBe(409)
    const sent = () =>
      db(env).update(schema.jobs).set({ state: 'done' }).where(eq(schema.jobs.id, job!.id))
    // Changed and changed back, Discord has these very words.
    await sent()
    expect(await change('gm-1', 'It got up again.')).toBe(200)
    expect(await change('gm-1', 'The mech fell.')).toBe(200)
    await api('POST', `/sessions/${SESSION_ID}/recap`, await as('gm-1'), { body: 'The mech fell.' })
    expect((await plan()).logs).toHaveLength(1)
    await sent()
    expect(await change('gm-1', 'It got up again.')).toBe(200)
    // Another GM of the same campaign didn't write it.
    await db(env).update(schema.campaignMembers).set({ role: 'gm' })
    expect(await change('p-2', 'Mine now.')).toBe(404)
    expect((await plan()).logs.map(row => row.body)).toEqual(['It got up again.'])
    // Sent as a new one so Discord has it too: a recap of its own.
    await api('POST', `/sessions/${SESSION_ID}/recap`, await as('gm-1'), {
      body: 'It got up again.'
    })
    expect((await plan()).logs).toHaveLength(2)
  })

  it('stops asking after a fortnight', async () => {
    await db(env)
      .update(schema.sessions)
      .set({ state: 'PLAYED', startsAt: NOW - 30 * 86_400, endsAt: NOW - 30 * 86_400 + 3600 })
      .where(eq(schema.sessions.id, SESSION_ID))
    expect(await inbox('gm-1')).toEqual([])
  })
})

describe('who came', () => {
  const came = async (who: string, userId: string, yes: boolean | null) =>
    (await api('POST', `/sessions/${SESSION_ID}/came`, await as(who), { userId, came: yes })).status

  it('is written down by whoever runs it, once it has been played', async () => {
    expect(await came('gm-1', 'p-1', true)).toBe(409)
    await db(env)
      .update(schema.sessions)
      .set({ state: 'PLAYED' })
      .where(eq(schema.sessions.id, SESSION_ID))
    expect(await came('p-1', 'p-1', true)).toBe(404)
    expect(await came('gm-1', 'stranger', true)).toBe(404)
    expect(await came('gm-1', 'p-1', false)).toBe(200)
    expect(await came('gm-1', 'p-1', true)).toBe(200)
    expect(await came('gm-1', 'p-2', false)).toBe(200)
    const rows = await db(env).select().from(schema.attendance).all()
    expect(rows.map(r => [r.userId, r.attended, r.attendedSource]).sort()).toEqual([
      ['p-1', 1, 'gm'],
      ['p-2', 0, 'gm']
    ])
    // Ticked by mistake, with nothing written before: nothing is again.
    expect(await came('gm-1', 'p-2', null)).toBe(200)
    const left = async () =>
      (await db(env).select().from(schema.attendance).all()).map(r => r.userId)
    expect(await left()).toEqual(['p-1'])
    // What they said beforehand stays.
    await db(env).update(schema.attendance).set({ intent: 'in' })
    expect(await came('gm-1', 'p-1', null)).toBe(200)
    const [p1] = await db(env).select().from(schema.attendance).all()
    expect(p1).toMatchObject({ intent: 'in', attended: null, attendedSource: null })
  })
})

describe('stop signs and suggestions', () => {
  beforeEach(async () => {
    await db(env)
      .insert(schema.stopSigns)
      .values({
        id: 'stop-1',
        gameKind: 'campaign',
        gameId: CAMPAIGN,
        userId: 'p-1',
        gmUserId: 'gm-1',
        createdAt: NOW - 3600
      })
    await db(env)
      .insert(schema.suggestions)
      .values({
        id: 'idea-1',
        gameKind: 'campaign',
        gameId: CAMPAIGN,
        authorUserId: null,
        body: 'More mechs.',
        createdAt: NOW - 86_400
      })
  })

  it('reach whoever runs the game, newest first, and never a player', async () => {
    const items = await inbox('gm-1')
    expect(items.map(i => i.id)).toEqual(['stop-sign:stop-1', 'suggestion:idea-1'])
    expect(items[0]).toMatchObject({ person: { name: expect.any(String) } })
    expect(items[1]).toMatchObject({ body: 'More mechs.', author: null, dayOnly: true })
    expect(await inbox('p-2')).toEqual([])
  })

  it("name who pressed the Stop Sign to the campaign's own GM alone", async () => {
    // The circle's GM sees the press without the name, GM at the table or not.
    await db(env)
      .update(schema.circles)
      .set({ ownerUserId: 'p-2' })
      .where(eq(schema.circles.id, FIRST_CIRCLE_ID))
    const [forOwner] = await inbox('p-2')
    expect(forOwner).toMatchObject({ id: 'stop-sign:stop-1', person: null })
    // So does its admin, where the game has no GM.
    await setSetting(env, SETTING_KEYS.adminUserId, 'admin', FIRST_CIRCLE_ID)
    await addPerson('admin', 'Rowan')
    await db(env).delete(schema.campaignMembers).where(eq(schema.campaignMembers.userId, 'gm-1'))
    expect((await inbox('admin'))[0]).toMatchObject({ id: 'stop-sign:stop-1', person: null })
    // And a player made GM since.
    await db(env)
      .update(schema.campaignMembers)
      .set({ role: 'gm' })
      .where(eq(schema.campaignMembers.userId, 'p-2'))
    expect((await inbox('p-2'))[0]).toMatchObject({ id: 'stop-sign:stop-1', person: null })
  })

  it("a suggestion leaves once it is read, and only its game's runner may mark it", async () => {
    expect((await api('PUT', '/suggestions/idea-1', await as('p-2'), { read: true })).status).toBe(
      404
    )
    const res = await api('PUT', '/suggestions/idea-1', await as('gm-1'), { read: true })
    expect(res.status).toBe(200)
    expect(await kinds('gm-1')).toEqual(['stop-sign:stop-1'])
  })

  it("reach the circle's admin only when the game has no GM, as the DM does", async () => {
    await setSetting(env, SETTING_KEYS.adminUserId, 'p-2', FIRST_CIRCLE_ID)
    expect(await inbox('p-2')).toEqual([])
    expect((await api('PUT', '/suggestions/idea-1', await as('p-2'), { read: true })).status).toBe(
      404
    )
    await db(env).delete(schema.campaignMembers).where(eq(schema.campaignMembers.userId, 'gm-1'))
    expect(await kinds('p-2')).toEqual(['stop-sign:stop-1', 'suggestion:idea-1'])
    expect((await api('PUT', '/suggestions/idea-1', await as('p-2'), { read: true })).status).toBe(
      200
    )
  })

  it("still reach the admin, and still answer, while Discord can't say who holds the role", async () => {
    globalThis.fetch = (async () => new Response('down', { status: 503 })) as typeof fetch
    await setSetting(env, SETTING_KEYS.adminUserId, 'p-2', FIRST_CIRCLE_ID)
    await db(env).delete(schema.campaignMembers).where(eq(schema.campaignMembers.userId, 'gm-1'))
    // The inbox answers for somebody it can't place, rather than failing.
    expect((await api('GET', '/me/inbox', await as('p-1'))).status).toBe(200)
    // The admin still hears about the GM-less game, and can mark it read.
    expect(await kinds('p-2')).toEqual(['stop-sign:stop-1', 'suggestion:idea-1'])
    expect((await api('PUT', '/suggestions/idea-1', await as('p-2'), { read: true })).status).toBe(
      200
    )
  })

  it("still answer while Discord can't be reached at all", async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('fetch failed')
    }) as typeof fetch
    await setSetting(env, SETTING_KEYS.adminUserId, 'p-2', FIRST_CIRCLE_ID)
    await db(env).delete(schema.campaignMembers).where(eq(schema.campaignMembers.userId, 'gm-1'))
    expect((await api('GET', '/me/inbox', await as('p-1'))).status).toBe(200)
    expect(await kinds('p-2')).toEqual(['stop-sign:stop-1', 'suggestion:idea-1'])
    expect((await api('PUT', '/suggestions/idea-1', await as('p-2'), { read: true })).status).toBe(
      200
    )
  })

  it('never shows somebody their own Stop Sign', async () => {
    await db(env)
      .update(schema.stopSigns)
      .set({ userId: 'gm-1' })
      .where(eq(schema.stopSigns.id, 'stop-1'))
    expect(await kinds('gm-1')).toEqual(['suggestion:idea-1'])
  })

  it('a Stop Sign leaves after a fortnight', async () => {
    await db(env)
      .update(schema.stopSigns)
      .set({ createdAt: NOW - 20 * 86_400 })
      .where(eq(schema.stopSigns.id, 'stop-1'))
    expect(await kinds('gm-1')).toEqual(['suggestion:idea-1'])
  })
})

describe('word that a session moved or is off', () => {
  const DAY = 86_400
  const move = (days: number) =>
    moveSession(bindings(), SESSION_ID, {
      startsAt: STARTS_AT + days * DAY,
      endsAt: STARTS_AT + days * DAY + 3 * 3600
    })
  type News = {
    kind: string
    what: string
    newsId: string
    from: number | null
    session: { startsAt: number }
  }
  const news = async (userId: string) =>
    (await inbox(userId)).filter(item => item.kind === 'news') as unknown as News[]
  const gotIt = async (userId: string, newsId: string) =>
    (await api('POST', `/sessions/${SESSION_ID}/news-read`, await as(userId), { newsId })).status

  it('waits on everybody at the campaign, with no email and no Discord, until they say Got it', async () => {
    expect(await news('p-1')).toEqual([])
    await move(1)
    for (const who of ['gm-1', 'p-1', 'p-2'])
      expect(await news(who)).toMatchObject([
        { what: 'moved', from: STARTS_AT, session: { startsAt: STARTS_AT + DAY } }
      ])
    expect(await news('stranger')).toEqual([])

    const { newsId } = (await news('p-1'))[0]!
    expect(await gotIt('stranger', newsId)).toBe(404)
    expect(await gotIt('p-1', newsId)).toBe(200)
    expect(await gotIt('p-1', newsId)).toBe(404)
    expect(await news('p-1')).toEqual([])
    expect(await news('p-2')).toHaveLength(1)
  })

  it('is one item for several moves, from the date they last knew, and says when it is back', async () => {
    await move(1)
    expect(await gotIt('p-1', (await news('p-1'))[0]!.newsId)).toBe(200)
    await move(2)
    expect(await news('p-1')).toMatchObject([{ from: STARTS_AT + DAY }])
    expect(await news('p-2')).toMatchObject([
      { from: STARTS_AT, session: { startsAt: STARTS_AT + 2 * DAY } }
    ])
    await move(0)
    expect(await news('p-2')).toMatchObject([
      { what: 'moved', from: null, session: { startsAt: STARTS_AT } }
    ])
    expect(await news('p-1')).toMatchObject([{ from: STARTS_AT + DAY }])
  })

  it('says a session is off to everybody but whoever called it off', async () => {
    await move(1)
    await cancelSession(bindings(), SESSION_ID, 'gm-1' as never)
    expect(await news('p-1')).toMatchObject([{ what: 'called-off', from: STARTS_AT }])
    expect(await news('gm-1')).toEqual([])
  })

  it('says it is back on to everybody who may have read that it was off', async () => {
    await cancelSession(bindings(), SESSION_ID, 'gm-1' as never)
    expect(await gotIt('p-1', (await news('p-1'))[0]!.newsId)).toBe(200)
    await restoreSession(bindings(), SESSION_ID, 'gm-1' as never)
    expect(await news('p-1')).toMatchObject([
      { what: 'back-on', from: null, session: { startsAt: STARTS_AT } }
    ])
    expect(await news('p-2')).toMatchObject([{ what: 'back-on' }])
    expect(await news('gm-1')).toEqual([])
    expect(await gotIt('p-1', (await news('p-1'))[0]!.newsId)).toBe(200)
    expect(await news('p-1')).toEqual([])
    // Off once more is news again.
    await cancelSession(bindings(), SESSION_ID, 'gm-1' as never)
    expect(await news('p-1')).toMatchObject([{ what: 'called-off' }])
  })

  it('is not for a ghost, somebody taken off, or somebody who joined since', async () => {
    await move(1)
    await env.DB.prepare("UPDATE campaign_members SET ghost = 1 WHERE user_id = 'p-1'").run()
    await env.DB.prepare("DELETE FROM campaign_members WHERE user_id = 'p-2'").run()
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: CAMPAIGN, userId: 'stranger' as never })
    for (const who of ['p-1', 'p-2', 'stranger']) expect(await news(who)).toEqual([])
  })

  it('is written once, however often the same move is tried', async () => {
    await move(1)
    expect(await gotIt('p-1', (await news('p-1'))[0]!.newsId)).toBe(200)
    await moveSession(
      bindings(),
      SESSION_ID,
      { startsAt: STARTS_AT + DAY, endsAt: STARTS_AT + DAY + 3 * 3600 },
      STARTS_AT,
      STARTS_AT + 3 * 3600
    )
    expect(await news('p-1')).toEqual([])
  })

  it('is for whoever has a place at one still forming, and not while a campaign rests', async () => {
    await env.DB.prepare("UPDATE campaigns SET state = 'FORMING'").run()
    await db(env)
      .insert(schema.signups)
      .values({
        targetType: 'campaign_forming',
        targetId: CAMPAIGN,
        userId: 'stranger' as never,
        createdAt: 1
      })
    await move(1)
    expect(await news('stranger')).toHaveLength(1)
    // Leaving forgets it.
    await leaveForming(bindings(), CAMPAIGN, 'stranger' as never)
    await env.DB.prepare("UPDATE signups SET state = 'in' WHERE user_id = 'stranger'").run()
    expect(await news('stranger')).toEqual([])
    await move(2)
    expect(await news('stranger')).toHaveLength(1)
    // Seated as it starts, they still haven't heard.
    await db(env)
      .insert(schema.campaignMembers)
      .values({
        campaignId: CAMPAIGN,
        userId: 'stranger' as never,
        joinedAt: Math.floor(Date.now() / 1000) + 60
      })
    expect(await news('stranger')).toHaveLength(1)
    await env.DB.prepare("UPDATE campaigns SET state = 'CONCLUDED'").run()
    expect(await news('p-1')).toEqual([])
  })

  it('goes once they answer about the new date, and says so if it goes back', async () => {
    await move(1)
    const said = await api('PUT', `/sessions/${SESSION_ID}/rsvp`, await as('p-1'), {
      intent: 'in',
      startsAt: STARTS_AT + DAY
    })
    expect(said.status).toBe(200)
    expect(await news('p-1')).toEqual([])
    expect(await news('p-2')).toHaveLength(1)
    // Answered on a page that still showed the old date, they haven't seen it.
    await api('PUT', `/sessions/${SESSION_ID}/rsvp`, await as('p-2'), {
      intent: 'in',
      startsAt: STARTS_AT
    })
    expect(await news('p-2')).toHaveLength(1)
    // Nor has somebody whose answer names no date, as from Discord.
    await api('PUT', `/sessions/${SESSION_ID}/rsvp`, await as('gm-1'), { intent: 'in' })
    expect(await news('gm-1')).toHaveLength(1)
    await move(0)
    expect(await news('p-1')).toMatchObject([{ what: 'moved', from: STARTS_AT + DAY }])
    for (const who of ['p-2', 'gm-1'])
      expect(await news(who)).toMatchObject([{ what: 'moved', from: null }])
  })

  it('is forgotten when they leave, and quiet to a guest who is out when it is called off', async () => {
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: SESSION_ID, userId: 'stranger' as never, intent: 'in' })
    await move(1)
    await env.DB.prepare("UPDATE attendance SET intent = 'out' WHERE user_id = 'stranger'").run()
    await cancelSession(bindings(), SESSION_ID)
    expect(await news('stranger')).toEqual([])
    await env.DB.prepare("DELETE FROM campaign_members WHERE user_id = 'p-1'").run()
    await db(env).batch(dropLostAnswers(bindings(), CAMPAIGN, 'p-1' as never))
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: CAMPAIGN, userId: 'p-1' as never })
    expect(await news('p-1')).toEqual([])
    expect(await news('p-2')).toHaveLength(1)
  })

  it('says off and back on to a guest whose answer a poll cleared', async () => {
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: SESSION_ID, userId: 'stranger' as never, intent: 'in' })
    await move(1)
    await carryOver(bindings(), SESSION_ID, 'no-date')
    await cancelSession(bindings(), SESSION_ID)
    expect(await gotIt('stranger', (await news('stranger'))[0]!.newsId)).toBe(200)
    await restoreSession(bindings(), SESSION_ID, 'gm-1' as never)
    expect(await news('stranger')).toMatchObject([{ what: 'back-on' }])
  })

  it('stays back on through a move, and says so when it is off again', async () => {
    await cancelSession(bindings(), SESSION_ID)
    await restoreSession(bindings(), SESSION_ID, 'gm-1' as never)
    await move(1)
    expect(await news('p-1')).toMatchObject([{ what: 'back-on', from: STARTS_AT }])
    await cancelSession(bindings(), SESSION_ID)
    expect(await news('p-1')).toMatchObject([{ what: 'called-off', from: STARTS_AT }])
  })

  it('is quiet about the same place typed again, and offers no answer to who can’t give one', async () => {
    await env.DB.prepare("UPDATE sessions SET location = 'Ada''s place', ends_at = ?")
      .bind(STARTS_AT + 3 * 3600)
      .run()
    const seen = { startsAt: STARTS_AT, endsAt: STARTS_AT + 3 * 3600 }
    const place = { location: "Ada's place" } as never
    expect(
      await changeSession(bindings(), SESSION_ID, { seen, ...seen, place }, 'gm-1' as never)
    ).toBe('changed')
    expect(await news('p-1')).toEqual([])
    await env.DB.prepare('UPDATE sessions SET location_type = NULL').run()
    await changeSession(
      bindings(),
      SESSION_ID,
      { seen, ...seen, endsAt: STARTS_AT + 4 * 3600, place: { location: "Ada's place" } as never },
      'gm-1' as never
    )
    expect(await news('p-1')).toMatchObject([{ what: 'changed', place: null, canAnswer: true }])
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: SESSION_ID, userId: 'stranger' as never, intent: 'in' })
    await move(1)
    expect(await news('stranger')).toMatchObject([{ what: 'moved', canAnswer: false }])
    await env.DB.prepare("UPDATE sessions SET state = 'LOCKED'").run()
    expect(await news('p-1')).toMatchObject([{ what: 'moved', canAnswer: false }])
  })

  it('keeps where it meets from somebody who isn’t at the campaign', async () => {
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: SESSION_ID, userId: 'stranger' as never, intent: 'in' })
    const place = (days: number) =>
      moveSession(bindings(), SESSION_ID, {
        startsAt: STARTS_AT + days * DAY,
        endsAt: STARTS_AT + days * DAY + 3 * 3600,
        location: `Home ${days}`
      })
    await env.DB.prepare('UPDATE sessions SET ends_at = ?')
      .bind(STARTS_AT + 3 * 3600)
      .run()
    await place(0)
    expect(await news('stranger')).toEqual([])
    expect(await news('p-1')).toMatchObject([{ what: 'changed', place: 'Home 0' }])
    await place(1)
    expect(await news('stranger')).toMatchObject([{ what: 'moved', place: null }])
  })

  it('knows a place to be confirmed, and a voice channel it still meets in', async () => {
    const at = { startsAt: STARTS_AT, endsAt: STARTS_AT + 3 * 3600 }
    await env.DB.prepare(
      "UPDATE sessions SET ends_at = ?, location = 'Table 2', location_type = 'voice', discord_voice_channel_id = '55'"
    )
      .bind(at.endsAt)
      .run()
    await moveSession(bindings(), SESSION_ID, { ...at, location: null })
    expect(await news('p-1')).toEqual([])
    await moveSession(bindings(), SESSION_ID, { ...at, location: 'The back room' })
    expect(await news('p-1')).toMatchObject([{ what: 'changed', place: 'The back room' }])
    await moveSession(bindings(), SESSION_ID, { ...at, location: null })
    expect(await news('p-1')).toMatchObject([{ place: 'a place to be confirmed' }])
  })

  it('says it moved to somebody who was a ghost as it did', async () => {
    await cancelSession(bindings(), SESSION_ID)
    await env.DB.prepare("UPDATE campaign_members SET ghost = 1 WHERE user_id = 'p-1'").run()
    await restoreSession(bindings(), SESSION_ID, 'gm-1' as never)
    await move(1)
    await env.DB.prepare("UPDATE campaign_members SET ghost = 0 WHERE user_id = 'p-1'").run()
    expect(await news('p-1')).toMatchObject([{ what: 'moved', from: STARTS_AT }])
  })

  it('waits while it is on hold, but for a day they would turn up on wrongly', async () => {
    const hold = (state: string) =>
      env.DB.prepare('UPDATE sessions SET state = ?').bind(state).run()
    await cancelSession(bindings(), SESSION_ID)
    await restoreSession(bindings(), SESSION_ID, 'gm-1' as never)
    await hold('JEOPARDY')
    expect(await news('p-1')).toEqual([])
    await hold('SCHEDULED')
    await move(1)
    await hold('JEOPARDY')
    expect(await news('p-1')).toMatchObject([{ what: 'moved', from: STARTS_AT }])
    // They may have read the day it was on in between.
    await move(0)
    await hold('JEOPARDY')
    expect(await news('p-1')).toMatchObject([{ what: 'moved', from: null }])
  })

  it('says back on to somebody who was a ghost as it was put back', async () => {
    await cancelSession(bindings(), SESSION_ID)
    await env.DB.prepare("UPDATE campaign_members SET ghost = 1 WHERE user_id = 'p-1'").run()
    await restoreSession(bindings(), SESSION_ID, 'gm-1' as never)
    await env.DB.prepare("UPDATE campaign_members SET ghost = 0 WHERE user_id = 'p-1'").run()
    expect(await news('p-1')).toMatchObject([{ what: 'back-on' }])
  })

  it('says a new closing time or place, which an answer does not read', async () => {
    const seen = { startsAt: STARTS_AT, endsAt: STARTS_AT + 3 * 3600 }
    await env.DB.prepare('UPDATE sessions SET ends_at = ?').bind(seen.endsAt).run()
    const change = { seen, startsAt: STARTS_AT, endsAt: STARTS_AT + 4 * 3600 }
    expect(await changeSession(bindings(), SESSION_ID, change, 'gm-1' as never)).toBe('changed')
    expect(await news('gm-1')).toEqual([])
    const [longer] = await news('p-1')
    expect(longer).toMatchObject({
      what: 'changed',
      from: null,
      endsAt: STARTS_AT + 4 * 3600,
      place: null
    })
    await moveSession(bindings(), SESSION_ID, {
      startsAt: STARTS_AT,
      endsAt: STARTS_AT + 4 * 3600,
      location: 'The back room'
    })
    expect(await gotIt('p-1', longer!.newsId)).toBe(404)
    await api('PUT', `/sessions/${SESSION_ID}/rsvp`, await as('p-1'), {
      intent: 'in',
      startsAt: STARTS_AT
    })
    expect(await news('p-1')).toMatchObject([
      { what: 'changed', endsAt: STARTS_AT + 4 * 3600, place: 'The back room' }
    ])
    // The same evening somewhere else on another day is a move.
    await move(1)
    expect(await news('p-1')).toMatchObject([
      { what: 'moved', from: STARTS_AT, place: 'The back room' }
    ])
  })

  it('refuses a Got it for what it said before it changed again', async () => {
    await move(1)
    const { newsId } = (await news('p-1'))[0]!
    await move(2)
    expect(await gotIt('p-1', newsId)).toBe(404)
    expect(await news('p-1')).toMatchObject([{ from: STARTS_AT }])
  })

  it('says it is back on to a GM who called it off, when another put it back', async () => {
    await cancelSession(bindings(), SESSION_ID, 'gm-1' as never)
    await restoreSession(bindings(), SESSION_ID, 'p-2' as never)
    expect(await news('gm-1')).toMatchObject([{ what: 'back-on' }])
    expect(await news('p-2')).toEqual([])
  })

  it('is not for somebody taken off, though they had answered and a poll moved it', async () => {
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: SESSION_ID, userId: 'p-1' as never, intent: 'in', updatedAt: 1 })
    await env.DB.prepare("DELETE FROM campaign_members WHERE user_id = 'p-1'").run()
    await db(env)
      .insert(schema.auditLog)
      .values({
        id: 'gone',
        action: 'member.remove',
        targetType: 'campaign',
        targetId: CAMPAIGN,
        detail: { userId: 'p-1' },
        createdAt: 2
      })
    await carryOver(bindings(), SESSION_ID, 'no-date')
    await move(1)
    expect(await news('p-1')).toEqual([])
    expect(await news('p-2')).toHaveLength(1)
  })

  it('goes once the evening has passed', async () => {
    await move(1)
    await env.DB.prepare('UPDATE sessions SET starts_at = unixepoch() - 60').run()
    expect(await news('p-1')).toEqual([])
  })
})

describe('the agenda', () => {
  it("names each row's circle and your seat at it", async () => {
    const res = await api('GET', '/me/agenda', await as('gm-1'))
    const { rows } = (await res.json()) as {
      rows: { sessionId: string; circleId: string; role: string | null }[]
    }
    expect(rows).toEqual([
      expect.objectContaining({ sessionId: SESSION_ID, circleId: FIRST_CIRCLE_ID, role: 'gm' })
    ])
    const player = (await (await api('GET', '/me/agenda', await as('p-1'))).json()) as {
      rows: { role: string }[]
    }
    expect(player.rows[0]?.role).toBe('player')
  })
})

describe('a player whose account was deleted', () => {
  const off = (userId: string, at: number | null) =>
    env.DB.prepare('UPDATE users SET off_at = ? WHERE person_id = ?').bind(at, userId).run()

  it('is said to the GM while they still have their seat, and to nobody else', async () => {
    const gm = await db(env)
      .select()
      .from(schema.campaignMembers)
      .where(eq(schema.campaignMembers.campaignId, CAMPAIGN))
      .all()
    const runs = gm.find(row => row.role === 'gm')!.userId
    const [gone, other] = gm.filter(row => row.role === 'player').map(row => row.userId)
    const id = `account-off:${CAMPAIGN}:${gone}`

    await off(gone!, NOW - 60)
    expect(await kinds(runs)).toContain(id)
    expect(await kinds(other!)).not.toContain(id)

    await off(gone!, NOW - 15 * 86_400)
    expect(await kinds(runs)).not.toContain(id)

    await off(gone!, null)
    expect(await kinds(runs)).not.toContain(id)
  })
  it('is said for somebody signed up to one still forming', async () => {
    await db(env).update(schema.campaigns).set({ state: 'FORMING' })
    await env.DB.prepare("DELETE FROM campaign_members WHERE role = 'player'").run()
    await db(env)
      .insert(schema.signups)
      .values({ targetType: 'campaign_forming', targetId: CAMPAIGN, userId: 'p-1', state: 'in' })
    await off('p-1', NOW - 60)
    expect(await inbox('gm-1')).toContainEqual(
      expect.objectContaining({ id: `account-off:${CAMPAIGN}:p-1`, signedUp: true })
    )
  })
})
