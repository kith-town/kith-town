import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { outKey } from '../src/attendance/out-key.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { seedStatements } from './seed-sql.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { handleInteraction } from '../src/discord/interactions.ts'
import { InteractionResponseType, InteractionType, MessageFlags } from '../src/discord/types.ts'
import { restoreSession } from '../src/sessions/restore.ts'
import { cancelSession, lockSession } from '../src/sessions/lifecycle.ts'
import { applyOutcomes } from '../src/polls/canonise.ts'
import { RESCHEDULE_JOB } from '../src/polls/reschedule.ts'
import { decide, GM_ASK_JOB, gmCallId, parseGmArg } from '../src/sessions/gm-call.ts'
import type { OutboxMessage } from '../src/env.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { outboxInto } from './outbox.ts'
import { bothIds, clicker } from './rows.ts'

/**
 * Somebody can't make it, and the GM decides (Jrvs, 2026-11-24): the GM is asked
 * by DM to call it off or find another date, and nothing reaches the table
 * until they answer.
 */
const SESSION_ID = 'age-of-umbra-s12'
const STARTS_AT = Math.floor(Date.now() / 1000) + 10 * 86_400

let posted: { path: string; method: string; body: Record<string, unknown> }[] = []
let sent: OutboxMessage[] = []
let dmsClosed = false

const bindings = { ...env, OUTBOX: outboxInto(() => sent) }

function lock() {
  return env.SESSION_LOCK.get(env.SESSION_LOCK.idFromName(SESSION_ID))
}

const actor = (id: string) => clicker(id, `u${id}`)

function stateOf() {
  return db(env)
    .select({ state: schema.sessions.state })
    .from(schema.sessions)
    .where(eq(schema.sessions.id, SESSION_ID))
    .get()
    .then(row => row?.state)
}

/** Who is out and not excused now, as a DM sent now would carry it. */
async function outNow() {
  const { attendance } = schema
  const rows = await db(env)
    .select({ userId: attendance.userId })
    .from(attendance)
    .where(and(eq(attendance.intent, 'out'), eq(attendance.excused, 0)))
    .all()
  return outKey(rows.map(row => row.userId))
}

async function tap(
  choice: 'cancel' | 'move' | 'play',
  by = 'gm-1',
  startsAt = STARTS_AT,
  out?: string
) {
  const res = await handleInteraction(
    {
      type: InteractionType.MESSAGE_COMPONENT,
      data: {
        custom_id: gmCallId(choice, SESSION_ID, startsAt, out ?? (await outNow())),
        component_type: 2
      },
      // A DM: no member, no guild.
      user: actor(by),
      message: { id: 'dm-msg', channel_id: 'dm-chan' }
    } as never,
    bindings,
    { origin: 'https://kith.test' }
  )
  return res as { type: number; data: { content: string; components?: unknown[]; flags?: number } }
}

/** Presses "Find another date": the days it offers come back in a modal. */
async function offered(by = 'gm-1') {
  const res = (await tap('move', by)) as unknown as {
    type: number
    data: {
      custom_id: string
      components: { components: { custom_id: string; value: string }[] }[]
    }
  }
  expect(res.type).toBe(InteractionResponseType.MODAL)
  return { customId: res.data.custom_id, days: res.data.components[0]!.components[0]!.value }
}

/** Sends that modal in, with the days it offered or others. */
async function askAbout(by = 'gm-1', typed?: string) {
  const { customId, days } = await offered(by)
  const res = await handleInteraction(
    {
      type: InteractionType.MODAL_SUBMIT,
      data: {
        custom_id: customId,
        components: [{ type: 1, components: [{ custom_id: 'dates', value: typed ?? days }] }]
      },
      user: actor(by),
      message: { id: 'dm-msg', channel_id: 'dm-chan' }
    } as never,
    bindings,
    { origin: 'https://kith.test' }
  )
  return res as { type: number; data: { content: string; components?: unknown[]; flags?: number } }
}

async function vetoAndAsk(by = 'p-1') {
  await lock().setIntent({ sessionId: SESSION_ID, actor: actor(by), intent: 'out' })
  await drainJobs(bindings)
}

beforeEach(async () => {
  posted = []
  sent = []
  dmsClosed = false
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    )
    const path = url.pathname.replace('/api/v10', '')
    posted.push({
      path,
      method: init?.method ?? 'GET',
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    })
    if (path === '/users/@me/channels') return Response.json({ id: 'dm-chan' })
    if (dmsClosed && path === '/channels/dm-chan/messages') {
      return Response.json(
        { code: 50007, message: 'Cannot send messages to this user' },
        { status: 403 }
      )
    }
    return Response.json({ id: `msg-${posted.length}`, channel_id: 'chan-1' })
  }) as typeof fetch

  for (const table of [
    'publications',
    'poll_responses',
    'poll_dates',
    'date_polls',
    'attendance',
    'audit_log',
    'jobs',
    'sessions',
    'campaign_members',
    'campaigns',
    'users',
    'settings',
    'circle_settings'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.timezone, 'America/New_York', FIRST_CIRCLE_ID)
  const statements = seedStatements(
    { name: 'Age of Umbra', discordChannelId: 'chan-1', discordRoleId: 'role-1' },
    { number: 12, startsAt: STARTS_AT, endsAt: STARTS_AT + 3 * 3600, location: 'The Wreck' }
  )
  for (const statement of statements) await env.DB.prepare(statement).run()
  await env.DB.prepare('DELETE FROM jobs').run()
  // The day-of reminder's thread, so a notice that went there would show.
  await db(env)
    .update(schema.sessions)
    .set({ threadId: 'thread-1' })
    .where(eq(schema.sessions.id, SESSION_ID))

  for (const id of ['gm-1', 'p-1', 'p-2']) {
    await db(env)
      .insert(usersToWrite)
      .values({ ...bothIds(id), username: `u${id}`, feedToken: `tok${id}` })
  }
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'age-of-umbra', userId: 'gm-1', role: 'gm' as const, joinedAt: 1 },
      { campaignId: 'age-of-umbra', userId: 'p-1', role: 'player' as const, joinedAt: 2 },
      { campaignId: 'age-of-umbra', userId: 'p-2', role: 'player' as const, joinedAt: 3 }
    ])
})

describe('asking the GM', () => {
  it('DMs the GM and nobody else, and posts nothing to the campaign', async () => {
    await vetoAndAsk()

    expect(posted.map(call => call.path)).toEqual([
      '/users/@me/channels',
      '/channels/dm-chan/messages'
    ])
    expect(posted[0]?.body).toEqual({ recipient_id: 'gm-1' })
    const dm = posted[1]!.body as {
      content: string
      components: { components: { label: string }[] }[]
    }
    expect(dm.content).toContain('Age of Umbra — Session 12')
    expect(dm.content).toContain('up-1 can’t make it')
    expect(dm.components[0]?.components.map(b => b.label)).toEqual([
      'Play without them',
      'Find another date',
      'Call it off'
    ])
    expect(await stateOf()).toBe('JEOPARDY')
    expect(await db(env).select().from(schema.datePolls).all()).toEqual([])
  })

  it('asks once, however often the post is clicked', async () => {
    await vetoAndAsk()
    await lock().readIntents(SESSION_ID)
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-2'), intent: 'out' })
    await drainJobs(bindings)

    expect(posted.filter(call => call.path === '/users/@me/channels')).toHaveLength(1)
  })

  it('asks nothing when the objection is taken back before the drain runs', async () => {
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-1'), intent: 'out' })
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-1'), intent: 'in' })
    await drainJobs(bindings)

    expect(posted).toEqual([])
    expect(await stateOf()).toBe('SCHEDULED')
  })

  it('asks again after an objection is withdrawn and made a second time', async () => {
    await vetoAndAsk()
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-1'), intent: 'in' })
    await vetoAndAsk()

    expect(posted.filter(call => call.path === '/users/@me/channels')).toHaveLength(2)
  })

  it("asks in the organisers' channel, naming the GM, when their DMs are closed", async () => {
    dmsClosed = true
    await setSetting(env, SETTING_KEYS.approvalsChannelId, 'approvals-1', FIRST_CIRCLE_ID)
    await vetoAndAsk()

    const fallback = posted.find(call => call.path === '/channels/approvals-1/messages')
    expect(fallback?.body.content).toMatch(/^<@gm-1> /)
    expect(fallback?.body.allowed_mentions).toEqual({ parse: [], roles: [], users: ['gm-1'] })
    // Never in front of the table.
    expect(posted.some(call => call.path === '/channels/chan-1/messages')).toBe(false)
  })

  it('asks again on the retry after Discord fails, rather than holding the claim', async () => {
    let fail = true
    const inner = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input instanceof Request ? input.url : input)).pathname
      if (fail && path.endsWith('/channels/dm-chan/messages')) {
        fail = false
        return new Response('bad gateway', { status: 502 })
      }
      return inner(input, init)
    }) as typeof fetch

    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-1'), intent: 'out' })
    await drainJobs(bindings)
    await db(env)
      .update(schema.jobs)
      .set({ state: 'pending', runAt: 0, claimedUntil: null })
      .where(eq(schema.jobs.id, `${GM_ASK_JOB}:${SESSION_ID}`))
    await drainJobs(bindings)

    expect(posted.filter(call => call.path === '/channels/dm-chan/messages')).toHaveLength(1)
  })

  it("asks Kith's admin for a campaign with no GM", async () => {
    await db(env).delete(schema.campaignMembers).where(eq(schema.campaignMembers.userId, 'gm-1'))
    await setSetting(env, SETTING_KEYS.adminUserId, 'p-2', FIRST_CIRCLE_ID)
    await vetoAndAsk()

    expect(posted[0]?.body).toEqual({ recipient_id: 'p-2' })
    expect((await askAbout('p-2')).data.content).toContain('Your players get a poll')
  })

  it('asks whoever runs the circle when it has no GM and names no admin, and only then', async () => {
    await env.DB.prepare("UPDATE circles SET owner_user_id = 'p-2' WHERE id = ?")
      .bind(FIRST_CIRCLE_ID)
      .run()
    try {
      expect((await tap('move', 'p-2')).data.content).not.toContain('finding another date')
      await db(env).delete(schema.campaignMembers).where(eq(schema.campaignMembers.userId, 'gm-1'))
      await vetoAndAsk()

      expect(posted[0]?.body).toEqual({ recipient_id: 'p-2' })
      expect((await askAbout('p-2')).data.content).toContain('Your players get a poll')
    } finally {
      await env.DB.prepare('UPDATE circles SET owner_user_id = NULL WHERE id = ?')
        .bind(FIRST_CIRCLE_ID)
        .run()
    }
  })

  it('leaves a GM without Discord to decide in their Inbox, asking Discord nothing', async () => {
    const standIn = 'account:6c0ffee0-0000-4000-8000-000000000000'
    await db(env)
      .insert(usersToWrite)
      .values({
        ...bothIds(standIn),
        globalName: 'Bea',
        feedToken: 'tokbea',
        dmState: 'closed',
        bot: 0
      })
    await db(env)
      .update(schema.campaignMembers)
      .set({ userId: standIn })
      .where(eq(schema.campaignMembers.userId, 'gm-1'))
    await setSetting(env, SETTING_KEYS.approvalsChannelId, 'approvals-1', FIRST_CIRCLE_ID)
    await vetoAndAsk()

    expect(posted).toEqual([])
    // Still on hold, with no date poll on the way: the GM picks.
    expect(await stateOf()).toBe('JEOPARDY')
    const job = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `${RESCHEDULE_JOB}:${SESSION_ID}`))
      .get()
    expect(job).toBeUndefined()
  })

  it('falls back to a date poll for a campaign with no GM', async () => {
    await db(env).delete(schema.campaignMembers).where(eq(schema.campaignMembers.userId, 'gm-1'))
    await vetoAndAsk()

    const job = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, `${RESCHEDULE_JOB}:${SESSION_ID}`))
      .get()
    expect(job).toBeDefined()
    expect(posted.filter(call => call.path === '/users/@me/channels')).toEqual([])
  })
})

describe('the GM calls it off', () => {
  it('cancels it, tells the campaign in its channel, and takes the event down', async () => {
    await vetoAndAsk()
    posted = []

    const res = await tap('cancel')

    expect(res.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
    expect(res.data.content).toContain('is off')
    expect(res.data.components).toEqual([])
    expect(await stateOf()).toBe('CANCELLED')
    // The click only rewrites the DM; the note goes out on the next drain.
    expect(posted).toEqual([])
    await drainJobs(bindings)

    // In the scheduling channel itself, not down in the reminder's thread.
    const notices = posted.filter(call => call.path === '/channels/chan-1/messages')
    expect(notices).toHaveLength(1)
    expect(notices[0]?.body.content).toContain('It’s off.')
    expect(posted.some(call => call.path === '/channels/thread-1/messages')).toBe(false)

    // The Discord event (and the Kith calendar entry) go via the outbox.
    expect(sent.map(m => m.kind)).toContain('discord.event.delete')

    const [audit] = await db(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, 'session.cancel'))
      .all()
    expect(audit).toMatchObject({ actorUserId: 'gm-1' })
  })

  it('only listens to the GM', async () => {
    await vetoAndAsk()

    const res = await tap('cancel', 'p-2')

    expect(res.data.flags! & MessageFlags.EPHEMERAL).toBeTruthy()
    expect(await stateOf()).toBe('JEOPARDY')
  })

  it('says so, and cancels nothing twice, on a second tap', async () => {
    await vetoAndAsk()
    await tap('cancel')
    await drainJobs(bindings)
    posted = []

    const res = await tap('cancel')

    expect(res.data.content).toContain('already called off')
    expect(posted).toEqual([])
  })
})

describe('the GM plays without them', () => {
  it('puts it back on, and tells the table so without naming anybody', async () => {
    await vetoAndAsk()
    posted = []

    const res = await tap('play')
    expect(res.data.components).toEqual([])
    expect(await stateOf()).toBe('CONFIRMED')
    await drainJobs(bindings)

    const notices = posted.filter(call => call.method === 'POST')
    expect(notices).toHaveLength(1)
    expect(notices[0]?.body.content).toContain('Session 12')
    expect(notices[0]?.body.content).not.toContain('up-1')
  })

  it('asks again when somebody else has dropped out since the GM was told', async () => {
    await vetoAndAsk()
    const told = await outNow()
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-2'), intent: 'out' })

    const res = await tap('play', 'gm-1', STARTS_AT, told)
    expect(res.data.content).toContain('up-1, up-2 can’t make it')
    expect(res.data.components).toHaveLength(1)
    expect(await stateOf()).toBe('JEOPARDY')

    await tap('play')
    expect(await stateOf()).toBe('CONFIRMED')
  })

  it('says it is on without them when the question is answered twice', async () => {
    await vetoAndAsk()
    await tap('play')
    expect((await tap('move')).data.content).toContain('is on already, without whoever')
  })

  it('tells the table though it was locked before the notice went', async () => {
    await vetoAndAsk()
    await tap('play')
    await lockSession(bindings, SESSION_ID, 'gm-1' as never)
    posted = []
    await drainJobs(bindings)
    expect(posted.map(call => call.path)).toContain('/channels/chan-1/messages')
  })

  it('still tells the table when somebody else was out for a moment', async () => {
    await vetoAndAsk()
    await tap('play')
    posted = []
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-2'), intent: 'out' })
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-2'), intent: 'in' })
    await drainJobs(bindings)
    expect(posted.map(call => call.path)).toContain('/channels/chan-1/messages')
  })

  it('holds it up again, and asks again, when somebody else drops out', async () => {
    await vetoAndAsk()
    await tap('play')
    await drainJobs(bindings)
    posted = []

    await vetoAndAsk('p-2')
    expect(await stateOf()).toBe('JEOPARDY')
    expect(posted.map(call => call.path)).toContain('/channels/dm-chan/messages')
  })

  it('takes a second thought from whoever was excused as a new answer', async () => {
    await vetoAndAsk()
    await tap('play')
    await drainJobs(bindings)
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-1'), intent: 'in' })
    await vetoAndAsk()
    expect(await stateOf()).toBe('JEOPARDY')
  })

  it('leaves it alone for anybody but the GM', async () => {
    await vetoAndAsk()
    await tap('play', 'p-2')
    expect(await stateOf()).toBe('JEOPARDY')
  })
})

describe('playing as planned after all', () => {
  it('ends the date poll when whoever was out is back in', async () => {
    await vetoAndAsk()
    await askAbout()
    await drainJobs(bindings)
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-1'), intent: 'in' })
    expect(await stateOf()).toBe('JEOPARDY')

    expect((await tap('play')).data.content).toContain('is on, as planned')
    expect(await stateOf()).toBe('CONFIRMED')
    const polls = await db(env).select({ status: schema.datePolls.status }).from(schema.datePolls)
    expect(polls).toEqual([{ status: 'closed' }])
  })

  it('is on again once that poll closes with no new date', async () => {
    await vetoAndAsk()
    await askAbout()
    await drainJobs(bindings)
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-1'), intent: 'in' })
    const poll = await db(env).select().from(schema.datePolls).get()

    await applyOutcomes(bindings, poll!.id, [])
    expect(await stateOf()).toBe('SCHEDULED')
  })
})

describe('two things at once', () => {
  it('changes nothing when it is locked while the GM is deciding', async () => {
    await vetoAndAsk()
    // The lock lands between what playing reads and what it writes.
    await env.DB.prepare(
      `CREATE TRIGGER lands_first AFTER UPDATE OF excused ON attendance BEGIN
         UPDATE sessions SET state = 'LOCKED' WHERE id = '${SESSION_ID}'; END`
    ).run()
    try {
      await tap('play')
    } finally {
      await env.DB.prepare('DROP TRIGGER lands_first').run()
    }
    const excused = await db(env)
      .select({ excused: schema.attendance.excused })
      .from(schema.attendance)
      .where(eq(schema.attendance.intent, 'out'))
      .all()
    expect(excused).toEqual([{ excused: 0 }])
    const told = await env.DB.prepare(
      "SELECT count(*) AS n FROM jobs WHERE kind = 'session.goes-ahead'"
    ).first<{ n: number }>()
    expect(told?.n).toBe(0)
  })

  it('changes nothing when a date poll starts opening while the GM is deciding', async () => {
    await vetoAndAsk()
    await decide(bindings, {
      sessionId: SESSION_ID,
      choice: 'move',
      startsAt: STARTS_AT,
      actorId: 'gm-1' as never
    })
    await env.DB.prepare(
      `CREATE TRIGGER lands_first AFTER UPDATE OF excused ON attendance BEGIN
         UPDATE jobs SET state = 'claimed' WHERE id = '${RESCHEDULE_JOB}:${SESSION_ID}'; END`
    ).run()
    try {
      await tap('play')
    } finally {
      await env.DB.prepare('DROP TRIGGER lands_first').run()
    }
    expect(await stateOf()).toBe('JEOPARDY')
  })
})

describe('somebody else dropping out while the GM is being asked', () => {
  it('asks about them too, once the GM has played without the first', async () => {
    const inner = globalThis.fetch
    let first = true
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input instanceof Request ? input.url : input)).pathname
      if (first && path.endsWith('/channels/dm-chan/messages')) {
        first = false
        await lock().playWithout({
          sessionId: SESSION_ID,
          actorId: 'gm-1' as never,
          out: outKey(['p-1'])
        })
        await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-2'), intent: 'out' })
      }
      return inner(input, init)
    }) as typeof fetch
    await vetoAndAsk()
    expect(await stateOf()).toBe('JEOPARDY')
    await drainJobs(bindings)

    const asks = posted.filter(call => call.path === '/channels/dm-chan/messages')
    expect(asks).toHaveLength(2)
    expect(asks[1]?.body.content).toContain('up-2 can’t make it')
  })
})

describe('on hold a second time on the same date', () => {
  it('says again that it has to move', async () => {
    const moves = () => posted.filter(call => String(call.body?.content).includes('has to move'))
    await vetoAndAsk()
    await askAbout()
    await drainJobs(bindings)
    expect(moves()).toHaveLength(1)
    await tap('play')
    await drainJobs(bindings)

    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-2'), intent: 'out' })
    await drainJobs(bindings)
    await askAbout()
    await drainJobs(bindings)
    expect(moves()).toHaveLength(2)
  })
})

describe('its buttons', () => {
  it('read back as they were made, none longer than the one that calls it off', () => {
    const [play, off] = (['play', 'cancel'] as const).map(choice =>
      gmCallId(choice, 's', STARTS_AT, outKey(['p-1', 'p-2']))
    )
    expect(play!.length).toBeLessThanOrEqual(off!.length)
    expect(parseGmArg(play!.split(':')[2])).toEqual({
      choice: 'play',
      startsAt: STARTS_AT,
      out: outKey(['p-2', 'p-1'])
    })
  })
})

describe('playing without one after another', () => {
  it('tells the table each time, though as many are out as before', async () => {
    await vetoAndAsk()
    await tap('play')
    await drainJobs(bindings)
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-1'), intent: 'in' })
    await vetoAndAsk('p-2')
    // Its first decision was a while ago.
    await new Promise(done => setTimeout(done, 1100))
    posted = []
    await tap('play')
    await drainJobs(bindings)
    expect(posted.map(call => call.path)).toContain('/channels/chan-1/messages')
  })

  it("won't keep a date its poll has already moved it off", async () => {
    await vetoAndAsk()
    await db(env).insert(schema.datePolls).values({
      id: 'decided',
      targetSessionId: SESSION_ID,
      campaignId: 'age-of-umbra',
      status: 'closed'
    })
    await db(env)
      .insert(schema.jobs)
      .values({
        id: 'poll.apply:decided',
        kind: 'poll.apply',
        payload: { pollId: 'decided' },
        idempotencyKey: 'poll.apply:decided',
        runAt: STARTS_AT
      })
    expect((await tap('play')).data.content).toContain('Give it a minute')
    expect(await stateOf()).toBe('JEOPARDY')

    // Moved already, with only its notice still to go out: not in the way.
    await db(env)
      .update(schema.jobs)
      .set({ payload: { pollId: 'decided', wasStartsAt: STARTS_AT - 86_400 } })
      .where(eq(schema.jobs.id, 'poll.apply:decided'))
    await tap('play')
    expect(await stateOf()).toBe('CONFIRMED')
  })
})

describe('putting it back on', () => {
  const said = (words: string) =>
    posted.filter(call => String(call.body.content ?? '').includes(words)).length

  it('tells the table it was told was off, and says so afresh the next time it is off', async () => {
    await cancelSession(bindings, SESSION_ID, 'gm-1' as never)
    await drainJobs(bindings)
    expect(said('It’s off.')).toBe(1)

    expect(await restoreSession(bindings, SESSION_ID, 'gm-1' as never)).toBe('restored')
    await drainJobs(bindings)
    expect(said('It’s back on.')).toBe(1)
    expect(await stateOf()).not.toBe('CANCELLED')

    await cancelSession(bindings, SESSION_ID, 'gm-1' as never)
    await drainJobs(bindings)
    expect(said('It’s off.')).toBe(2)
    // Under a name of its own, or Discord takes it for the first one sent again.
    const nonces = posted
      .filter(call => String(call.body.content ?? '').includes('It’s off.'))
      .map(call => call.body.nonce)
    expect(new Set(nonces).size).toBe(2)
  })

  const wayBack = async () => {
    await cancelSession(bindings, SESSION_ID, 'gm-1' as never)
    const outcome = await restoreSession(bindings, SESSION_ID, 'gm-1' as never)
    await drainJobs(bindings)
    return outcome
  }

  it('is on without whoever is still out, and asks nobody about it again', async () => {
    await vetoAndAsk()
    posted = []
    expect(await wayBack()).toBe('restored')
    expect(await stateOf()).toBe('CONFIRMED')
    expect(said('It’s back on.')).toBe(1)
    expect(posted.map(call => call.path)).not.toContain('/channels/dm-chan/messages')
  })

  it('comes back confirmed when its yeses had confirmed it', async () => {
    await db(env).update(schema.sessions).set({ state: 'CONFIRMED' })
    await wayBack()
    expect(await stateOf()).toBe('CONFIRMED')
  })

  it('comes back locked when it was locked', async () => {
    await lockSession(bindings, SESSION_ID, 'gm-1' as never)
    await wayBack()
    expect(await stateOf()).toBe('LOCKED')
  })

  it('takes the next number when one added since has its own, and never another’s time', async () => {
    const standIn = (id: string, startsAt: number) =>
      db(env)
        .insert(schema.sessions)
        .values({
          id,
          kind: 'campaign_session',
          campaignId: 'age-of-umbra',
          number: 12,
          startsAt,
          endsAt: startsAt + 3600
        })
    await cancelSession(bindings, SESSION_ID, 'gm-1' as never)
    await standIn('instead', STARTS_AT + 3600)
    expect(await restoreSession(bindings, SESSION_ID, 'gm-1' as never)).toBe('clash')
    expect(await stateOf()).toBe('CANCELLED')

    await db(env)
      .update(schema.sessions)
      .set({ startsAt: STARTS_AT + 86_400, endsAt: STARTS_AT + 90_000 })
      .where(eq(schema.sessions.id, 'instead'))
    expect(await restoreSession(bindings, SESSION_ID, 'gm-1' as never)).toBe('restored')
    const back = await db(env)
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.id, SESSION_ID))
      .get()
    expect(back?.number).toBe(13)
  })

  it('keeps a regular evening’s own number', async () => {
    await db(env).update(schema.campaigns).set({ recurrenceAnchor: STARTS_AT, intervalWeeks: 1 })
    expect(await wayBack()).toBe('restored')
    const back = await db(env)
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.id, SESSION_ID))
      .get()
    expect(back?.number).toBe(12)

    await cancelSession(bindings, SESSION_ID, 'gm-1' as never)
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 'instead',
        kind: 'campaign_session',
        campaignId: 'age-of-umbra',
        number: 12,
        startsAt: STARTS_AT + 86_400,
        endsAt: STARTS_AT + 90_000
      })
    expect(await restoreSession(bindings, SESSION_ID, 'gm-1' as never)).toBe('number-taken')
  })

  it('stays off while its campaign is paused', async () => {
    await cancelSession(bindings, SESSION_ID, 'gm-1' as never)
    await db(env).update(schema.campaigns).set({ state: 'HIATUS' })
    expect(await restoreSession(bindings, SESSION_ID, 'gm-1' as never)).toBe('not-running')
  })

  it('corrects a notice that is going out as it goes back on', async () => {
    await cancelSession(bindings, SESSION_ID, 'gm-1' as never, { noticeLater: true })
    await env.DB.prepare(
      "UPDATE jobs SET state = 'claimed' WHERE kind = 'session.cancelled-notice'"
    ).run()
    await restoreSession(bindings, SESSION_ID, 'gm-1' as never)
    const armed = await env.DB.prepare(
      "SELECT count(*) AS n FROM jobs WHERE kind = 'session.restored-notice'"
    ).first<{ n: number }>()
    expect(armed?.n).toBe(1)
  })

  it('waits to say so while it is on hold again', async () => {
    await cancelSession(bindings, SESSION_ID, 'gm-1' as never)
    await restoreSession(bindings, SESSION_ID, 'gm-1' as never)
    await vetoAndAsk()
    expect(said('It’s back on.')).toBe(0)
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-1'), intent: 'in' })
    await env.DB.prepare("UPDATE jobs SET run_at = 0 WHERE kind = 'session.restored-notice'").run()
    await drainJobs(bindings)
    expect(said('It’s back on.')).toBe(1)
  })

  it('drops the date poll asked for before it was called off', async () => {
    await vetoAndAsk()
    await tap('move')
    await cancelSession(bindings, SESSION_ID, 'gm-1' as never)
    await restoreSession(bindings, SESSION_ID, 'gm-1' as never)
    posted = []

    await vetoAndAsk('p-2')
    expect(await stateOf()).toBe('JEOPARDY')
    expect(posted.filter(call => call.path === '/users/@me/channels')).toHaveLength(1)
    expect(await db(env).select().from(schema.datePolls).all()).toEqual([])
  })

  it('is said once, by whichever comes last', async () => {
    const soon = () =>
      env.DB.prepare(
        "UPDATE jobs SET run_at = 0 WHERE state = 'pending' AND kind LIKE 'session.%'"
      ).run()
    await cancelSession(bindings, SESSION_ID, 'gm-1' as never)
    await restoreSession(bindings, SESSION_ID, 'gm-1' as never)
    await vetoAndAsk()
    // Off and on again before the first "It's back on" could go out, with nobody told between.
    await cancelSession(bindings, SESSION_ID, 'gm-1' as never, { noticeLater: true })
    await env.DB.prepare(
      "UPDATE jobs SET id = id || '0', idempotency_key = id || '0' WHERE id LIKE 'session.restored%'"
    ).run()
    await restoreSession(bindings, SESSION_ID, 'gm-1' as never)
    await soon()
    await drainJobs(bindings)
    expect(said('It’s back on.')).toBe(1)
  })

  it('is said as "It’s on" when the GM has played without somebody since', async () => {
    await cancelSession(bindings, SESSION_ID, 'gm-1' as never)
    await restoreSession(bindings, SESSION_ID, 'gm-1' as never)
    await vetoAndAsk()
    await tap('play')
    await env.DB.prepare(
      "UPDATE jobs SET run_at = 0 WHERE state = 'pending' AND kind LIKE 'session.%'"
    ).run()
    await drainJobs(bindings)
    expect(said('It’s on.')).toBe(1)
    expect(said('It’s back on.')).toBe(0)
  })

  it('says it goes ahead when the table is owed only that', async () => {
    await vetoAndAsk()
    await tap('play')
    await cancelSession(bindings, SESSION_ID, 'gm-1' as never, { noticeLater: true })
    await restoreSession(bindings, SESSION_ID, 'gm-1' as never)
    await drainJobs(bindings)
    expect(said('It’s on.')).toBe(1)
    expect(said('It’s back on.')).toBe(0)
  })

  it('says nothing when the table never heard it was off', async () => {
    await cancelSession(bindings, SESSION_ID, 'gm-1' as never, { noticeLater: true })
    await restoreSession(bindings, SESSION_ID, 'gm-1' as never)
    await drainJobs(bindings)
    expect(said('It’s off.')).toBe(0)
    expect(said('It’s back on.')).toBe(0)
  })
})

describe('the GM looks for another date', () => {
  it('asks nobody until they say which days', async () => {
    await vetoAndAsk()
    expect((await offered()).days.split('\n').length).toBeGreaterThan(0)
    await drainJobs(bindings)
    expect(await db(env).select().from(schema.datePolls).all()).toEqual([])
    expect((await askAbout('gm-1', 'whenever')).data.content).toContain('couldn’t make sense')
    expect((await askAbout('gm-1', '2020-01-01 19:00')).data.content).toContain('gone by')
    expect(await db(env).select().from(schema.datePolls).all()).toEqual([])
  })

  it('opens the date poll, and the notice follows', async () => {
    await vetoAndAsk()

    const res = await askAbout()
    expect(res.data.content).toContain('Your players get a poll')
    // The DM stays the GM's control for this date.
    expect(res.data.components).toHaveLength(1)
    await drainJobs(bindings)

    expect(await db(env).select().from(schema.datePolls).all()).toMatchObject([
      { targetSessionId: SESSION_ID, status: 'open' }
    ])
    expect(await stateOf()).toBe('JEOPARDY')
  })

  it('has nothing to decide once everybody is back in', async () => {
    await vetoAndAsk()
    await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-1'), intent: 'in' })

    const res = await tap('move')

    expect(res.data.content).toContain('nothing to decide')
    expect(
      await db(env)
        .select()
        .from(schema.jobs)
        .where(eq(schema.jobs.id, `${RESCHEDULE_JOB}:${SESSION_ID}`))
        .get()
    ).toBeUndefined()
  })

  it('says so rather than promising a poll for a locked evening', async () => {
    await vetoAndAsk()
    await db(env)
      .update(schema.sessions)
      .set({ state: 'LOCKED' })
      .where(eq(schema.sessions.id, SESSION_ID))

    const res = await tap('move')

    expect(res.data.content).toContain('locked')
    expect(
      await db(env)
        .select()
        .from(schema.jobs)
        .where(eq(schema.jobs.id, `${RESCHEDULE_JOB}:${SESSION_ID}`))
        .get()
    ).toBeUndefined()
  })

  it('never says it is on to a campaign that counts who is in since', async () => {
    await vetoAndAsk()
    await db(env).update(schema.campaigns).set({ quorum: 4 })

    for (const choice of ['play', 'move'] as const)
      expect((await tap(choice)).data.content).toContain('needs enough people to say yes')
    expect(await stateOf()).toBe('JEOPARDY')
  })

  it('keeps the question open while its campaign is on a break', async () => {
    await vetoAndAsk()
    await db(env).update(schema.campaigns).set({ state: 'HIATUS' })

    const { data } = await tap('play')
    expect(data.content).toContain('is on a break')
    expect(data.components).toHaveLength(1)
  })

  it('refuses a question about a date the session has moved off', async () => {
    await vetoAndAsk()

    const res = await tap('move', 'gm-1', STARTS_AT - 86_400)

    expect(res.data.content).toContain('question’s stale')
  })
})

it('names the job it arms', async () => {
  await lock().setIntent({ sessionId: SESSION_ID, actor: actor('p-1'), intent: 'out' })
  const job = await db(env)
    .select()
    .from(schema.jobs)
    .where(eq(schema.jobs.id, `${GM_ASK_JOB}:${SESSION_ID}`))
    .get()
  expect(job?.kind).toBe(GM_ASK_JOB)
})
