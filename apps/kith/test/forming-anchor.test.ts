import { env } from 'cloudflare:test'
import { asc, eq, sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { mintId } from '../src/db/ids.ts'
import { createApp } from '../src/http/app.ts'
import { encodeCustomId } from '../src/discord/custom-id.ts'
import { applyOutcomes } from '../src/polls/canonise.ts'
import { fakeDiscord } from './discord.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addPerson } from './rows.ts'

/**
 * A winning date that is an anchor rather than a day. Which branch a poll takes
 * is decided by the campaign's state and nothing else, and it cannot take both.
 */
const discord = await fakeDiscord()
const app = createApp()
const POLL = 'pollid123456'
const ANCHOR = Math.floor(Date.now() / 86_400_000 + 7) * 86_400 + 19 * 3600

let dates: string[] = []

const campaign = (state: 'FORMING' | 'RUNNING') =>
  addCampaign('new-thing', {
    name: 'A New Thing',
    state,
    discordChannelId: 'chan-1',
    intervalWeeks: 2
  })

async function poll(over: Partial<typeof schema.datePolls.$inferInsert> = {}) {
  await addPerson('opener')
  await db(env)
    .insert(schema.games)
    .values({ id: 'blades', name: 'Blades in the Dark', minPlayers: 3, maxPlayers: 6 })
    .onConflictDoNothing()
  await db(env)
    .insert(schema.datePolls)
    .values({
      id: POLL,
      campaignId: 'new-thing',
      gameId: 'blades',
      gameDayKind: 'single',
      discordChannelId: 'chan-1',
      openedBy: 'opener',
      winRule: 'organiser_picks',
      ...over
    })

  dates = []
  for (const offset of [0, 7 * 86_400]) {
    const id = mintId()
    await db(env)
      .insert(schema.pollDates)
      .values({ id, pollId: POLL, startsAt: ANCHOR + offset, endsAt: ANCHOR + offset + 4 * 3600 })
    dates.push(id)
  }
}

const click = (arg: string, values?: string[]) =>
  discord.press(encodeCustomId({ action: 'poll', arg, target: POLL }), {
    user: { id: 'opener' },
    values
  })

async function canoniseWith(...pollDateIds: string[]) {
  await app.fetch(await click('canon'), discord.env(env))
  await app.fetch(await click('pick', pollDateIds), discord.env(env))
  await app.fetch(await click('apply'), discord.env(env))
}

function campaignRow() {
  return db(env).select().from(schema.campaigns).where(eq(schema.campaigns.id, 'new-thing')).get()
}

function pollRow() {
  return db(env).select().from(schema.datePolls).where(eq(schema.datePolls.id, POLL)).get()
}

function days() {
  return db(env).select().from(schema.gameDays).all()
}

beforeEach(async () => {
  globalThis.fetch = (async () =>
    Response.json({ id: 'msg-1', channel_id: 'chan-1' })) as typeof fetch

  for (const table of [
    'publications',
    'poll_responses',
    'poll_dates',
    'date_polls',
    'game_days',
    'campaign_members',
    'jobs',
    'sessions',
    'campaigns',
    'games',
    'users',
    'settings',
    'circle_settings'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.schedulingChannelId, 'chan-scheduling', FIRST_CIRCLE_ID)
})

describe("a forming campaign's poll", () => {
  it('sets the anchor and mints no day', async () => {
    await campaign('FORMING')
    await poll()

    await canoniseWith(dates[0]!)

    expect(await campaignRow()).toMatchObject({ recurrenceAnchor: ANCHOR })
    // A campaign that has not started needs a slot, not a Saturday.
    expect(await days()).toEqual([])
    expect(await pollRow()).toMatchObject({ status: 'closed' })
  })

  it('starts the campaign, with the sessions the anchor implies', async () => {
    await campaign('FORMING')
    await poll()
    await setSetting(env, SETTING_KEYS.horizonSessions, 2, FIRST_CIRCLE_ID)
    await canoniseWith(dates[0]!)

    expect(await campaignRow()).toMatchObject({ state: 'RUNNING' })

    const sessions = await db(env)
      .select()
      .from(schema.sessions)
      .orderBy(asc(schema.sessions.startsAt))
      .all()

    // Nobody entered a date. The anchor plus the interval is the whole schedule.
    expect(sessions).toHaveLength(2)
    expect(sessions[1]!.startsAt - sessions[0]!.startsAt).toBe(14 * 86_400)
  })

  it('keeps the hours people voted on, when they aren’t the usual ones', async () => {
    await campaign('FORMING')
    await poll()
    await db(env)
      .update(schema.pollDates)
      .set({ endsAt: sql`${schema.pollDates.startsAt} + 9000` })
    await canoniseWith(dates[0]!)
    expect(await campaignRow()).toMatchObject({ durationMinutes: 150 })
  })

  it('refuses two dates and leaves the poll open', async () => {
    await campaign('FORMING')
    await poll()

    await canoniseWith(dates[0]!, dates[1]!)

    // An anchor is a single date by definition. A tie goes back to the organiser
    // rather than the code silently taking the first.
    expect(await campaignRow()).toMatchObject({ recurrenceAnchor: null })
    expect(await pollRow()).toMatchObject({ status: 'open' })
    expect(await days()).toEqual([])
  })

  it('takes an anchor that is already in the past', async () => {
    await campaign('FORMING')
    await addPerson('opener')
    await db(env).insert(schema.datePolls).values({
      id: POLL,
      campaignId: 'new-thing',
      gameId: null,
      discordChannelId: 'chan-1',
      openedBy: 'opener',
      winRule: 'organiser_picks'
    })
    const past = Date.parse('2024-01-06T19:00:00Z') / 1000
    const id = mintId()
    await db(env)
      .insert(schema.pollDates)
      .values({ id, pollId: POLL, startsAt: past, endsAt: past + 4 * 3600 })

    await applyOutcomes(env, POLL, [id])

    // Phase 2's recurrence is an anchor plus an interval: the anchor is where
    // the count starts, not when the next session is.
    expect(await campaignRow()).toMatchObject({ recurrenceAnchor: past })
  })
})

describe('a campaign with no regular time, settled from its post', () => {
  const HOUR = 3600
  const soon = Math.floor(Date.now() / 1000) + 5 * 86_400

  /** One evening that has gone, and one still to come. */
  async function gone() {
    await campaign('FORMING')
    await db(env).update(schema.campaigns).set({ intervalWeeks: null })
    await poll({ winRule: 'best_available' })
    for (const [i, startsAt] of [soon - 6 * 86_400, soon].entries())
      await db(env)
        .update(schema.pollDates)
        .set({ startsAt, endsAt: startsAt + 3 * HOUR })
        .where(eq(schema.pollDates.id, dates[i]!))
    await db(env)
      .insert(schema.pollResponses)
      .values(dates.map(pollDateId => ({ pollDateId, userId: 'opener', available: 1 })))
  }
  const said = async (arg: string, values?: string[]) =>
    (await app.fetch(await click(arg, values), discord.env(env))).text()

  it('offers only the evenings still to come', async () => {
    await gone()
    const view = await said('canon')
    expect(view).toContain(dates[1])
    expect(view).not.toContain(dates[0])
    await said('apply')
    expect(await db(env).select().from(schema.sessions).all()).toMatchObject([
      { title: 'Session 0', startsAt: soon }
    ])
    expect(await pollRow()).toMatchObject({ status: 'closed' })
  })

  it('says why when the evening went by while they chose', async () => {
    await gone()
    await said('canon')
    await said('pick', [dates[0]!])
    expect(await said('apply')).toContain('still to come')
    expect(await pollRow()).toMatchObject({ status: 'open' })
    expect(await db(env).select().from(schema.sessions).all()).toEqual([])
  })

  it('closes with none picked once every evening has gone by', async () => {
    await gone()
    await said('canon')
    await db(env)
      .update(schema.pollDates)
      .set({ startsAt: soon - 7 * 86_400 })
    expect(await said('pick', [dates[1]!])).toContain('Every date has gone by')
    await said('apply')
    expect(await pollRow()).toMatchObject({ status: 'closed' })
    expect(await db(env).select().from(schema.sessions).all()).toEqual([])
  })

  it('says it is closed when it was settled elsewhere, even with that evening gone', async () => {
    await gone()
    await said('canon')
    await applyOutcomes(env, POLL, [dates[1]!])
    await db(env)
      .update(schema.pollDates)
      .set({ startsAt: soon - 6 * 86_400 })
      .where(eq(schema.pollDates.id, dates[1]!))
    await db(env)
      .update(schema.pollDates)
      .set({ startsAt: soon, endsAt: soon + 3 * HOUR })
      .where(eq(schema.pollDates.id, dates[0]!))
    expect(await said('apply')).toContain('Closed.')
  })

  it('adds no session when the poll can’t be closed with it', async () => {
    await gone()
    await said('canon')
    await env.DB.prepare(
      "CREATE TRIGGER no_close BEFORE UPDATE ON date_polls BEGIN SELECT RAISE(ABORT, 'down'); END"
    ).run()
    try {
      await said('apply').catch(() => undefined)
    } finally {
      await env.DB.prepare('DROP TRIGGER no_close').run()
    }
    expect(await db(env).select().from(schema.sessions).all()).toEqual([])
    expect(await pollRow()).toMatchObject({ status: 'open' })
  })
})

describe('nothing else mints a day any more', () => {
  it("a running campaign's poll, because it already has its slot", async () => {
    await campaign('RUNNING')
    await poll()

    await canoniseWith(dates[0]!)

    expect(await campaignRow()).toMatchObject({ recurrenceAnchor: null })
    expect(await days()).toHaveLength(0)
  })

  it('a poll with no campaign at all', async () => {
    await poll({ campaignId: null })

    await canoniseWith(dates[0]!)

    expect(await days()).toHaveLength(0)
  })
})
