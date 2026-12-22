import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { transition } from '../src/campaigns/lifecycle.ts'
import { joinForming } from '../src/campaigns/forming-signup.ts'
import { takeRosterSeat } from '../src/campaigns/invites.ts'
import { putMember } from '../src/campaigns/roster-write.ts'
import { db, schema } from '../src/db/index.ts'
import type { Env } from '../src/env.ts'
import { gatewayFetch, VIEWER_HEADER } from '../src/gateway/index.ts'
import { mergePeople } from '../src/people-move.ts'
import type { PersonId } from '../src/people.ts'
import type { Site } from '../src/sites.ts'
import { addCampaign, addMember, addPerson, discord } from './rows.ts'

/** A player's character as a game site saves it for them, from the day they sign up. */

const GM = '900000000000000001'
const ME = '900000000000000002'
const SHEET = 'https://duality.town/build/c/wren/'

async function call(
  method: string,
  path: string,
  body?: unknown,
  { site = 'duality-town', viewer = ME }: { site?: Site; viewer?: string } = {}
) {
  const ctx = createExecutionContext()
  const res = await gatewayFetch(
    new Request(`https://kith/v1${path}`, {
      method,
      headers: {
        [VIEWER_HEADER]: viewer,
        'content-type': 'application/json'
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    }),
    env as Env,
    ctx,
    { site }
  )
  await waitOnExecutionContext(ctx)
  return res
}
const put = (body: unknown, site?: Site) =>
  call('PUT', '/homes/c/character', body, site ? { site } : {})

interface Seat {
  person: { id: string } | null
  character: string | null
  sheetUrl: string | null
  mine: boolean
  characterSite?: string
}
const player = async (viewer = ME) => {
  const { roster } = (await (
    await call('GET', '/campaigns/c/roster', undefined, { viewer })
  ).json()) as { roster: (Seat & { role: string })[] }
  return roster.find(seat => seat.role === 'player')
}

const signup = (userId = ME, state: 'in' | 'waitlisted' | 'interested' = 'in') =>
  db(env)
    .insert(schema.signups)
    .values({ targetType: 'campaign_forming', targetId: 'c', userId: userId as PersonId, state })

const onRoster = () =>
  db(env)
    .select()
    .from(schema.campaignMembers)
    .where(
      and(
        eq(schema.campaignMembers.campaignId, 'c'),
        eq(schema.campaignMembers.userId, ME as PersonId)
      )
    )
    .get()

const WREN = { characterName: 'Wren', characterSheetUrl: SHEET, characterSite: 'duality-town' }

beforeEach(async () => {
  for (const table of ['audit_log', 'jobs', 'signups', 'campaign_members', 'campaigns', 'users'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await addPerson(ME, 'Ada')
  await addCampaign('c', { state: 'FORMING', visibility: 'public' })
  await addMember('c', GM, { role: 'gm' })
})

describe('while the campaign forms', () => {
  it('is kept on the signup, sheet and all, and goes on the roster as it starts', async () => {
    await signup()
    expect(await player()).toMatchObject({ character: null, mine: true, signup: true })
    expect((await put({ name: 'Wren', sheetUrl: SHEET })).status).toBe(200)
    expect(await player()).toMatchObject({
      character: 'Wren',
      sheetUrl: SHEET,
      mine: true,
      characterSite: 'duality-town'
    })
    await transition(env, 'c', 'RUNNING', GM as PersonId)
    expect(await onRoster()).toMatchObject(WREN)
    expect((await onRoster())?.characterSetAt).not.toBeNull()
  })

  it('goes with a place that becomes a seat later', async () => {
    await signup()
    await put({ name: 'Wren', sheetUrl: SHEET })
    await env.DB.prepare("UPDATE campaigns SET state = 'RUNNING'").run()
    expect(await takeRosterSeat(env, 'c', ME as PersonId, 'invite', true)).toBe(true)
    expect(await onRoster()).toMatchObject(WREN)
  })

  it('goes with whoever is put on the roster, or follows an invite, in place of the signup', async () => {
    await signup(ME, 'waitlisted')
    await put({ name: 'Wren', sheetUrl: SHEET })
    await putMember(env, 'c', { userId: ME as PersonId }, GM as PersonId)
    expect(await onRoster()).toMatchObject(WREN)
    await env.DB.prepare("DELETE FROM campaign_members WHERE role = 'player'").run()
    await env.DB.prepare("UPDATE campaigns SET state = 'RUNNING'").run()
    expect(await takeRosterSeat(env, 'c', ME as PersonId)).toBe(true)
    expect(await onRoster()).toMatchObject(WREN)
  })

  it('is one character on the signup and the roster, taken off both', async () => {
    await signup()
    await put({ name: 'Wren', sheetUrl: SHEET })
    await putMember(env, 'c', { userId: ME as PersonId }, GM as PersonId)
    expect(await player()).not.toHaveProperty('signup')
    await put({ name: null })
    expect(await onRoster()).toMatchObject({ characterName: null })
    await env.DB.prepare("DELETE FROM campaign_members WHERE role = 'player'").run()
    expect(await player()).toMatchObject({ character: null, sheetUrl: null })
    // Put on again they still play none: nothing older shows in its place.
    await putMember(env, 'c', { userId: ME as PersonId }, GM as PersonId)
    expect((await onRoster())?.characterSetAt).not.toBeNull()
  })

  it('starts with twenty signed up', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `9100000000000000${i + 10}`)
    for (const id of ids) {
      await addPerson(id)
      await signup(id)
    }
    expect(await transition(env, 'c', 'RUNNING', GM as PersonId)).toMatchObject({
      membersAdded: 20
    })
  })

  it('is refused to somebody only interested, and once it runs without them', async () => {
    await signup(ME, 'interested')
    expect((await put({ name: 'Wren' })).status).toBe(403)
    await env.DB.prepare("UPDATE signups SET state = 'in'").run()
    await env.DB.prepare("UPDATE campaigns SET state = 'RUNNING'").run()
    expect((await put({ name: 'Wren' })).status).toBe(403)
  })

  it('goes with the site’s account, and stays through a merge of two people', async () => {
    const other = '900000000000000003'
    await addPerson(other)
    await signup()
    await signup(other)
    await call('PUT', '/homes/c/character', { name: 'Wren', sheetUrl: SHEET }, { viewer: other })
    await mergePeople(env, other as PersonId, ME as PersonId, discord(other))
    expect(await player()).toMatchObject({ character: 'Wren', sheetUrl: SHEET })
    await call('POST', '/forget-characters', { names: [] }, { site: 'salvageunion' })
    expect((await player())?.character).toBe('Wren')
    await call('POST', '/forget-characters', { names: [] })
    expect(await player()).toMatchObject({ character: null, sheetUrl: null })
  })
})

it('is that of the signup that holds a place, once two people are one', async () => {
  const other = '900000000000000003'
  await addPerson(other)
  await signup()
  await put({ name: 'Ash' })
  await env.DB.prepare("UPDATE signups SET state = 'out'").run()
  await signup(other)
  await call('PUT', '/homes/c/character', { name: 'Wren', sheetUrl: SHEET }, { viewer: other })
  await mergePeople(env, other as PersonId, ME as PersonId, discord(other))
  expect(await player()).toMatchObject({ character: 'Wren', sheetUrl: SHEET })
})

it('is not brought back by a merge once taken off, and goes on a seat that never had one', async () => {
  const other = '900000000000000003'
  await addPerson(other)
  await signup(other)
  await call('PUT', '/homes/c/character', { name: 'Old' }, { viewer: other })
  await env.DB.prepare("UPDATE signups SET state = 'out'").run()
  await signup()
  await put({ name: 'Wren', sheetUrl: SHEET })
  await put({ name: null })
  await mergePeople(env, other as PersonId, ME as PersonId, discord(other))
  expect((await player())?.character).toBeNull()

  await put({ name: 'Wren', sheetUrl: SHEET })
  const third = '900000000000000005'
  await addMember('c', third)
  await env.DB.prepare('UPDATE users SET discord_user_id = NULL WHERE discord_id = ?')
    .bind(ME)
    .run()
  await mergePeople(env, third as PersonId, ME as PersonId, discord(third))
  expect(await onRoster()).toMatchObject(WREN)
})

it('taken off is so for the seat it merges into, whatever its signup says', async () => {
  const other = '900000000000000003'
  await addMember('c', other)
  await call('PUT', '/homes/c/character', { name: 'Old' }, { viewer: other })
  await call('PUT', '/homes/c/character', { name: null }, { viewer: other })
  await addMember('c', ME)
  await mergePeople(env, other as PersonId, ME as PersonId, discord(other))
  expect((await onRoster())?.characterSetAt).not.toBeNull()
})

it('is said afresh by somebody who gave their place up and signs up again', async () => {
  await signup()
  await put({ name: 'Wren', sheetUrl: SHEET })
  await env.DB.prepare("UPDATE signups SET state = 'out'").run()
  await joinForming(env, 'c', ME as PersonId)
  expect(await player()).toMatchObject({ character: null, sheetUrl: null, mine: true })
})

it('renamed by the GM is renamed on the signup too', async () => {
  await signup()
  await put({ name: 'Wren', sheetUrl: SHEET })
  await putMember(env, 'c', { userId: ME as PersonId }, GM as PersonId)
  await putMember(env, 'c', { userId: ME as PersonId, characterName: 'Ash' }, GM as PersonId)
  await env.DB.prepare("DELETE FROM campaign_members WHERE role = 'player'").run()
  expect((await player())?.character).toBe('Ash')
})

it('keeps its sheet when put on the roster by the same name', async () => {
  await signup()
  await put({ name: 'Wren', sheetUrl: SHEET })
  const named = { userId: ME as PersonId, characterName: 'Wren' }
  await putMember(env, 'c', named, GM as PersonId)
  expect(await onRoster()).toMatchObject(WREN)
  // Nor does the record keep the name once their account there is gone.
  await call('POST', '/forget-characters', { names: ['Wren'] })
  const { results } = await env.DB.prepare('SELECT detail FROM audit_log').all()
  expect(JSON.stringify(results)).not.toContain('Wren')
})

it('is taken off a signup still waiting at the door once the campaign runs', async () => {
  await signup()
  await put({ name: 'Wren', sheetUrl: SHEET })
  await env.DB.prepare("UPDATE campaigns SET state = 'RUNNING'").run()
  expect((await put({ name: null })).status).toBe(200)
  expect(await takeRosterSeat(env, 'c', ME as PersonId, 'invite', true)).toBe(true)
  expect(await onRoster()).toMatchObject({ characterName: null, characterSheetUrl: null })
})

it('is one on the seat and the signup once two people are one', async () => {
  const other = '900000000000000003'
  await addMember('c', other)
  await call('PUT', '/homes/c/character', { name: 'Ash' }, { viewer: other })
  await signup()
  await put({ name: 'Wren', sheetUrl: SHEET })
  await mergePeople(env, other as PersonId, ME as PersonId, discord(other))
  await env.DB.prepare("DELETE FROM campaign_members WHERE role = 'player'").run()
  expect(await player()).toMatchObject({ character: 'Ash', sheetUrl: null })
})

it('put on under another name has no sheet, and taken off a GM stays off', async () => {
  await signup()
  await put({ name: 'Wren', sheetUrl: SHEET })
  await putMember(env, 'c', { userId: ME as PersonId, characterName: 'Ash' }, GM as PersonId)
  expect(await onRoster()).toMatchObject({ characterName: 'Ash', characterSheetUrl: null })
  await put({ name: 'Wren', sheetUrl: SHEET })
  await putMember(env, 'c', { userId: ME as PersonId, role: 'gm' }, GM as PersonId)
  expect((await put({ name: null })).status).toBe(200)
  await putMember(env, 'c', { userId: ME as PersonId, role: 'player' }, GM as PersonId)
  expect(await onRoster()).toMatchObject({ characterName: null, characterSheetUrl: null })
})

it('is taken off a GM who joined as a player with no signup', async () => {
  await addMember('c', ME)
  await put({ name: 'Wren', sheetUrl: SHEET })
  await putMember(env, 'c', { userId: ME as PersonId, role: 'gm' }, GM as PersonId)
  expect((await put({ name: null })).status).toBe(200)
  expect(await onRoster()).toMatchObject({ characterName: null, characterSheetUrl: null })
})

it('leaves no sheet link on a signup whose name the GM cleared', async () => {
  await signup()
  await put({ name: 'Wren', sheetUrl: SHEET })
  await putMember(env, 'c', { userId: ME as PersonId, characterName: null }, GM as PersonId)
  await call('POST', '/forget-characters', { names: ['Wren'] })
  const row = await env.DB.prepare('SELECT character_sheet_url FROM signups').first()
  expect(row).toEqual({ character_sheet_url: null })
})

it('stays off the seat of somebody put on as GM', async () => {
  await signup()
  await put({ name: 'Wren', sheetUrl: SHEET })
  await putMember(env, 'c', { userId: ME as PersonId, role: 'gm' }, GM as PersonId)
  expect(await onRoster()).toMatchObject({ role: 'gm', characterName: null })
  await putMember(env, 'c', { userId: ME as PersonId, role: 'player' }, GM as PersonId)
  expect(await onRoster()).toMatchObject(WREN)
})

it('taken off one seat is not brought back by the other’s in a merge', async () => {
  const other = '900000000000000003'
  await addMember('c', other)
  await call('PUT', '/homes/c/character', { name: 'Old' }, { viewer: other })
  await addMember('c', ME)
  await put({ name: 'Wren' })
  await put({ name: null })
  await mergePeople(env, other as PersonId, ME as PersonId, discord(other))
  expect((await player())?.character).toBeNull()
})

describe('taking one off', () => {
  it('takes the site’s own, and never another site’s or one written here', async () => {
    await addMember('c', ME)
    await put({ name: 'Wren', sheetUrl: SHEET })
    expect((await put({ name: null }, 'salvageunion')).status).toBe(200)
    expect((await player())?.character).toBe('Wren')
    expect((await put({ name: null })).status).toBe(200)
    expect(await player()).toMatchObject({ character: null, sheetUrl: null })
    expect(await player()).not.toHaveProperty('characterSite')

    await env.DB.prepare(
      "UPDATE campaign_members SET character_name = 'Ash', character_sheet_url = ?, character_site = 'kith' WHERE user_id = ?"
    )
      .bind(SHEET, ME)
      .run()
    expect((await put({ name: null })).status).toBe(200)
    expect((await player())?.character).toBe('Ash')
  })
})

it('keeps a sheet, which can say whose it is, to those who see the people', async () => {
  await addMember('c', ME)
  await put({ name: 'Wren', sheetUrl: SHEET })
  await addPerson('900000000000000004')
  expect(await player('900000000000000004')).toMatchObject({
    person: null,
    character: 'Wren',
    sheetUrl: null,
    mine: false
  })
})
