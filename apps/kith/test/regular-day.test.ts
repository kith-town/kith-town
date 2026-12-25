import { env } from 'cloudflare:test'
import { asc, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { newSlot, type Moving } from '../src/campaigns/new-slot.ts'
import { heldTimes, isHeld, materialiseHorizon } from '../src/campaigns/materialise.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { mintId } from '../src/db/ids.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import type { PersonId } from '../src/people.ts'
import { moveSession } from '../src/polls/move.ts'
import { changeSession } from '../src/sessions/change.ts'
import { cancelSession } from '../src/sessions/lifecycle.ts'
import { restoreSession } from '../src/sessions/restore.ts'
import { api, as, testEnv } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'
import { addAnswer, addCampaign, addMember } from './rows.ts'

/** A new regular day: the sessions already made go with it, or stay and are followed. */
const DAY = 86_400
const HOUR = 3600
const NOW = Math.floor(Date.now() / 1000)
/** The first evening, "Wednesday": day 0 of every week below. */
const WED = Math.floor(NOW / DAY) * DAY + 2 * DAY + 19 * HOUR

let posts: string[] = []

const sessions = () =>
  db(env).select().from(schema.sessions).orderBy(asc(schema.sessions.startsAt)).all()
/** Each session's number, and how many days after the first Wednesday it is. */
const days = async () =>
  (await sessions())
    .filter(row => row.state !== 'CANCELLED')
    .map(row => [row.number, (row.startsAt - WED) / DAY])
const make = () => materialiseHorizon(env, new Date(), 'umbra')
const edit = async (body: object) => api('PATCH', '/campaigns/umbra', await as('gm-1'), body)
const thursdays = (sessionsMade?: string, from = WED + DAY) =>
  edit({ recurrenceAnchor: from, intervalWeeks: 1, ...(sessionsMade ? { sessionsMade } : {}) })
const told = async () => {
  await drainJobs(testEnv())
  return posts.filter(post => post.includes('new day'))
}

beforeEach(async () => {
  posts = []
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    posts.push(String(init?.body ?? ''))
    return Response.json({ id: `msg-${posts.length}`, channel_id: 'chan-1', roles: [] })
  }) as typeof fetch
  for (const table of [
    'audit_log',
    'publications',
    'poll_responses',
    'poll_dates',
    'date_polls',
    'attendance',
    'jobs',
    'sessions',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.timezone, 'UTC', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.horizonSessions, 4, FIRST_CIRCLE_ID)
  await addCampaign('umbra', {
    discordChannelId: 'chan-1',
    recurrenceAnchor: WED - 28 * DAY,
    intervalWeeks: 1,
    firstSessionNumber: 1
  })
  await addMember('umbra', 'gm-1', { role: 'gm' })
  await addMember('umbra', 'p-1')
  await make()
})

describe('moving the sessions already made', () => {
  it('keeps their numbers, asks whoever was out again, and tells the table once', async () => {
    expect(await days()).toEqual([
      [5, 0],
      [6, 7],
      [7, 14],
      [8, 21]
    ])
    await addAnswer('umbra-s6', 'p-1', 'out')
    await db(env)
      .update(schema.sessions)
      .set({ state: 'JEOPARDY' })
      .where(eq(schema.sessions.id, 'umbra-s6'))
    await db(env).insert(schema.datePolls).values({
      id: mintId(),
      targetSessionId: 'umbra-s6',
      campaignId: 'umbra',
      discordChannelId: 'chan-1',
      openedBy: 'gm-1',
      winRule: 'organiser_picks'
    })
    const res = await thursdays('move')
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      cadence: { anchor: WED + DAY, intervalWeeks: 1 },
      firstSessionNumber: 5,
      regular: {
        made: [{ number: 5 }, { number: 6 }, { number: 7 }, { number: 8 }],
        off: [],
        highest: 8
      }
    })
    const moved = [
      [5, 1],
      [6, 8],
      [7, 15],
      [8, 22]
    ]
    expect(await days()).toEqual(moved)
    expect((await sessions()).map(row => row.state)).not.toContain('JEOPARDY')
    expect((await db(env).select().from(schema.attendance).get())?.intent).toBeNull()
    expect((await db(env).select().from(schema.datePolls).get())?.status).toBe('closed')
    const dayOf = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.id, 'attendance.assume:umbra-s6'))
      .get()
    expect(dayOf?.runAt).toBeGreaterThan(WED + 8 * DAY)

    const [heard, ...more] = await told()
    expect(more).toEqual([])
    expect(heard).toContain(`Session 5: ~~<t:${WED}:f>~~ → <t:${WED + DAY}:F>`)
    expect(heard).toContain('Session 8: ')
    // The clock adds nothing beside them, and carries on after the last.
    await make()
    expect(await days()).toEqual(moved)
    await setSetting(env, SETTING_KEYS.horizonSessions, 5, FIRST_CIRCLE_ID)
    await make()
    expect((await days()).at(-1)).toEqual([9, 29])
  })

  it('can leave the next one where it is, with no second evening that week', async () => {
    expect((await thursdays('move-after-next')).status).toBe(200)
    await make()
    expect(await days()).toEqual([
      [5, 0],
      [6, 8],
      [7, 15],
      [8, 22],
      [9, 29]
    ])
    expect((await told())[0]).not.toContain('Session 5')
  })

  it('leaves out one with a day of its own, and keeps a week that is off', async () => {
    const at = WED + 9 * DAY
    await moveSession(env, 'umbra-s6', { startsAt: at, endsAt: at + HOUR })
    await db(env)
      .update(schema.sessions)
      .set({ state: 'CANCELLED' })
      .where(eq(schema.sessions.id, 'umbra-s7'))
    expect((await thursdays('move')).status).toBe(200)
    await make()
    expect(await days()).toEqual([
      [5, 1],
      [6, 9],
      [8, 22]
    ])
  })

  it('says it all in one message when the day changes twice before that goes out', async () => {
    await thursdays('move')
    await thursdays('move', WED + 2 * DAY)
    const heard = await told()
    expect(heard).toHaveLength(1)
    expect(heard[0]).toContain(`Session 5: ~~<t:${WED}:f>~~ → <t:${WED + 2 * DAY}:F>`)
    // And nothing at all when it is put back.
    await thursdays('move')
    await thursdays('move', WED + 2 * DAY)
    expect(await told()).toHaveLength(1)
  })

  it('says where one was when it is called off or moved before that goes out', async () => {
    await thursdays('move')
    for (const [id, noticeLater] of [
      ['umbra-s5', true],
      ['umbra-s6', false]
    ] as const)
      expect(await cancelSession(testEnv(), id, null, { noticeLater })).toBe('cancelled')
    const at = WED + 17 * DAY
    await moveSession(testEnv(), 'umbra-s7', { startsAt: at, endsAt: at + HOUR })
    expect(posts.find(post => post.includes('Moved.'))).toContain(`~~<t:${WED + 14 * DAY}:F>~~`)
    await told()
    const off = posts.filter(post => post.includes('off'))
    expect(off.some(post => post.includes(`<t:${WED}:`))).toBe(true)
    expect(off.some(post => post.includes(`<t:${WED + 7 * DAY}:`))).toBe(true)
  })

  it('keeps the length its GM gave one of them', async () => {
    const [first] = await sessions()
    const { startsAt, endsAt } = first!
    const long = endsAt + 2 * HOUR
    const changed = await changeSession(
      testEnv(),
      'umbra-s5',
      { seen: { startsAt, endsAt }, startsAt, endsAt: long },
      'gm-1' as PersonId
    )
    expect(changed).toBe('changed')
    expect((await thursdays('move')).status).toBe(200)
    const lengths = (await sessions()).map(row => row.endsAt - row.startsAt)
    expect(lengths[0]).toBe(long - startsAt)
    expect(lengths[1]).toBe(endsAt - startsAt)
  })

  it('still says one is back on, when it moves before that goes out', async () => {
    await cancelSession(testEnv(), 'umbra-s6')
    expect(await restoreSession(testEnv(), 'umbra-s6', 'gm-1' as PersonId)).toBe('restored')
    await thursdays('move')
    // Moved again, and back to the day it had, it is news all the same.
    await thursdays('move', WED)
    const heard = await told()
    expect(heard).toHaveLength(1)
    expect(heard[0]).toContain(`Session 6: back on, <t:${WED + 7 * DAY}:F>`)
    expect(heard[0]).not.toContain('Session 5')
  })

  it('moves one that was moved by hand and put back', async () => {
    const at = WED + 7 * DAY
    await moveSession(testEnv(), 'umbra-s6', {
      startsAt: at + 2 * DAY,
      endsAt: at + 2 * DAY + HOUR
    })
    await moveSession(testEnv(), 'umbra-s6', { startsAt: at, endsAt: at + HOUR })
    expect((await thursdays('move')).status).toBe(200)
    // And again, by hand off its new day this time.
    const thursday = at + DAY
    await moveSession(testEnv(), 'umbra-s6', {
      startsAt: thursday + DAY,
      endsAt: thursday + 2 * DAY
    })
    await thursdays('move', WED + 3 * DAY)
    expect((await days()).slice(0, 3)).toEqual([
      [5, 3],
      [6, 9],
      [7, 17]
    ])
  })

  it('makes every week once it goes from every other week, one called off or not', async () => {
    await edit({ recurrenceAnchor: WED, intervalWeeks: 2, sessionsMade: 'move' })
    expect((await days()).map(([, day]) => day)).toEqual([0, 14, 28, 42])
    await cancelSession(testEnv(), 'umbra-s7')
    expect(
      (await edit({ recurrenceAnchor: WED, intervalWeeks: 1, sessionsMade: 'move' })).status
    ).toBe(200)
    await setSetting(env, SETTING_KEYS.horizonSessions, 6, FIRST_CIRCLE_ID)
    await make()
    expect(await days()).toEqual([
      [5, 0],
      [6, 7],
      [8, 21],
      [9, 28],
      [10, 35]
    ])
  })

  it('takes the number it has, sent along unchanged', async () => {
    const body = { recurrenceAnchor: WED + DAY, intervalWeeks: 1, sessionsMade: 'move' }
    expect((await edit({ ...body, firstSessionNumber: 1 })).status).toBe(200)
    expect((await days())[0]).toEqual([5, 1])
  })

  it('refuses to move them when one is made meanwhile, and makes none of the old day after', async () => {
    const { regularMove, regularSessions } = await import('../src/campaigns/regular-move.ts')
    const campaign = (await db(env).select().from(schema.campaigns).get())!
    const { made, seen } = await regularSessions(env, 'umbra', NOW)
    const moves = made.map(session => ({ session, startsAt: session.startsAt + DAY }))
    const batch = await regularMove(env, campaign, { moves, seen: seen - 1 }, HOUR, NOW)
    await expect(db(env).batch(batch as never)).rejects.toThrow()
    const left = await regularMove(env, campaign, { moves: [], seen: seen - 1 }, HOUR, NOW)
    await expect(db(env).batch(left as never)).rejects.toThrow()
    expect((await days())[0]).toEqual([5, 0])
  })

  it('refuses to move them when what was still to say has gone out meanwhile', async () => {
    await thursdays('move')
    const { regularMove, regularSessions } = await import('../src/campaigns/regular-move.ts')
    const campaign = (await db(env).select().from(schema.campaigns).get())!
    const { made, seen } = await regularSessions(env, 'umbra', NOW)
    const moves = made.map(session => ({ session, startsAt: session.startsAt + DAY }))
    const batch = await regularMove(env, campaign, { moves, seen }, HOUR, NOW)
    expect(await told()).toHaveLength(1)
    await expect(db(env).batch(batch as never)).rejects.toThrow()
    expect((await days())[0]).toEqual([5, 1])
  })

  it('takes the number its sessions already have along with the day they are on', async () => {
    const same = { recurrenceAnchor: WED, intervalWeeks: 1 }
    expect((await edit({ ...same, firstSessionNumber: 6 })).status).toBe(400)
    expect((await edit({ ...same, firstSessionNumber: 5 })).status).toBe(200)
    expect((await days())[0]).toEqual([5, 0])
  })

  it('says it is put back, when the first word of it may have gone out', async () => {
    await thursdays('move')
    await db(env)
      .update(schema.jobs)
      .set({ attempts: 1 })
      .where(eq(schema.jobs.kind, 'campaign.regular-moved'))
    await thursdays('move', WED)
    const heard = await told()
    expect(heard).toHaveLength(1)
    expect(heard[0]).toContain(`Session 5: <t:${WED}:F>`)
  })

  it('changes nothing when another session is on at one of the new times', async () => {
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 'special',
        kind: 'campaign_session',
        campaignId: 'umbra',
        title: 'Halloween',
        startsAt: WED + 8 * DAY + HOUR,
        endsAt: WED + 8 * DAY + 2 * HOUR
      })
    const res = await thursdays('move')
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('Halloween is already on')
    expect((await days())[0]).toEqual([5, 0])
    expect(await told()).toEqual([])
  })

  it('takes no new number along with a new day', async () => {
    const res = await edit({
      recurrenceAnchor: WED + DAY,
      intervalWeeks: 1,
      firstSessionNumber: 9,
      sessionsMade: 'move'
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('keep their numbers')
  })
})

describe('leaving the sessions already made', () => {
  it('starts the new day after the last of them, with no hole and no double week', async () => {
    const res = await thursdays()
    expect(await res.json()).toMatchObject({
      cadence: { anchor: WED + 29 * DAY },
      firstSessionNumber: 9
    })
    await make()
    expect((await days()).slice(0, 6)).toEqual([
      [5, 0],
      [6, 7],
      [7, 14],
      [8, 21],
      [9, 29],
      [10, 36]
    ])
    expect(await told()).toEqual([])
  })
})

describe('news still waiting when the day moves', () => {
  const later = async (id: string, by: number) => {
    const { startsAt, endsAt } = (await sessions()).find(row => row.id === id)!
    return changeSession(
      testEnv(),
      id,
      { seen: { startsAt, endsAt }, startsAt, endsAt: endsAt + by },
      'gm-1' as PersonId
    )
  }

  it('is told in the one message, new hours and all', async () => {
    expect(await later('umbra-s5', HOUR)).toBe('changed')
    await thursdays('move')
    const [heard, ...more] = await told()
    expect(more).toEqual([])
    expect(
      posts.filter(post => post.includes('closing time') || post.includes('it is now'))
    ).toEqual([])
    expect(heard).toContain(`<t:${WED + DAY}:F> to <t:`)
    expect(heard?.match(/ to <t:/g)).toHaveLength(1)
  })

  it('isn’t undone by a date poll whose notice is tried again', async () => {
    const poll = mintId()
    await db(env).insert(schema.datePolls).values({
      id: poll,
      targetSessionId: 'umbra-s6',
      campaignId: 'umbra',
      discordChannelId: 'chan-1',
      openedBy: 'gm-1',
      winRule: 'organiser_picks',
      status: 'closed'
    })
    const { startsAt, endsAt } = (await sessions()).find(row => row.id === 'umbra-s6')!
    await db(env)
      .insert(schema.pollDates)
      .values({ id: mintId(), pollId: poll, startsAt, endsAt, outcome: 'won' })
    const id = `poll.apply:${poll}`
    const { APPLY_JOB } = await import('../src/polls/apply-job.ts')
    await db(env)
      .insert(schema.jobs)
      .values({
        id: id.replace('poll.apply', APPLY_JOB),
        kind: APPLY_JOB,
        payload: { pollId: poll },
        idempotencyKey: id,
        runAt: 0
      })
    expect((await thursdays('move')).status).toBe(200)
    const jobs = await db(env)
      .select()
      .from(schema.jobs)
      .where(eq(schema.jobs.kind, APPLY_JOB))
      .all()
    expect(jobs.map(job => job.state)).toEqual(['cancelled'])
  })

  it('names the day it knew while the last word is being sent', async () => {
    await thursdays('move')
    await db(env)
      .update(schema.jobs)
      .set({ state: 'claimed', claimedUntil: NOW + HOUR })
      .where(eq(schema.jobs.kind, 'campaign.regular-moved'))
    await thursdays('move', WED + 2 * DAY)
    expect((await told()).join()).toContain(`Session 5: ~~<t:${WED}:f>~~`)
  })

  it('hears of the day when a call-off nobody heard is taken back', async () => {
    await thursdays('move')
    await cancelSession(testEnv(), 'umbra-s5', null, { noticeLater: true })
    await db(env)
      .update(schema.jobs)
      .set({ runAt: NOW + 9 * DAY })
      .where(eq(schema.jobs.kind, 'session.cancelled-notice'))
    expect((await told()).join()).not.toContain('Session 5')
    expect(await restoreSession(testEnv(), 'umbra-s5', 'gm-1' as PersonId)).toBe('restored')
    expect((await told()).join()).toContain(`Session 5: ~~<t:${WED}:f>~~ → <t:${WED + DAY}:F>`)
  })

  it('posts a day again that a session had before its regular day moved', async () => {
    const wednesday = WED + 7 * DAY
    const drag = (at: number) =>
      moveSession(testEnv(), 'umbra-s6', { startsAt: at, endsAt: at + HOUR })
    await drag(wednesday + 2 * DAY)
    await drag(wednesday)
    await thursdays('move')
    await told()
    posts = []
    await drag(wednesday)
    expect(posts.join()).toContain('Moved.')
  })

  it('is posted once, though the first session it names is called off before a retry', async () => {
    await thursdays('move')
    await told()
    await db(env)
      .update(schema.sessions)
      .set({ state: 'CANCELLED' })
      .where(eq(schema.sessions.id, 'umbra-s5'))
    await db(env)
      .update(schema.jobs)
      .set({ state: 'pending', runAt: 0 })
      .where(eq(schema.jobs.kind, 'campaign.regular-moved'))
    expect(await told()).toHaveLength(1)
  })

  it('names the last day it heard, not the one before a move still to be told', async () => {
    await thursdays('move')
    const at = WED + 10 * DAY
    await moveSession(testEnv(), 'umbra-s6', { startsAt: at, endsAt: at + HOUR })
    posts = []
    await moveSession(testEnv(), 'umbra-s6', { startsAt: at + DAY, endsAt: at + DAY + HOUR })
    expect(posts.join()).toContain(`~~<t:${at}:F>~~`)
  })

  it('names the day it knew when one is moved with the rest, alone, then called off', async () => {
    await thursdays('move')
    const { startsAt, endsAt } = (await sessions())[0]!
    const on = { startsAt: startsAt + DAY, endsAt: endsAt + DAY }
    await changeSession(
      testEnv(),
      'umbra-s5',
      { seen: { startsAt, endsAt }, ...on },
      'gm-1' as PersonId
    )
    posts = []
    await cancelSession(testEnv(), 'umbra-s5')
    expect(posts.join()).toContain(`<t:${WED}:`)
  })

  it('keeps its new place for whoever puts it back on, and is one message with a new place', async () => {
    const { startsAt, endsAt } = (await sessions())[0]!
    const times = { seen: { startsAt, endsAt }, startsAt, endsAt }
    const place = { location: 'The Loft' }
    await changeSession(testEnv(), 'umbra-s5', { ...times, place }, 'gm-1' as PersonId)
    await thursdays('move')
    await cancelSession(testEnv(), 'umbra-s5', null, { noticeLater: true })
    await db(env)
      .update(schema.jobs)
      .set({ runAt: NOW + 9 * DAY })
      .where(eq(schema.jobs.kind, 'session.cancelled-notice'))
    await told()
    posts = []
    await restoreSession(testEnv(), 'umbra-s5', 'gm-1' as PersonId)
    expect((await told()).join()).toContain('The Loft')
  })

  it('isn’t posted again when only its email was still to go', async () => {
    await thursdays('move')
    const posted = {
      sessionId: 'umbra-s5',
      was: WED,
      startsAt: WED + DAY,
      cleared: false,
      posted: true
    }
    await db(env)
      .update(schema.jobs)
      .set({ payload: { campaignId: 'umbra', moves: [posted] } })
      .where(eq(schema.jobs.kind, 'campaign.regular-moved'))
    await thursdays('move-after-next', WED + 2 * DAY)
    const heard = (await told()).join()
    expect(heard).toContain('Session 6')
    expect(heard).not.toContain('Session 5')
  })

  it('takes no "out" about the old day for one about the new', async () => {
    await thursdays('move')
    const lock = env.SESSION_LOCK.get(env.SESSION_LOCK.idFromName('umbra-s5'))
    const actor = { person: 'p-1' as PersonId }
    const out = { sessionId: 'umbra-s5', actor, intent: 'out' as const }
    await lock.setIntent({ ...out, heldAt: WED })
    expect((await sessions())[0]?.state).toBe('SCHEDULED')
    await lock.setIntent({ ...out, heldAt: WED + DAY })
    expect((await sessions())[0]?.state).toBe('JEOPARDY')
  })

  it('is news in each player’s Inbox, and not in the one of who moved them', async () => {
    await thursdays('move')
    const news = async (who: string) => {
      const res = await api('GET', '/me/inbox', await as(who))
      const { items } = (await res.json()) as { items: { kind: string; from?: number }[] }
      return items.filter(({ kind }) => kind === 'news').map(({ from }) => from)
    }
    expect(await news('p-1')).toEqual([0, 7, 14, 21].map(day => WED + day * DAY))
    expect(await news('gm-1')).toEqual([])
  })

  it('says all it hadn’t when one is moved again in a calendar', async () => {
    await addAnswer('umbra-s6', 'p-1', 'out')
    await thursdays('move')
    const at = WED + 10 * DAY
    await moveSession(testEnv(), 'umbra-s6', { startsAt: at, endsAt: at + HOUR })
    const [moved] = posts.filter(post => post.includes('Moved.'))
    expect(moved).toContain(`<t:${WED + 7 * DAY}:F>`)
    expect(moved).toContain('doesn’t count anymore')
  })

  it('goes no further than a year', async () => {
    const res = await thursdays('move', WED + 53 * 7 * DAY)
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('more than a year')
  })

  it('goes past a year with later ones, when it plays every few months', async () => {
    const body = { recurrenceAnchor: WED + DAY, intervalWeeks: 20, sessionsMade: 'move' }
    expect((await edit(body)).status).toBe(200)
    expect((await days()).at(-1)).toEqual([8, 1 + 3 * 140])
  })
})

describe('a week that is off, or somebody else’s', () => {
  it('stays off when it was the last one, and they are left', async () => {
    await cancelSession(testEnv(), 'umbra-s8')
    await thursdays()
    await make()
    expect((await days()).slice(2, 5)).toEqual([
      [7, 14],
      [9, 29],
      [10, 36]
    ])
  })

  it('starts the week after one put off for months and then called off', async () => {
    const at = WED + 90 * DAY
    await moveSession(testEnv(), 'umbra-s8', { startsAt: at, endsAt: at + HOUR })
    await cancelSession(testEnv(), 'umbra-s8')
    await thursdays()
    await make()
    expect((await days()).slice(3, 5)).toEqual([
      [9, 29],
      [10, 36]
    ])
  })

  it('has one session, moved by hand before and after the regular day and numbered anew', async () => {
    const off = (day: number) =>
      moveSession(testEnv(), 'umbra-s6', {
        startsAt: WED + day * DAY,
        endsAt: WED + day * DAY + HOUR
      })
    await off(9)
    await thursdays('move')
    await off(12)
    await edit({ firstSessionNumber: 20 })
    await make()
    expect((await days()).map(([, day]) => day)).not.toContain(8)
  })

  it('names a long one that is still on where another would go', async () => {
    const at = WED + DAY - 9 * HOUR
    await moveSession(testEnv(), 'umbra-s8', { startsAt: at, endsAt: at + 12 * HOUR })
    const res = await thursdays('move')
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('Session 8 is already on')
  })

  it('stays off when they all are, whatever day comes next', async () => {
    for (const n of [5, 6, 7, 8]) await cancelSession(testEnv(), `umbra-s${n}`)
    await thursdays(undefined, WED - 27 * DAY)
    await make()
    expect((await days())[0]).toEqual([9, 29])
  })

  it('keeps counting from long ago when only a session added by hand is ahead', async () => {
    await db(env).delete(schema.sessions)
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 'by-hand',
        kind: 'campaign_session',
        campaignId: 'umbra',
        number: 1,
        startsAt: WED,
        endsAt: WED + HOUR
      })
    const res = await thursdays(undefined, WED - 27 * DAY)
    expect(await res.json()).toMatchObject({
      cadence: { anchor: WED + 8 * DAY },
      firstSessionNumber: 6
    })
  })

  it('stays off when the numbers change after the day has', async () => {
    await cancelSession(testEnv(), 'umbra-s6')
    await thursdays('move')
    expect((await edit({ firstSessionNumber: 20 })).status).toBe(200)
    await make()
    expect((await days()).slice(0, 3)).toEqual([
      [5, 1],
      [7, 15],
      [8, 22]
    ])
  })

  it('keeps its week from a second session once the named one has been played', async () => {
    await db(env)
      .update(schema.sessions)
      .set({ number: null, title: 'Halloween' })
      .where(eq(schema.sessions.id, 'umbra-s6'))
    await thursdays('move')
    const held = await heldTimes(env, 'umbra', new Date((WED + 7 * DAY + 10 * HOUR) * 1000))
    const evening = WED + 8 * DAY
    expect(isHeld(held, { startsAt: evening, endsAt: evening + HOUR })).toBe(true)
  })

  it('doesn’t wait for one put off for months', async () => {
    const at = WED + 90 * DAY
    await moveSession(testEnv(), 'umbra-s8', { startsAt: at, endsAt: at + HOUR })
    expect(await (await thursdays()).json()).toMatchObject({
      cadence: { anchor: WED + 29 * DAY },
      firstSessionNumber: 9
    })
  })

  it('has no second session beside a named one in its place', async () => {
    await db(env)
      .update(schema.sessions)
      .set({ number: null, title: 'Halloween' })
      .where(eq(schema.sessions.id, 'umbra-s6'))
    expect((await thursdays('move')).status).toBe(200)
    await make()
    expect((await days()).slice(0, 4)).toEqual([
      [5, 1],
      [null, 7],
      [7, 15],
      [8, 22]
    ])
  })

  it('says who is out no longer counts, once one moved and called off is back on', async () => {
    await addAnswer('umbra-s6', 'p-1', 'out')
    await thursdays('move')
    await cancelSession(testEnv(), 'umbra-s6', null, { noticeLater: true })
    await told()
    posts = []
    expect(await restoreSession(testEnv(), 'umbra-s6', 'gm-1' as PersonId)).toBe('restored')
    await drainJobs(testEnv())
    expect(posts.some(post => post.includes('back on') && !post.includes('still stand'))).toBe(true)
  })

  it('knows the day the table knew when a move is tried again', async () => {
    await thursdays('move')
    const at = WED + 10 * DAY
    const when = { startsAt: at, endsAt: at + HOUR }
    const works = globalThis.fetch
    globalThis.fetch = (async () => new Response('no', { status: 500 })) as typeof fetch
    await moveSession(testEnv(), 'umbra-s6', when, WED + 8 * DAY).catch(() => undefined)
    globalThis.fetch = works
    await told()
    posts = []
    await moveSession(testEnv(), 'umbra-s6', when, WED + 8 * DAY)
    expect(posts.join()).toContain(`~~<t:${WED + 7 * DAY}:F>~~`)
  })
})

describe('the arithmetic', () => {
  const made = [5, 6, 7].map((number, i) => ({ number, startsAt: WED + i * 7 * DAY }))
  const slot = (anchor: number, moving: Moving, over: object = {}) =>
    newSlot(
      { made, others: [{ number: 4, startsAt: WED - 7 * DAY }], off: [], highest: 7, byHand: [] },
      { anchor, intervalWeeks: 1, timezone: 'UTC', now: NOW, moving, ...over }
    )
  const to = ({ moves }: ReturnType<typeof slot>) =>
    moves.map(({ startsAt }) => (startsAt - WED) / DAY)

  it('moves nothing when the same day is only counted from elsewhere', () => {
    expect(slot(WED - 14 * DAY, 'all')).toMatchObject({
      anchor: WED - 14 * DAY,
      firstSessionNumber: 3,
      moves: []
    })
    // Too long ago to count back to: from the next one.
    expect(slot(WED - 700 * DAY, 'all')).toMatchObject({
      anchor: WED,
      firstSessionNumber: 5,
      moves: []
    })
  })

  it('keeps the hour its GM picked when the first evening is one the clocks skip', () => {
    const at = (iso: string) => Date.parse(iso) / 1000
    // Sundays at 2:30 in New York; on March 14 there is no 2:30.
    const slot = newSlot(
      {
        made: [5, 6].map(number => ({
          number,
          startsAt: at(`2027-03-${number * 7 - 22}T00:00:00Z`)
        })),
        others: [],
        off: [],
        highest: 6,
        byHand: []
      },
      {
        anchor: at('2027-03-07T07:30:00Z'),
        intervalWeeks: 1,
        timezone: 'America/New_York',
        now: at('2027-03-10T12:00:00Z'),
        moving: 'all'
      }
    )
    expect(slot).toMatchObject({ anchor: at('2027-03-07T07:30:00Z'), firstSessionNumber: 4 })
    expect(slot.moves.map(({ startsAt }) => startsAt)).toEqual([
      at('2027-03-14T07:30:00Z'),
      at('2027-03-21T06:30:00Z')
    ])
  })

  it('starts when its GM says, a week sooner on the same day', () => {
    const later = made.map(one => ({ ...one, startsAt: one.startsAt + 14 * DAY }))
    const sooner = newSlot(
      { made: later, others: [], off: [], highest: 7, byHand: [] },
      { anchor: WED + 7 * DAY, intervalWeeks: 1, timezone: 'UTC', now: NOW, moving: 'all' }
    )
    expect(to(sooner)).toEqual([7, 14, 21])
    expect(sooner.firstSessionNumber).toBe(5)
  })

  it('starts when its GM says, two weeks later on the same day', () => {
    expect(to(slot(WED + 14 * DAY, 'all'))).toEqual([14, 21, 28])
  })

  it('goes every other week from one day to another', () => {
    expect(to(slot(WED + DAY, 'all', { intervalWeeks: 2 }))).toEqual([1, 15, 29])
  })

  it('leaves no week empty for a number given by hand', () => {
    const some = [5, 6, 8].map((number, i) => ({ number, startsAt: WED + i * 7 * DAY }))
    const over = { made: some, others: [], off: [], highest: 8, byHand: [7] }
    const by = { intervalWeeks: 1, timezone: 'UTC', now: NOW, moving: 'all' as const }
    expect(newSlot(over, { ...by, anchor: WED - 7 * DAY })).toMatchObject({
      anchor: WED - 7 * DAY,
      firstSessionNumber: 5,
      moves: []
    })
    const moved = newSlot(over, { ...by, anchor: WED + DAY })
    expect(to(moved)).toEqual([1, 8, 15])
    // The next evening, three on, is number 9.
    expect(moved.firstSessionNumber + 3).toBe(9)
  })

  it.each([
    { numbers: [7, 8, 48, 49], next: 50 },
    { numbers: [48, 49, 10, 11], next: 12 },
    { numbers: [10, 11, 1, 2], next: 3 }
  ])('keeps a week between sessions numbered anew: $numbers', ({ numbers, next }) => {
    const some = numbers.map((number, i) => ({ number, startsAt: WED + i * 7 * DAY }))
    const moved = newSlot(
      { made: some, others: [], off: [], highest: Math.max(...numbers), byHand: [] },
      { anchor: WED + DAY, intervalWeeks: 1, timezone: 'UTC', now: NOW, moving: 'all' }
    )
    expect(to(moved)).toEqual([1, 8, 15, 22])
    // The evening after them has the number after the last.
    const evenings = (WED + 29 * DAY - moved.anchor) / (7 * DAY)
    expect(moved.firstSessionNumber + evenings).toBe(next)
    expect(moved.firstSessionNumber).toBeGreaterThanOrEqual(0)
  })

  it.each([
    ['none', 18],
    ['rest', 4]
  ] as const)('starts a week after those that stay, numbered lower or not: %s', (moving, day) => {
    const some = [21, 5, 6].map((number, i) => ({ number, startsAt: WED + i * 7 * DAY }))
    const { first } = newSlot(
      { made: some, others: [], off: [], highest: 21, byHand: [] },
      { anchor: WED + 4 * DAY, intervalWeeks: 1, timezone: 'UTC', now: NOW, moving }
    )
    expect((first - WED) / DAY).toBe(day)
  })

  it('starts after the last regular one, not one added by hand months off', () => {
    const some = [5, 6].map((number, i) => ({ number, startsAt: WED + i * 7 * DAY }))
    const others = [{ number: 7, startsAt: WED + 90 * DAY }]
    const left = newSlot(
      { made: some, others, off: [], highest: 7, byHand: [7] },
      { anchor: WED + DAY, intervalWeeks: 1, timezone: 'UTC', now: NOW, moving: 'none' }
    )
    expect([left.firstSessionNumber, (left.first - WED) / DAY]).toEqual([8, 15])
  })

  it('keeps each in its own week when only the hour changes and the next is off', () => {
    const some = [6, 7].map((number, i) => ({ number, startsAt: WED + (i + 1) * 7 * DAY }))
    const off = [{ number: 5, startsAt: WED }]
    const others = [{ number: 4, startsAt: WED - 7 * DAY }]
    const hour = newSlot(
      { made: some, others, off, highest: 7, byHand: [] },
      { anchor: WED - 28 * DAY + HOUR, intervalWeeks: 1, timezone: 'UTC', now: NOW, moving: 'all' }
    )
    expect(hour.moves.map(({ startsAt }) => startsAt - WED)).toEqual([
      7 * DAY + HOUR,
      14 * DAY + HOUR
    ])
  })

  it('leaves a week off when the new start falls in it', () => {
    const some = [6, 7].map((number, i) => ({ number, startsAt: WED + (i + 1) * 7 * DAY }))
    const off = [{ number: 5, startsAt: WED }]
    const by = { anchor: WED + DAY, intervalWeeks: 1, timezone: 'UTC', now: NOW }
    const over = { made: some, others: [], off, highest: 7, byHand: [] }
    expect(to(newSlot(over, { ...by, moving: 'all' }))).toEqual([8, 15])
  })

  it('isn’t held up by one put off until after them', () => {
    const others = [{ number: 5, startsAt: WED + 40 * DAY }]
    const some = [6, 7].map((number, i) => ({ number, startsAt: WED + (i + 1) * 7 * DAY }))
    const by = { anchor: WED - 27 * DAY, intervalWeeks: 1, timezone: 'UTC', now: NOW }
    const over = { made: some, others, off: [], highest: 7, byHand: [] }
    expect(to(newSlot(over, { ...by, moving: 'all' }))).toEqual([8, 15])
    expect(newSlot(over, { ...by, moving: 'none' }).anchor).toBe(WED + 22 * DAY)
  })

  it('plays two weeks apart from the last one played, a clock change or not', () => {
    const others = [{ number: 4, startsAt: NOW - HOUR }]
    for (const shift of [0, HOUR]) {
      const next = NOW + 7 * DAY - HOUR - shift
      const { anchor } = newSlot(
        { made: [{ number: 5, startsAt: next }], others, off: [], highest: 5, byHand: [] },
        { anchor: next - 14 * DAY, intervalWeeks: 2, timezone: 'UTC', now: NOW, moving: 'all' }
      )
      expect(anchor).toBe(next - 14 * DAY)
      const later = newSlot(
        { made: [{ number: 5, startsAt: next + DAY }], others, off: [], highest: 5, byHand: [] },
        { anchor: next - 14 * DAY, intervalWeeks: 2, timezone: 'UTC', now: NOW, moving: 'all' }
      )
      expect(later.anchor).toBe(next)
    }
  })

  it('is never the evening after the last one played', () => {
    const others = [{ number: 4, startsAt: NOW - HOUR }]
    const tonight = NOW + HOUR
    const past = newSlot(
      {
        made: [{ number: 5, startsAt: NOW + 7 * DAY - HOUR }],
        others,
        off: [],
        highest: 5,
        byHand: []
      },
      { anchor: tonight - 21 * DAY, intervalWeeks: 1, timezone: 'UTC', now: NOW, moving: 'all' }
    )
    expect(past.anchor).toBe(tonight + 7 * DAY)
  })
})
