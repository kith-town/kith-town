import { env } from 'cloudflare:test'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextName } from '../src/campaigns/again.ts'
import { putMember, removeMember } from '../src/campaigns/roster-write.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { createApp } from '../src/http/app.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { mergePeople } from '../src/people-move.ts'
import type { DiscordId, PersonId } from '../src/people.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { exportUserData } from '../src/privacy/export.ts'
import { waitsIn } from '../src/api/v1/inbox-heading.ts'
import { waitingOn } from '../src/api/v1/waiting.ts'
import { KITH_ID } from '../src/sites/index.ts'
import { removeIfEmpty } from '../src/sites/gone.ts'
import { resetSettings } from './reset-settings.ts'
import { as, caller, isIn, NO_SITES, testEnv } from './helpers.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'

/**
 * Playing again with a concluded campaign's group: a new campaign, and an invite each of its
 * players answers for themselves. Nobody is in it before they say so.
 */
const app = createApp()
const bindings = () => testEnv(NO_SITES)
const api = caller({ env: bindings, base: '/api/v1' })
const GM = '1003'
const ADA = '1001'
const BO = '1002'
const ORGANIZER = '1009'
const OLD = 'ember'
let sent: string[] = []

interface Waits {
  items: { id: string; title: string; campaign: string | null; url: string }[]
}
const waits = async (who: string) =>
  ((await (await api('GET', '/me/waiting', await as(who))).json()) as Waits).items
const group = async (who = GM) => api('GET', `/campaigns/${OLD}/again`, await as(who))
const again = async (people: string[], name = 'Ember 2', who = GM) =>
  api('POST', `/campaigns/${OLD}/again`, await as(who), { name, people })
const made = async (people: string[]) => {
  const res = await again(people)
  expect(res.status).toBe(201)
  return ((await res.json()) as { id: string }).id
}
const answer = async (who: string, id: string, said: 'join' | 'decline') =>
  api('PUT', `/campaigns/${id}/invitation`, await as(who), { answer: said })
const invited = async (id: string) => {
  const res = await api('GET', `/campaigns/${id}/members`, await as(GM))
  const { invited } = (await res.json()) as {
    invited: { person: { id: string }; declined: boolean }[]
  }
  return invited.map(({ person, declined }) => [person.id, declined])
}

beforeEach(async () => {
  sent = []
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body ?? '{}')).content ?? '')
    return Response.json({ id: 'msg-1', channel_id: 'dm-1' })
  }) as typeof fetch
  for (const table of [
    'named_invites',
    'played_again',
    'unread_news',
    'session_logs',
    'publications',
    'attendance',
    'audit_log',
    'jobs',
    'signups',
    'sessions',
    'blocks',
    'site_links',
    'campaign_members',
    'campaigns',
    'users'
  ]) {
    await env.DB.exec(`DELETE FROM ${table}`)
  }
  await resetSettings()
  await addCampaign(OLD, {
    name: 'Ember',
    state: 'CONCLUDED',
    circleId: FIRST_CIRCLE_ID,
    capacity: 5,
    quorum: 3,
    maxSessions: 6,
    colour: 255,
    visibility: 'public',
    discordRoleId: 'role-1',
    timezone: 'Europe/Paris'
  })
  await addPerson(GM, 'Gia')
  await addPerson(ADA, 'Ada')
  await addPerson(BO, 'Bo')
  await addMember(OLD, GM, { role: 'gm' })
  await addMember(OLD, ADA, { joinedAt: 1 })
  await addMember(OLD, BO, { joinedAt: 2 })
})

describe('playing again', () => {
  it('numbers the next one', () => {
    expect(['Ember', 'Ember 2', 'Ember 9', '2099'].map(nextName)).toEqual([
      'Ember 2',
      'Ember 3',
      'Ember 10',
      '2099 2'
    ])
    expect(nextName('x'.repeat(100))).toHaveLength(100)
  })

  it('is offered to the GM of a concluded campaign alone', async () => {
    expect(await (await group()).json()).toMatchObject({
      name: 'Ember 2',
      people: [{ id: ADA }, { id: BO }],
      again: null
    })
    expect((await group(ADA)).status).toBe(404)
    await addPerson(ORGANIZER)
    expect((await group(ORGANIZER)).status).toBe(404)
    await db(env).update(schema.campaigns).set({ state: 'RUNNING' })
    expect((await group()).status).toBe(404)
    expect((await again([ADA])).status).toBe(404)
  })

  it('makes a forming campaign with its settings, never its role, and seats no player', async () => {
    const id = await made([ADA, BO, 'stranger'])
    const row = await db(env).query.campaigns.findFirst({ where: eq(schema.campaigns.id, id) })
    expect(row).toMatchObject({
      name: 'Ember 2',
      state: 'FORMING',
      capacity: 5,
      quorum: 3,
      maxSessions: 6,
      colour: 255,
      visibility: 'public',
      timezone: 'Europe/Paris',
      discordRoleId: null
    })
    expect(await isIn(id, ADA)).toBe(false)
    expect(await invited(id)).toEqual([
      [ADA, false],
      [BO, false]
    ])
  })

  it('pressed twice, makes one', async () => {
    const id = await made([ADA])
    expect(await made([ADA, BO])).toBe(id)
    expect(await invited(id)).toEqual([[ADA, false]])
    expect(await (await group()).json()).toMatchObject({ again: { id, name: 'Ember 2' } })
  })

  it('pressed twice at once, whatever each calls it, makes one', async () => {
    const both = await Promise.all([again([ADA], 'Ember 2'), again([BO], 'Ember Two')])
    expect(both.map(res => res.status)).toEqual([201, 201])
    const [one, two] = await Promise.all(both.map(async res => (await res.json()) as object))
    expect(one).toMatchObject(two!)
    expect(await db(env).select().from(schema.campaigns).all()).toHaveLength(2)
    expect(await env.DB.prepare('SELECT count(*) AS n FROM named_invites').first('n')).toBe(1)
  })

  it('offers it on the campaign to the GM who may, until they have', async () => {
    const says = async (who: string) =>
      ((await (await api('GET', `/campaigns/${OLD}`, await as(who))).json()) as { again?: true })
        .again
    expect([await says(GM), await says(ADA)]).toEqual([true, undefined])
    await made([])
    expect(await says(GM)).toBeUndefined()
  })

  it('a second GM may too, and the first is one they may invite', async () => {
    await addMember(OLD, ORGANIZER, { role: 'gm', joinedAt: Math.floor(Date.now() / 1000) + 9 })
    const theirs = (await (await group(ORGANIZER)).json()) as { people: { id: string }[] }
    expect(theirs.people.map(({ id }) => id).sort()).toEqual([ADA, BO, GM])
    const res = await again([GM], 'Ember 2', ORGANIZER)
    expect(res.status).toBe(201)
    expect(await waits(GM)).toMatchObject([{ campaign: 'Ember 2' }])
    // A GM of this one too, taking no player's seat.
    const { id } = (await res.json()) as { id: string }
    expect((await answer(GM, id, 'join')).status).toBe(200)
    const seat = await db(env).query.campaignMembers.findFirst({
      where: (row, { and, eq }) => and(eq(row.campaignId, id), eq(row.userId, GM as never))
    })
    expect(seat?.role).toBe('gm')
    const armed = (await db(env).select({ id: schema.jobs.id }).from(schema.jobs)).map(j => j.id)
    expect(armed).toContain(`campaign.place:${GM}:${id}`)
    expect(await waits(GM)).toEqual([])
    expect(await removeIfEmpty(env, id, ORGANIZER as PersonId, {})).toBe(false)
    // Each has their own, and hears nothing of the other's.
    expect(await (await group()).json()).toMatchObject({ again: null })
    expect((await again([], 'Ember Two')).status).toBe(201)
    expect(await (await group()).json()).toMatchObject({ again: { name: 'Ember Two' } })
  })

  it('whoever made it deletes their account: it still follows the old one', async () => {
    await addMember(OLD, ORGANIZER, { role: 'gm' })
    const id = ((await (await again([GM, ADA], 'Ember 2', ORGANIZER)).json()) as { id: string }).id
    await env.DB.prepare('DELETE FROM users WHERE person_id = ?').bind(ORGANIZER).run()
    await answer(ADA, id, 'join')
    expect((await answer(GM, id, 'join')).status).toBe(200)
    const seat = await db(env).query.campaignMembers.findFirst({
      where: (row, { and, eq }) => and(eq(row.campaignId, id), eq(row.userId, GM as never))
    })
    expect(seat?.role).toBe('gm')
    expect(await (await api('GET', `/campaigns/${id}`, await as(ADA))).json()).toMatchObject({
      follows: { id: OLD }
    })
  })

  it('whoever made it is gone: it waits for a second GM to answer, and ends if they decline', async () => {
    await addMember(OLD, ORGANIZER, { role: 'gm' })
    const id = ((await (await again([GM, ADA], 'Ember 2', ORGANIZER)).json()) as { id: string }).id
    await deleteUserData(env, ORGANIZER as PersonId)
    await drainJobs(bindings())
    expect(await waits(ADA)).toHaveLength(1)
    expect(await waits(GM)).toHaveLength(1)
    await answer(GM, id, 'decline')
    await drainJobs(bindings())
    expect(await waits(ADA)).toEqual([])
  })

  it('one person with two accounts, both of whom played again: each still follows the old one', async () => {
    await addMember(OLD, ORGANIZER, { role: 'gm' })
    await made([])
    const other = (await (await again([ADA], 'Ember Two', ORGANIZER)).json()) as { id: string }
    await mergePeople(env, ORGANIZER as PersonId, GM as PersonId, ORGANIZER as DiscordId)
    await answer(ADA, other.id, 'join')
    expect(await (await api('GET', `/campaigns/${other.id}`, await as(ADA))).json()).toMatchObject({
      follows: { id: OLD }
    })
  })

  it('invited as a player, joins as one, whatever they are made in the old one since', async () => {
    const id = await made([ADA])
    await putMember(env, OLD, { userId: ADA as PersonId, role: 'gm' }, GM as PersonId)
    expect((await answer(ADA, id, 'join')).status).toBe(200)
    const seat = await db(env).query.campaignMembers.findFirst({
      where: (row, { and, eq }) =>
        and(eq(row.campaignId, id), eq(row.userId, ADA as never), eq(row.role, 'gm'))
    })
    expect(seat).toBeUndefined()
  })

  it('added by hand and taken off again, their invite is gone', async () => {
    const id = await made([ADA])
    await putMember(env, id, { userId: ADA as PersonId }, GM as PersonId)
    await removeMember(env, id, ADA as PersonId, GM as PersonId)
    expect(await waits(ADA)).toEqual([])
    expect((await answer(ADA, id, 'join')).status).toBe(404)
  })

  it('in another circle, keeps the clock the old circle gave it', async () => {
    await db(env).update(schema.campaigns).set({ timezone: null })
    await setSetting(env, SETTING_KEYS.timezone, 'America/New_York', FIRST_CIRCLE_ID)
    await setSetting(env, SETTING_KEYS.dayOfHour, 7, FIRST_CIRCLE_ID)
    const id = await made([])
    const row = await db(env).query.campaigns.findFirst({ where: eq(schema.campaigns.id, id) })
    expect(row).toMatchObject({ timezone: 'America/New_York', dayOfHour: 7 })
  })

  it('a name in other letters has an address of its own', async () => {
    const res = await again([], 'Пепел 2')
    expect(((await res.json()) as { id: string }).id).toMatch(/^campaign-[a-z0-9]+$/)
  })

  it('nothing is counted for somebody who deactivated their account', async () => {
    await made([ADA])
    expect(await waits(ADA)).toHaveLength(1)
    await db(env)
      .update(schema.users)
      .set({ offAt: 1 })
      .where(eq(schema.users.id, ADA as never))
    expect((await waitingOn(env, ADA as never, new Date())).items).toEqual([])
  })

  it('a session they are counted in on is not counted as waiting', () => {
    const item = { kind: 'answer', countedIn: false } as Parameters<typeof waitsIn>[0]
    expect(waitsIn(item)).toBe(true)
    expect(waitsIn({ ...item, countedIn: true } as typeof item)).toBe(false)
  })

  it('a long name has an address its game site takes', async () => {
    const res = await again([], `The ${'very '.repeat(16)}long road 2`)
    expect(((await res.json()) as { id: string }).id).toMatch(KITH_ID)
  })

  it('stays when its site deletes it with an invite waiting', async () => {
    const id = await made([ADA])
    expect(await removeIfEmpty(env, id, GM as PersonId, {})).toBe(false)
    await answer(ADA, id, 'decline')
    expect(await removeIfEmpty(env, id, GM as PersonId, {})).toBe(true)
  })

  it('each says yes or not this time, once', async () => {
    const id = await made([ADA, BO])
    expect(await waits(ADA)).toMatchObject([{ campaign: 'Ember 2' }])
    expect((await waits(ADA))[0]?.url).toContain('/inbox#')
    expect(await (await answer(ADA, id, 'join')).json()).toEqual({ place: 'in' })
    expect(await (await answer(BO, id, 'decline')).json()).toEqual({ place: 'declined' })
    expect(await invited(id)).toEqual([[BO, true]])
    expect([await waits(ADA), await waits(BO)]).toEqual([[], []])
    expect((await answer(BO, id, 'join')).status).toBe(404)
    expect((await answer(GM, id, 'join')).status).toBe(404)
    const signup = await db(env).query.signups.findFirst({
      where: and(eq(schema.signups.targetId, id), eq(schema.signups.userId, ADA as never))
    })
    expect(signup?.state).toBe('in')
  })

  it('a block keeps the invite from them, and its GM sees only no answer', async () => {
    await api('PUT', `/me/blocks/${GM}`, await as(ADA), {})
    const id = await made([ADA])
    expect(await waits(ADA)).toEqual([])
    expect((await answer(ADA, id, 'join')).status).toBe(404)
    expect(await invited(id)).toEqual([[ADA, false]])
    const copy = await exportUserData(env, ADA as PersonId, new Date())
    expect(copy?.namedInvites).toEqual([])
  })

  it('never offers a GM somebody they blocked', async () => {
    await api('PUT', `/me/blocks/${BO}`, await as(GM), {})
    const { people } = (await (await group()).json()) as { people: { id: string }[] }
    expect(people.map(({ id }) => id)).toEqual([ADA])
    expect(await invited(await made([ADA, BO]))).toEqual([[ADA, false]])
  })

  it('tells each of them once by DM, and nobody who answered', async () => {
    const id = await made([ADA, BO])
    // In a circle of the GM's own, with no Discord: told by the server they played on.
    const row = await db(env).query.campaigns.findFirst({ where: eq(schema.campaigns.id, id) })
    expect(row?.circleId).not.toBe(FIRST_CIRCLE_ID)
    await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
    await answer(BO, id, 'decline')
    for (let turn = 0; turn < 3; turn++) await drainJobs(bindings())
    const told = sent.filter(words => words.includes('invites you to play'))
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('Gia invites you to play **Ember 2**')
  })

  it('says which campaign it follows only to somebody who was in that one', async () => {
    const id = await made([ADA])
    await addPerson('2001', 'New')
    for (const who of [ADA, '2001']) await addMember(id, who)
    const follows = async (who: string) =>
      (
        (await (await api('GET', `/campaigns/${id}`, await as(who))).json()) as {
          follows?: unknown
        }
      ).follows
    expect(await follows(ADA)).toEqual({ id: OLD, name: 'Ember' })
    expect(await follows('2001')).toBeUndefined()
  })
})
