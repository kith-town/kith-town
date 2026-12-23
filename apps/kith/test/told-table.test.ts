import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REST_NOTICE_JOB } from '../src/campaigns/rest-notice.ts'
import { transition } from '../src/campaigns/lifecycle.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, clearSetting, setSetting } from '../src/db/settings.ts'
import { DiscordError } from '../src/discord/rest.ts'
import { jobFailed } from '../src/obs/job-alert.ts'
import type { OutboxMessage } from '../src/env.ts'
import { dayOfLabel } from '../src/attendance/day-of-post.ts'
import { claim, record } from '../src/projection/publications.ts'
import { rearm } from '../src/jobs/arm.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { APPLY_JOB } from '../src/polls/apply-job.ts'
import { applyOutcomes } from '../src/polls/canonise.ts'
import { moveSession } from '../src/polls/move.ts'
import { project } from '../src/queue/consumer.ts'
import { cancelSession } from '../src/sessions/lifecycle.ts'
import { googleEnv, testKeyPem } from './google.ts'
import { api, as, testEnv } from './helpers.ts'
import { outboxInto } from './outbox.ts'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addPerson } from './rows.ts'

/**
 * What the table is owed (the day-of reminder, "It's off", "Moved") reaches it
 * through a Discord that stumbles, somebody hears when it can't, and it is
 * never told something untrue.
 */
const HOUR = 3600
const pem = await testKeyPem()
const SESSION = 'umbra-s1'
const DAY_OF = `session.day-of:${SESSION}`
const PROJECT = `session.project:${SESSION}`
const now = () => Math.floor(Date.now() / 1000)
const realFetch = globalThis.fetch

let posts: { path: string; content: string; nonce: unknown }[] = []
let outbox: OutboxMessage[] = []
let logged: unknown[][] = []
/** How Discord answers a post in the table's channel; it takes it without. */
let refuse: (() => Response | undefined) | undefined

const bindings = () => testEnv({ OUTBOX: outboxInto(() => outbox) })
const drain = () => drainJobs(bindings())
const inChannel = () => posts.filter(p => p.path === '/channels/chan-1/messages')
/** What was said in Kith's alerts channel, #alerts in its server. */
const ALERTS = `/channels/${env.ALERTS_CHANNEL_ID}/messages`
const alerted = () => posts.filter(p => p.path === ALERTS)
const dmed = () => posts.filter(p => p.path.startsWith('/channels/dm-'))
const gone = () => Response.json({ code: 10003, message: 'Unknown Channel' }, { status: 404 })
const down = () => new Response('unavailable', { status: 503 })

const job = (id: string) => db(env).select().from(schema.jobs).where(eq(schema.jobs.id, id)).get()
const session = () =>
  db(env).select().from(schema.sessions).where(eq(schema.sessions.id, SESSION)).get()

const armDayOf = () =>
  rearm(db(env), [
    { id: DAY_OF, kind: 'session.day-of', payload: { sessionId: SESSION }, runAt: now() - 1 }
  ])

/** What went wrong here: the queue may still be failing at an earlier test's calendar. */
const wrong = () => logged.filter(([what]) => what !== 'projection failed')

/** Run a job again, as the clock would once its wait is over. */
async function again(id: string) {
  await db(env).update(schema.jobs).set({ runAt: 0 }).where(eq(schema.jobs.id, id))
  await drain()
}

beforeEach(async () => {
  posts = []
  outbox = []
  refuse = undefined
  logged = vi.spyOn(console, 'error').mockImplementation(() => {}).mock.calls
  let made = 0
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input))
    const path = pathname.replace('/api/v10', '')
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, string>
    // The queue may still be taking an earlier test's event down.
    if (path.endsWith('/scheduled-events') && (init?.method ?? 'GET') === 'GET')
      return Response.json([])
    if (path === '/users/@me/channels') return Response.json({ id: `dm-${body.recipient_id}` })
    const refused = path === '/channels/chan-1/messages' ? refuse?.() : undefined
    if (refused) return refused
    posts.push({ path, content: body.content ?? '', nonce: body.nonce })
    return Response.json({ id: `m${++made}` })
  }) as typeof fetch

  for (const table of [
    'poll_dates',
    'date_polls',
    'publications',
    'attendance',
    'jobs',
    'sessions',
    'campaign_members',
    'campaigns',
    'audit_log',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.adminUserId, 'admin', FIRST_CIRCLE_ID)
  await addCampaign('umbra', { discordChannelId: 'chan-1', circleId: FIRST_CIRCLE_ID })
  await addPerson('admin')
  await addPerson('gm')
  await addPerson('ada')
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'umbra', userId: 'gm', role: 'gm' },
      { campaignId: 'umbra', userId: 'ada', role: 'player' }
    ])
  const startsAt = now() + 6 * HOUR
  await db(env)
    .insert(schema.sessions)
    .values({
      id: SESSION,
      kind: 'campaign_session',
      campaignId: 'umbra',
      number: 1,
      startsAt,
      endsAt: startsAt + 4 * HOUR
    })
})

afterEach(() => {
  globalThis.fetch = realFetch
  vi.restoreAllMocks()
})

describe('when Discord stumbles', () => {
  const callOff = async () => {
    const res = await api('POST', `/sessions/${SESSION}/cancel`, await as('gm'), {})
    expect(res.status).toBe(200)
  }

  it.each([
    ['refuses', () => Response.json({ code: 0, message: 'no' }, { status: 403 })],
    ['has an error of its own', down]
  ])(
    'still tells the table its evening is off, when it %s the first time',
    async (_how, answer) => {
      refuse = answer
      await callOff()
      await drain()
      expect(inChannel()).toEqual([])

      refuse = undefined
      await again(`session.cancelled-notice:${SESSION}`)
      expect(inChannel().map(p => p.content)).toEqual([expect.stringContaining('It’s off.')])
    }
  )

  it('gives up on "It\'s off" once the evening is over', async () => {
    refuse = down
    await callOff()
    await drain()
    refuse = undefined
    await db(env).update(schema.sessions).set({ startsAt: 1, endsAt: 2 })
    await again(`session.cancelled-notice:${SESSION}`)
    expect(inChannel()).toEqual([])
  })

  it('still reminds the table, and opens its thread, after one server error', async () => {
    const nonces: unknown[] = []
    const inner = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/channels/chan-1/messages'))
        nonces.push((JSON.parse(String(init?.body)) as { nonce: unknown }).nonce)
      return inner(input, init)
    }) as typeof fetch
    refuse = down
    await armDayOf()
    await drain()
    expect(await job(DAY_OF)).toMatchObject({ state: 'pending' })

    refuse = undefined
    await again(DAY_OF)
    expect(inChannel()).toHaveLength(1)
    expect(posts.some(p => p.path.endsWith('/threads'))).toBe(true)
    // The same name both times, so Discord makes one message of a pair that both landed.
    expect(nonces).toEqual([expect.stringMatching(/^\w{25}$/), nonces[0]])
    // And what went wrong is not left on a job that went right.
    expect(await job(DAY_OF)).toMatchObject({ state: 'done', lastError: null })
  })
})

describe('when it keeps failing', () => {
  const fail = async (times: number) => {
    for (let i = 0; i < times; i++) await again(DAY_OF)
  }

  it('logs each try, and DMs the GM after a few, once a day, with where to fix it', async () => {
    refuse = gone
    await armDayOf()
    await fail(3)
    expect(logged.filter(([what]) => what === 'job failed')).toHaveLength(3)
    expect(dmed()).toEqual([])

    await fail(3)
    expect(dmed()).toHaveLength(1)
    expect(dmed()[0]).toMatchObject({
      path: '/channels/dm-gm/messages',
      content: expect.stringContaining('https://kith.town/tables/umbra/campaign')
    })
  })

  it("DMs the circle's admin when the campaign has no GM", async () => {
    await db(env).delete(schema.campaignMembers).where(eq(schema.campaignMembers.userId, 'gm'))
    refuse = gone
    await armDayOf()
    await fail(5)
    expect(dmed().map(p => p.path)).toEqual(['/channels/dm-admin/messages'])
  })

  it("leaves the GM out of what isn't theirs to fix", async () => {
    refuse = down
    await armDayOf()
    await fail(5)
    expect(dmed()).toEqual([])
    expect(alerted()).toHaveLength(1)
    // Whose game it was stays out of the alerts channel.
    expect(alerted()[0]!.content).not.toContain('Umbra')
  })

  it.each([
    ['without an alerts channel', { ALERTS_CHANNEL_ID: undefined }],
    ['anywhere but production', { ENVIRONMENT: 'development' }]
  ])("DMs the admin of Kith's own trouble %s", async (_what, vars) => {
    refuse = down
    await armDayOf()
    const error = new DiscordError(500, undefined, 'POST /channels/chan-1/messages -> 500')
    await jobFailed(
      { ...env, ...vars } as typeof env,
      { ...(await job(DAY_OF))!, attempts: 5 },
      error
    )
    expect(alerted()).toEqual([])
    expect(dmed().map(p => p.path)).toEqual(['/channels/dm-admin/messages'])
  })

  it('DMs the admin once when Discord refuses the alerts channel', async () => {
    refuse = down
    const inner = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith(ALERTS) ? gone() : inner(input, init)) as typeof fetch
    await armDayOf()
    await fail(6)
    expect(dmed().map(p => p.path)).toEqual(['/channels/dm-admin/messages'])
  })

  it.each([
    ['channel', () => db(env).update(schema.campaigns).set({ discordChannelId: null })],
    ['server', () => clearSetting(env, SETTING_KEYS.guildId, FIRST_CIRCLE_ID)]
  ])(
    'waits quietly for a campaign with no %s, and reminds it once it has one',
    async (_what, take) => {
      await take()
      await armDayOf()
      for (let i = 0; i < 6; i++) await again(DAY_OF)
      expect(await job(DAY_OF)).toMatchObject({ state: 'pending', attempts: 0, lastError: null })
      expect((await job(DAY_OF))!.runAt).toBeGreaterThan(now())
      expect(wrong()).toEqual([])
      expect(posts).toEqual([])

      await db(env).update(schema.campaigns).set({ discordChannelId: 'chan-1' })
      await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
      await again(DAY_OF)
      expect(inChannel()).toHaveLength(1)
      expect(await job(DAY_OF)).toMatchObject({ state: 'done' })
    }
  )

  it('never fails a job for a circle with no server: the register, or a date poll', async () => {
    await clearSetting(env, SETTING_KEYS.guildId, FIRST_CIRCLE_ID)
    await db(env).insert(schema.datePolls).values({
      id: 'poll',
      campaignId: 'umbra',
      discordChannelId: 'chan-1',
      circleId: FIRST_CIRCLE_ID
    })
    await db(env)
      .insert(schema.pollDates)
      .values({ id: 'date', pollId: 'poll', startsAt: 1, endsAt: 2 })
    const jobs = [
      { id: 'assume', kind: 'attendance.assume', payload: { sessionId: SESSION }, runAt: 0 },
      { id: 'post', kind: 'poll.post', payload: { pollId: 'poll' }, runAt: 0 },
      { id: 'close', kind: 'poll.close', payload: { pollId: 'poll' }, runAt: 0 }
    ]
    await rearm(db(env), jobs)
    await drain()
    for (const { id } of jobs) expect(await job(id)).toMatchObject({ state: 'done' })
    expect((await session())?.state).toBe('PLAYED')
    expect(wrong()).toEqual([])
    expect(posts).toEqual([])
  })

  it('posts the reminder, and alerts nobody, when only its thread is refused', async () => {
    const inner = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('/threads')
        ? Response.json({ code: 50013, message: 'Missing Permissions' }, { status: 403 })
        : inner(input, init)) as typeof fetch
    await armDayOf()
    await drain()
    expect(inChannel()).toHaveLength(1)
    expect(await job(DAY_OF)).toMatchObject({ state: 'done' })
    expect(wrong()).toEqual([])
  })

  it('stops waiting for a channel once the session starts', async () => {
    await db(env).update(schema.campaigns).set({ discordChannelId: null })
    await armDayOf()
    await drain()
    await db(env)
      .update(schema.sessions)
      .set({ startsAt: now() - 1 })
    await again(DAY_OF)
    expect(await job(DAY_OF)).toMatchObject({ state: 'done' })
  })

  it("says so of Kith's own faults for a circle with no server too", async () => {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO circles (id, name, slug, owner_user_id) VALUES ('other', 'Other', 'other', 'gm')"
    ).run()
    await db(env).update(schema.campaigns).set({ circleId: 'other' })
    await rearm(db(env), [
      { id: 'broken', kind: 'reminder.step', payload: { sessionId: SESSION }, runAt: 0 }
    ])
    for (let i = 0; i < 5; i++) await again('broken')
    expect(alerted()).toMatchObject([{ content: expect.stringContaining('reminder.step') }])
  })

  it.each([
    ['another one', '/channels/approvals/messages'],
    ['a thread', '/channels/chan-1/messages/m1/threads']
  ])("never blames the campaign's channel for %s", async (_what, path) => {
    const error = new DiscordError(403, 50013, `POST ${path} -> 403`)
    await armDayOf()
    await jobFailed(env, { ...(await job(DAY_OF))!, attempts: 5 }, error)
    expect(dmed()).toEqual([])
    expect(alerted()).toHaveLength(1)
  })

  it('keeps a job re-armed while it ran', async () => {
    const later = now() + 5 * HOUR
    const id = `session.confirmed-notice:${SESSION}`
    const notice = (runAt: number) => ({
      id,
      kind: 'session.confirmed-notice',
      payload: { sessionId: SESSION },
      runAt
    })
    await db(env).update(schema.sessions).set({ state: 'CONFIRMED' })
    await rearm(db(env), [notice(now() - 1)])
    const inner = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      await rearm(db(env), [notice(later)])
      return inner(input, init)
    }) as typeof fetch
    await drain()
    expect(await job(id)).toMatchObject({ state: 'pending', runAt: later })
  })
})

describe('when another run is posting it', () => {
  const NOTICE = `session.confirmed-notice:${SESSION}`
  const held = async (id: string) => {
    const startsAt = (await session())!.startsAt
    const label = id === DAY_OF ? dayOfLabel(startsAt) : 'confirmed'
    return { surface: 'discord', kind: 'message', targetId: SESSION, label } as const
  }

  beforeEach(async () => {
    await db(env).update(schema.sessions).set({ state: 'CONFIRMED' })
    await rearm(db(env), [
      {
        id: NOTICE,
        kind: 'session.confirmed-notice',
        payload: { sessionId: SESSION },
        runAt: now() + HOUR
      }
    ])
    await armDayOf()
    await db(env)
      .update(schema.jobs)
      .set({ runAt: now() + HOUR })
  })

  it.each([DAY_OF, NOTICE])('keeps %s until that run has posted', async id => {
    const ref = await held(id)
    await claim(env, ref)
    await again(id)
    expect(await job(id)).toMatchObject({ state: 'pending', attempts: 0, lastError: null })
    expect(inChannel()).toEqual([])
    expect(wrong()).toEqual([])

    await record(env, ref, 'theirs')
    await again(id)
    expect(await job(id)).toMatchObject({ state: 'done' })
    expect(inChannel()).toEqual([])
  })

  it.each([DAY_OF, NOTICE])('posts %s itself when that run never did', async id => {
    await claim(env, await held(id))
    await again(id)
    await db(env)
      .update(schema.publications)
      .set({ claimedAt: now() - 60 })
    await again(id)
    expect(inChannel()).toHaveLength(1)
    expect(await job(id)).toMatchObject({ state: 'done' })
  })
})

describe.each([
  ['gone', 10003, 404],
  ['locked', 160005, 400],
  ['archived for good', 50083, 400]
])("when a session's thread is %s", (_how, code, status) => {
  const id = `session.confirmed-notice:${SESSION}`

  beforeEach(async () => {
    await db(env).update(schema.sessions).set({ state: 'CONFIRMED', threadId: 'thread-1' })
    await rearm(db(env), [
      { id, kind: 'session.confirmed-notice', payload: { sessionId: SESSION }, runAt: 0 }
    ])
    const inner = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('/channels/thread-1/messages')
        ? Response.json({ code, message: 'no' }, { status })
        : inner(input, init)) as typeof fetch
  })

  it("posts in the campaign's channel, and alerts nobody", async () => {
    await drain()
    expect(inChannel()).toHaveLength(1)
    expect(await job(id)).toMatchObject({ state: 'done' })
    expect(wrong()).toEqual([])
  })

  it('lets it go, alerting nobody, when the campaign has no channel of its own', async () => {
    await db(env).update(schema.campaigns).set({ discordChannelId: null })
    await again(id)
    expect(inChannel()).toEqual([])
    expect(await job(id)).toMatchObject({ state: 'done' })
    expect(wrong()).toEqual([])
  })

  it('tells the GM only when the channel is refused as well', async () => {
    refuse = gone
    for (let i = 0; i < 5; i++) await again(id)
    expect(dmed().map(p => p.path)).toEqual(['/channels/dm-gm/messages'])
  })
})

describe('a campaign that stops', () => {
  it.each(['HIATUS', 'CONCLUDED'] as const)(
    'reminds nobody and comes off the calendars when it goes to %s',
    async to => {
      await armDayOf()
      await transition(env, 'umbra', to)
      await drain()
      expect(inChannel()).toEqual([])
      expect(outbox).toEqual([
        { kind: 'discord.event.delete', sessionId: SESSION },
        { kind: 'gcal.delete', sessionId: SESSION }
      ])
    }
  )

  it('is published and reminded again when it comes back', async () => {
    await armDayOf()
    await transition(env, 'umbra', 'HIATUS')
    await drain()
    outbox = []

    await transition(env, 'umbra', 'RUNNING')
    expect(await job(DAY_OF)).toMatchObject({ state: 'pending' })
    await again(PROJECT)
    expect(outbox).toEqual([
      { kind: 'discord.event.upsert', sessionId: SESSION },
      { kind: 'gcal.upsert', sessionId: SESSION }
    ])
    await again(DAY_OF)
    expect(inChannel()).toHaveLength(1)
  })

  const waiting = () =>
    db(env).select().from(schema.jobs).where(eq(schema.jobs.kind, REST_NOTICE_JOB)).all()

  // Its evening's own reminder may go up too, as the hour has it.
  const told = () =>
    inChannel()
      .map(p => p.content)
      .filter(said => / is (on a break|back on)\./.test(said))

  it('says it is on a break, and back on, once a couple of minutes have passed', async () => {
    await transition(env, 'umbra', 'HIATUS')
    await drain()
    expect(told()).toEqual([])
    await again((await waiting())[0]!.id)
    expect(told()).toEqual([expect.stringContaining('is on a break.')])

    await transition(env, 'umbra', 'RUNNING')
    const back = (await waiting()).find(row => row.state === 'pending')
    await again(back!.id)
    expect(told()).toHaveLength(2)
    expect(told()[1]).toContain('is back on.')
  })

  it('says nothing of a break taken back at once', async () => {
    await transition(env, 'umbra', 'HIATUS')
    await transition(env, 'umbra', 'RUNNING')
    expect(await waiting()).toEqual([])
  })

  it('says it is back on when word of the break may have gone up', async () => {
    refuse = down
    await transition(env, 'umbra', 'HIATUS')
    await again((await waiting())[0]!.id)
    refuse = undefined
    await transition(env, 'umbra', 'RUNNING')
    const back = (await waiting()).find(row => row.attempts === 0)
    await again(back!.id)
    expect(told().at(-1)).toContain('is back on.')
  })

  it('says it once when two press at the same moment', async () => {
    await Promise.all([transition(env, 'umbra', 'HIATUS'), transition(env, 'umbra', 'HIATUS')])
    expect(await waiting()).toHaveLength(1)
  })

  it('says nothing of a break where there is no channel', async () => {
    await db(env).update(schema.campaigns).set({ discordChannelId: null })
    await transition(env, 'umbra', 'HIATUS')
    expect(await waiting()).toEqual([])
  })

  it.each(['discord.event.delete', 'gcal.delete'] as const)(
    'keeps what is up when a %s from the rest comes late',
    async kind => {
      await db(env).update(schema.sessions).set({ discordEventId: 'event-1' })
      const calls: string[] = []
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push(init?.method ?? 'GET')
        return Response.json({ id: 'event-1', access_token: 't', expires_in: 3600 })
      }) as typeof fetch
      const e = googleEnv(pem)

      await project({ kind, sessionId: SESSION }, e)
      expect(calls).not.toContain('DELETE')
      expect(calls).toContain(kind === 'gcal.delete' ? 'POST' : 'PATCH')

      // Resting still, it comes down.
      await db(env).update(schema.campaigns).set({ state: 'HIATUS' })
      await project({ kind, sessionId: SESSION }, e)
      expect(calls).toContain('DELETE')
    }
  )

  it('still takes down a Discord event past the next two, and leaves one under way', async () => {
    // An id of its own: the queue may still be taking an earlier test's event down by the usual one.
    const LAST = 'umbra-last'
    const one = (await session())!
    await db(env)
      .insert(schema.sessions)
      .values(
        [2, 3].map(n => ({
          ...one,
          id: `umbra-s${n}`,
          number: n,
          startsAt: one.startsAt - n * HOUR,
          discordEventId: `event-${n}`
        }))
      )
    await db(env)
      .update(schema.sessions)
      .set({ id: LAST, discordEventId: 'event-1' })
      .where(eq(schema.sessions.id, SESSION))
    const deleted: string[] = []
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'DELETE') deleted.push(String(input).split('/').at(-1)!)
      return new Response(null, { status: 204 })
    }) as typeof fetch

    await project({ kind: 'discord.event.delete', sessionId: LAST }, env)
    expect(deleted).toEqual(['event-1'])

    await db(env)
      .update(schema.sessions)
      .set({ startsAt: now() - HOUR })
    await project({ kind: 'discord.event.delete', sessionId: 'umbra-s2' }, env)
    expect(deleted).toEqual(['event-1'])
  })

  it('leaves a session already called off as it is', async () => {
    await db(env).update(schema.sessions).set({ state: 'CANCELLED' })
    await transition(env, 'umbra', 'HIATUS')
    expect(await job(PROJECT)).toBeUndefined()
  })
})

describe('a date poll to move a session', () => {
  const later = now() + 72 * HOUR

  beforeEach(async () => {
    await db(env).insert(schema.datePolls).values({
      id: 'poll',
      targetSessionId: SESSION,
      campaignId: 'umbra',
      discordChannelId: 'chan-1',
      circleId: FIRST_CIRCLE_ID
    })
    await db(env)
      .insert(schema.pollDates)
      .values({ id: 'date', pollId: 'poll', startsAt: later, endsAt: later + HOUR })
  })

  it('closes with the session it was for, and moves nothing', async () => {
    await cancelSession(bindings(), SESSION, 'gm')
    const poll = await db(env)
      .select({ status: schema.datePolls.status, outcome: schema.pollDates.outcome })
      .from(schema.datePolls)
      .innerJoin(schema.pollDates, eq(schema.pollDates.pollId, schema.datePolls.id))
      .get()
    expect(poll).toEqual({ status: 'closed', outcome: 'lost' })
    expect(inChannel()).toHaveLength(1)
  })

  it('says nothing of a move when the session is called off before it is made', async () => {
    await applyOutcomes(env, 'poll', ['date'])
    await cancelSession(bindings(), SESSION, 'gm')
    await drain()
    expect(await job(`${APPLY_JOB}:poll`)).toMatchObject({ state: 'done' })
    expect(inChannel().some(p => p.content.includes('Moved'))).toBe(false)
    expect((await session())?.startsAt).not.toBe(later)
  })

  it('takes the session off hold with the date that held it', async () => {
    await db(env).update(schema.sessions).set({ state: 'JEOPARDY' })
    await applyOutcomes(env, 'poll', ['date'])
    await drain()
    expect(await session()).toMatchObject({ startsAt: later, state: 'SCHEDULED' })
  })

  /** Ada can't make it: the evening is on hold, whatever happens to its edges. */
  const onHold = async () => {
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: SESSION, userId: 'ada', intent: 'out' })
      .onConflictDoUpdate({
        target: [schema.attendance.sessionId, schema.attendance.userId],
        set: { intent: 'out' }
      })
    await db(env).update(schema.sessions).set({ state: 'JEOPARDY' })
  }
  const stillOnHold = async () => {
    expect((await session())?.state).toBe('JEOPARDY')
    expect(await db(env).select().from(schema.attendance).all()).toMatchObject([
      { userId: 'ada', intent: 'out' }
    ])
  }

  it('keeps it on hold when only its end or its place changes', async () => {
    await onHold()
    const { startsAt, endsAt } = (await session())!
    await moveSession(env, SESSION, { startsAt, endsAt: endsAt + HOUR, location: 'Upstairs' })
    expect(await session()).toMatchObject({ endsAt: endsAt + HOUR, location: 'Upstairs' })
    await stillOnHold()
  })

  it('keeps what is said about the new date when the move is tried again', async () => {
    refuse = gone
    await applyOutcomes(env, 'poll', ['date'])
    await drain()
    expect((await session())?.startsAt).toBe(later)
    await onHold()

    refuse = undefined
    await again(`${APPLY_JOB}:poll`)
    expect(inChannel().some(p => p.content.includes('Moved'))).toBe(true)
    await stillOnHold()
  })

  it('leaves it where somebody moved it, when the poll had kept its date', async () => {
    await applyOutcomes(env, 'poll', ['date'])
    // Applied while on the winning date, and dragged off it before the job ran.
    await db(env)
      .update(schema.jobs)
      .set({ payload: { pollId: 'poll', sessionId: SESSION, wasStartsAt: later } })
      .where(eq(schema.jobs.id, `${APPLY_JOB}:poll`))
    const dragged = later + 24 * HOUR
    await db(env)
      .update(schema.sessions)
      .set({ startsAt: dragged, endsAt: dragged + HOUR })
    await onHold()
    await drain()
    expect((await session())?.startsAt).toBe(dragged)
    await stillOnHold()
  })

  it('leaves a locked session locked when it moves', async () => {
    await db(env).update(schema.sessions).set({ state: 'LOCKED' })
    await applyOutcomes(env, 'poll', ['date'])
    await drain()
    expect(await session()).toMatchObject({ startsAt: later, state: 'LOCKED' })
  })
})
