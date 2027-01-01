import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { inviteOf } from '../src/campaigns/invites.ts'
import { askToJoin, waitingAsks } from '../src/campaigns/join-requests.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/first.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { feedback } from '../src/feedback.ts'
import { mergePeople } from '../src/people-move.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { exportUserData } from '../src/privacy/export.ts'
import { fakeDiscord } from './discord.ts'
import { NO_SITES, as, caller, testEnv } from './helpers.ts'
import { addCampaign, addMember, addPerson, discord as discordId } from './rows.ts'

/** Blocking a person, and reporting a campaign: both private to whoever does it. */
const discord = await fakeDiscord()
const bindings = () => discord.env(testEnv(NO_SITES))
const api = caller({ env: bindings, base: '/api/v1' })

const GM = '1003'
const ADA = '1001'
const BEA = '1002'
const STRANGER = '1009'

const blockAs = async (who: string, other: string) =>
  api('PUT', `/me/blocks/${other}`, await as(who), {})
const unblockAs = async (who: string, other: string) =>
  api('DELETE', `/me/blocks/${other}`, await as(who), {})
const home = async (who: string, id = 'lantern') =>
  (await api('GET', `/homes/${id}`, await as(who))).status
const ask = async (who: string) =>
  api('PUT', '/campaigns/lantern/signup', await as(who), { action: 'seat' })
const listed = async (who: string) => {
  const res = await api('GET', '/homes', await as(who))
  return ((await res.json()) as { games: { slug: string }[] }).games.map(game => game.slug)
}

beforeEach(async () => {
  globalThis.fetch = (async () => Response.json({ roles: [] })) as typeof fetch
  for (const table of [
    'blocks',
    'circle_settings',
    'feedback',
    'join_requests',
    'signups',
    'campaign_members',
    'campaigns',
    'users'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await addPerson(GM, 'Rowan')
  await addPerson(ADA, 'Ada')
  await addPerson(BEA, 'Bea')
  await addPerson(STRANGER, 'Sam')
  await addCampaign('lantern', {
    name: 'The Lantern Road',
    visibility: 'public',
    acceptingSignups: 1
  })
  await addMember('lantern', GM, { role: 'gm' })
})

describe('blocking', () => {
  for (const [who, by, other] of [
    ['a player', ADA, GM],
    ['its GM', GM, ADA]
  ] as const)
    it(`by ${who} keeps the two out of each other’s campaigns, until it is taken back`, async () => {
      await askToJoin(bindings(), 'lantern', ADA)
      expect((await blockAs(by, other)).status).toBe(200)
      expect(await waitingAsks(bindings(), 'lantern')).toEqual([])
      expect(await home(ADA)).toBe(404)
      expect(await listed(ADA)).not.toContain('lantern')
      expect(await home(BEA)).toBe(200)
      expect((await ask(ADA)).status).toBe(404)
      expect((await unblockAs(by, other)).status).toBe(200)
      expect(await home(ADA)).toBe(200)
    })

  it('turns down an ask for whoever may answer it, whoever runs the campaign', async () => {
    await setSetting(env, SETTING_KEYS.adminUserId, BEA, FIRST_CIRCLE_ID)
    await askToJoin(bindings(), 'lantern', ADA)
    const res = await blockAs(BEA, ADA)
    expect(res.status).toBe(200)
    expect(await waitingAsks(bindings(), 'lantern')).toEqual([])
    expect(await home(ADA)).toBe(200)
  })

  it('closes an invite, and says it is a block only to whoever made it', async () => {
    const code = await inviteOf(bindings(), 'lantern', GM)
    await askToJoin(bindings(), 'lantern', ADA)
    expect((await blockAs(GM, ADA)).status).toBe(200)
    for (const method of ['GET', 'POST'] as const) {
      const res = await api(
        method,
        `/invites/${code}`,
        await as(ADA),
        method === 'POST' ? {} : undefined
      )
      expect(res.status).toBe(409)
      expect(await res.text()).not.toMatch(/block/i)
    }
    await unblockAs(GM, ADA)
    await blockAs(ADA, GM)
    const own = await api('POST', `/invites/${code}`, await as(ADA), {})
    expect(await own.text()).toContain('You blocked')
  })

  it('keeps a GM from adding them by hand', async () => {
    await blockAs(ADA, GM)
    const res = await api('PUT', `/campaigns/lantern/members/${ADA}`, await as(GM), {
      role: 'player'
    })
    expect(res.status).toBe(400)
    expect(await res.text()).not.toMatch(/block/i)
  })

  it('leaves a campaign they share alone, and names it', async () => {
    await addMember('lantern', ADA)
    const res = await blockAs(GM, ADA)
    expect(await res.json()).toMatchObject({
      blocked: [{ person: { name: 'Ada' }, together: [{ id: 'lantern' }] }]
    })
    expect(await home(ADA)).toBe(200)
    expect(
      (await api('PUT', `/campaigns/lantern/members/${ADA}`, await as(GM), { ghost: true })).status
    ).toBe(200)
  })

  it('tells the other nothing, in their list or their data', async () => {
    await addMember('lantern', ADA)
    await blockAs(GM, ADA)
    expect(await (await api('GET', '/me/blocks', await as(ADA))).json()).toEqual({ blocked: [] })
    expect((await exportUserData(env, ADA, new Date()))?.blocked).toEqual([])
    expect((await exportUserData(env, GM, new Date()))?.blocked).toMatchObject([{ name: 'Ada' }])
  })

  it('names nobody you have not come across, nor blocks yourself', async () => {
    const res = await blockAs(ADA, STRANGER)
    expect(res.status).toBe(404)
    expect(await res.text()).not.toContain('Sam')
    expect((await blockAs(ADA, ADA)).status).toBe(400)
  })

  it('holds when they delete their account and come back, and ends when the two are one', async () => {
    await addMember('lantern', ADA)
    await blockAs(GM, ADA)
    await deleteUserData(bindings(), ADA)
    const left = (await (await api('GET', '/me/blocks', await as(GM))).json()) as {
      blocked: { person: { id: string } }[]
    }
    expect(JSON.stringify(left)).not.toContain(discordId(ADA))
    expect(JSON.stringify((await exportUserData(env, GM, new Date()))?.blocked)).not.toContain(
      discordId(ADA)
    )
    expect(await (await unblockAs(GM, left.blocked[0]?.person.id ?? '')).json()).toEqual({
      blocked: []
    })
    await env.DB.prepare('INSERT INTO blocks (user_id, blocked_id) VALUES (?, ?)')
      .bind(GM, ADA)
      .run()
    await addPerson(ADA, 'Ada')
    expect(await home(ADA)).toBe(404)
    await mergePeople(env, ADA, GM, discordId(ADA))
    const rows = await env.DB.prepare('SELECT * FROM blocks WHERE user_id = blocked_id').all()
    expect(rows.results).toEqual([])
  })
})

describe('reporting a campaign', () => {
  const report = async (who: string, text: string) =>
    api('POST', '/homes/lantern/report', await as(who), { text })

  it('waits to be emailed with who sent it and which campaign', async () => {
    expect((await report(ADA, 'The pitch has somebody’s home address in it.')).status).toBe(200)
    const [note] = await db(env).select().from(schema.feedback).all()
    expect(note).toMatchObject({ sender: ADA, source: 'campaign', kind: 'report' })
    const mail = feedback.mailFor({
      kind: 'report',
      source: 'campaign',
      text: note?.text ?? '',
      page: null
    })
    expect(mail.subject).toBe('Report: Campaign “The Lantern Road”')
    expect(mail.text).toContain('/campaigns/lantern')
    expect(mail.text).toContain('From: Ada')
    expect(mail.text).toContain('home address')
  })

  it('refuses a few words, and a campaign they can’t see', async () => {
    expect((await report(ADA, 'bad')).status).toBe(400)
    await env.DB.prepare("UPDATE campaigns SET visibility = 'members'").run()
    expect((await report(ADA, 'The pitch has somebody’s home address in it.')).status).toBe(404)
  })
})
