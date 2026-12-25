import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, expect, it, vi } from 'vitest'
import { peopleOf } from '../src/api/v1/people-routes.ts'
import { renderWhosIn, whosIn } from '../src/commands/whos-in.ts'
import { transition } from '../src/campaigns/lifecycle.ts'
import { db, schema } from '../src/db/index.ts'
import { wikiPages } from '../src/db/wiki-tables.ts'
import type { Env } from '../src/env.ts'
import { campaignRoster } from '../src/hub/home-base.ts'
import { listPages, wikiFor } from '../src/hub/wiki.ts'
import { createApp } from '../src/http/app.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import type { PersonId } from '../src/people.ts'
import { forgetCharactersOf } from '../src/privacy/characters.ts'
import { charactersOn, keepCharacters, takeCharactersOff } from '../src/site-characters.ts'
import { CharactersUnsaid, siteCampaignGone } from '../src/site-gone.ts'
import { makeLink } from '../src/site-linking.ts'
import { SESSION_COOKIE } from '../src/console/cookies.ts'
import { signedIn } from './sign-in.ts'
import { addCampaign, addMember, addPerson, addSession } from './rows.ts'

/** Characters read from the game site as they are shown, with nothing kept to go wrong. */

const GM = '900000000000000001'
const ADA = '900000000000000002'
const BO = '900000000000000003'
const sheet = (id: string) => `https://duality.town/build/c/${id}/`

const wren = { person: ADA, name: 'Wren', sheetUrl: sheet('wren') as string | null }
let there: (typeof wren)[]
let up: boolean
const characters = vi.fn(async (_asked: unknown): Promise<unknown> => {
  if (!up) throw new Error('away')
  return { ok: true, characters: there }
})
const site = {
  characters,
  linked: async () => true,
  seated: async () => ({ seated: false, gm: null })
}
const on = (bound: unknown = site) =>
  ({ ...env, DUALITY_TOWN: bound, SALVAGEUNION: undefined }) as unknown as Env

const seats = async (bound?: unknown, state: 'RUNNING' | 'CONCLUDED' = 'RUNNING') =>
  Object.fromEntries(
    (await campaignRoster(on(bound), { id: 'c', state }, true, ADA))
      .filter(seat => seat.role === 'player')
      .map(seat => [seat.person?.name, seat])
  )
const keep = (who: string, name: string | null, from: string | null, url: string | null = null) =>
  env.DB.prepare(
    `UPDATE campaign_members SET character_name = ?2, character_site = ?3, character_sheet_url = ?4,
       character_set_at = 1 WHERE user_id = ?1`
  )
    .bind(who, name, from, url)
    .run()
const kept = () =>
  env.DB.prepare(
    'SELECT character_name AS name, character_site AS site FROM campaign_members WHERE user_id = ?'
  )
    .bind(ADA)
    .first()
const wiki = async (bound?: unknown) => {
  const reader = await wikiFor(on(bound), { id: 'c', circleId: 'home' }, GM as PersonId)
  if (!reader) throw new Error('not theirs')
  return listPages(env, reader)
}
const titles = async (bound?: unknown) => (await wiki(bound)).map(page => page.title)

beforeEach(async () => {
  for (const table of ['audit_log', 'jobs', 'signups', 'campaigns', 'users'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  there = [wren]
  up = true
  characters.mockClear()
  await addPerson(GM, 'Gil')
  await addPerson(ADA, 'Ada')
  await addPerson(BO, 'Bo')
  await addCampaign('c')
  await addMember('c', GM, { role: 'gm' })
  await addMember('c', ADA)
  await addMember('c', BO)
  await env.DB.prepare(
    `INSERT INTO site_links (id, campaign_id, site, site_campaign_id, gm_user_id, number)
     VALUES ('l', 'c', 'duality-town', 'g1', ?, 1)`
  )
    .bind(GM)
    .run()
})

it('shows what the site says now, whatever was kept', async () => {
  await keep(ADA, 'Old Name', 'duality-town')
  await keep(BO, 'Taken Off', 'duality-town')
  const now = await seats()
  expect(characters).toHaveBeenCalledWith({ kithCampaignId: 'c', siteCampaignId: 'g1' })
  expect(now.Ada).toMatchObject({
    character: 'Wren',
    sheetUrl: sheet('wren'),
    characterSite: 'duality-town'
  })
  expect(now.Bo).toMatchObject({ character: null, sheetUrl: null })
  expect(now.Bo?.characterAway).toBeUndefined()
  there = [{ ...wren, name: 'Wren the Bold', sheetUrl: null }]
  expect((await seats()).Ada).toMatchObject({ character: 'Wren the Bold', sheetUrl: null })
})

it('shows one written by hand where the site has none for them', async () => {
  await keep(BO, 'Handmade', 'kith', sheet('elsewhere'))
  expect((await seats()).Bo).toMatchObject({ character: 'Handmade' })
})

it('says a character couldn’t be loaded, not an old name, while the site is away', async () => {
  await keep(ADA, 'Old Name', 'duality-town')
  up = false
  expect((await seats()).Ada).toMatchObject({ character: null, characterAway: 'Duality.town' })
  characters.mockResolvedValueOnce({ ok: false, refusal: 'no such campaign' })
  expect((await seats()).Ada).toMatchObject({ character: null, characterAway: 'Duality.town' })
})

it('waits no longer than it was given', async () => {
  characters.mockReturnValueOnce(new Promise(() => {}))
  expect((await charactersOn(on(), 'c', 20)).away).toEqual(['duality-town'])
})

it('has them on the People page and in /whos-in', async () => {
  await addSession('s1', 'c', Math.floor(Date.now() / 1000) + 86_400)
  const people = async () =>
    (await peopleOf(on(), GM as PersonId, new Date())).people.find(p => p.person.name === 'Ada')
  const command = async () => {
    const answer = await whosIn(on(), ADA as PersonId, 's1', new Date())
    if (typeof answer === 'string') throw new Error(answer)
    return renderWhosIn(answer, new Date())
  }
  expect(await people()).toMatchObject({ characters: ['Wren'], charactersAway: [] })
  expect(await command()).toContain('Ada as Wren')
  up = false
  expect(await people()).toMatchObject({ characters: [], charactersAway: ['Duality.town'] })
  expect(await command()).toContain('Ada (character couldn’t be loaded from Duality.town)')
})

it('leaves the wiki as it is while the site is away', async () => {
  expect(await titles()).toEqual(['Bo', 'Wren'])
  up = false
  const away = await wiki()
  expect(away.map(page => page.title)).toEqual(['Bo', 'Wren'])
  expect(away.map(page => page.characterAway)).toEqual(['Duality.town', 'Duality.town'])
  expect(away.map(page => page.noCharacter)).toEqual([false, false])
  up = true
  there = [{ ...wren, name: 'Wren the Bold' }]
  expect(await titles()).toEqual(['Bo', 'Wren the Bold'])
})

it('makes no page for anybody the site hasn’t spoken of yet', async () => {
  up = false
  expect(await titles()).toEqual([])
})

it('lets nobody change on Kith what the site says', async () => {
  const app = createApp()
  const put = async (path: string, who: string, body: unknown, bound: unknown = on()) =>
    app.request(
      `https://kith.town/api/v1${path}`,
      {
        method: 'PUT',
        headers: {
          cookie: `${SESSION_COOKIE}=${await signedIn(env as Env, who)}`,
          origin: 'https://kith.town',
          'content-type': 'application/json'
        },
        body: JSON.stringify(body)
      },
      bound as Env
    )
  const theirs = await put(`/campaigns/c/members/${ADA}`, GM, { characterName: 'Mine' })
  expect(theirs.status).toBe(409)
  expect(await theirs.text()).toContain('Duality.town')
  expect((await put('/homes/c/character', ADA, { name: 'Mine' })).status).toBe(409)
  expect((await put(`/campaigns/c/members/${BO}`, GM, { characterName: 'Hand' })).status).toBe(200)
  expect((await seats()).Bo).toMatchObject({ character: 'Hand' })
})

it('writes who played whom once the campaign is over, when the site can say', async () => {
  up = false
  await transition(on(), 'c', 'CONCLUDED', GM as PersonId)
  await drainJobs(on())
  expect((await seats(site, 'CONCLUDED')).Ada?.characterAway).toBe('Duality.town')
  up = true
  await env.DB.prepare("UPDATE jobs SET run_at = 0 WHERE kind = 'campaign.keep-characters'").run()
  await drainJobs(on())
  expect(await kept()).toEqual({ name: 'Wren', site: 'duality-town' })
  const record = async () => (await seats(site, 'CONCLUDED')).Ada
  expect(await record()).toMatchObject({ character: 'Wren', sheetUrl: sheet('wren') })
  // Its name stays, whatever they play since; its sheet only while the site still shows it.
  there = [{ ...wren, sheetUrl: null }]
  expect(await record()).toMatchObject({ character: 'Wren', sheetUrl: null })
  there = [{ ...wren, name: 'Moss', sheetUrl: sheet('moss') }]
  expect(await record()).toMatchObject({ character: 'Wren', sheetUrl: null })
  up = false
  expect(await record()).toMatchObject({ character: 'Wren', sheetUrl: null })
  expect((await record())?.characterAway).toBeUndefined()
  up = true
  there = []
  expect(await keepCharacters(on(), 'c')).toBe(true)
  expect(await kept()).toEqual({ name: 'Wren', site: 'duality-town' })
})

it('writes them as the campaign is deleted on its site, for its GM to conclude it with', async () => {
  await addSession('s1', 'c', 1_000)
  await siteCampaignGone(on(), 'duality-town', 'c', GM as PersonId, 'l')
  expect(await db(env).select().from(schema.siteLinks).all()).toEqual([])
  expect((await seats()).Ada).toMatchObject({ character: 'Wren' })
})

it('refuses the deletion while its site can’t say, and asks no other', async () => {
  await addSession('s1', 'c', 1_000)
  up = false
  await expect(
    siteCampaignGone(on(), 'duality-town', 'c', GM as PersonId, 'l')
  ).rejects.toBeInstanceOf(CharactersUnsaid)
  expect(await db(env).select().from(schema.siteLinks).all()).toHaveLength(1)
  up = true
  await env.DB.prepare(
    `INSERT INTO site_links (id, campaign_id, site, site_campaign_id, gm_user_id, number)
     VALUES ('l2', 'c', 'salvageunion', 'g2', ?, 1)`
  )
    .bind(GM)
    .run()
  expect(await keepCharacters(on(), 'c')).toBe(false)
  expect(await keepCharacters(on(), 'c', 'duality-town')).toBe(true)
  expect(await kept()).toEqual({ name: 'Wren', site: 'duality-town' })
})

it('takes them off a campaign still played on the other site', async () => {
  await keep(ADA, 'Old Name', 'duality-town')
  await keep(BO, 'Handmade', 'kith', sheet('bo'))
  await env.DB.prepare(
    `INSERT INTO site_links (id, campaign_id, site, site_campaign_id, gm_user_id, number)
     VALUES ('l2', 'c', 'salvageunion', 'g2', ?, 1)`
  )
    .bind(GM)
    .run()
  const both = {
    ...on(),
    SALVAGEUNION: { ...site, characters: async () => ({ ok: true, characters: [] }) }
  }
  await siteCampaignGone(both as unknown as Env, 'duality-town', 'c', GM as PersonId, 'l')
  expect(await kept()).toEqual({ name: null, site: null })
  const roster = await campaignRoster(
    both as unknown as Env,
    { id: 'c', state: 'RUNNING' },
    true,
    ADA
  )
  expect(roster.map(seat => seat.character)).toEqual([null, null, 'Handmade'])
})

it('keeps the record of one over whose site campaign goes before it was written', async () => {
  await transition(on(), 'c', 'CONCLUDED', GM as PersonId)
  await siteCampaignGone(on(), 'duality-town', 'c', GM as PersonId, 'l')
  await drainJobs(on())
  expect(await kept()).toEqual({ name: 'Wren', site: 'duality-town' })
})

it('takes a sheet no longer shared off the record before the site’s campaign goes', async () => {
  await transition(on(), 'c', 'CONCLUDED', GM as PersonId)
  await drainJobs(on())
  there = [{ ...wren, sheetUrl: null }]
  await siteCampaignGone(on(), 'duality-town', 'c', GM as PersonId, 'l')
  expect(await db(env).select().from(schema.siteLinks).all()).toEqual([])
  expect((await seats(site, 'CONCLUDED')).Ada).toMatchObject({ character: 'Wren', sheetUrl: null })
})

it('keeps the names, not the sheets, of one over that the site has no more', async () => {
  await transition(on(), 'c', 'CONCLUDED', GM as PersonId)
  await drainJobs(on())
  await env.DB.batch(
    takeCharactersOff(on(), 'duality-town', Math.floor(Date.now() / 1000), '?4', 'c')
  )
  await db(env).delete(schema.siteLinks)
  expect((await seats(site, 'CONCLUDED')).Ada).toMatchObject({ character: 'Wren', sheetUrl: null })
})

it('makes no second page while the site of one over is away', async () => {
  expect(await titles()).toEqual(['Bo', 'Wren'])
  await env.DB.prepare("UPDATE wiki_pages SET changed_at = 1 WHERE title = 'Wren'").run()
  there = [{ ...wren, name: 'Wrenna' }]
  await transition(on(), 'c', 'CONCLUDED', GM as PersonId)
  await drainJobs(on())
  up = false
  expect(await titles()).toEqual(['Bo', 'Wren'])
  up = true
  expect(await titles()).toEqual(['Bo', 'Wrenna'])
})

it('shows no old name once the site’s campaign is linked to another', async () => {
  await keep(ADA, 'Old Name', 'duality-town')
  await addCampaign('d')
  await makeLink(on(), {
    campaignId: 'd',
    site: 'duality-town',
    siteCampaignId: 'g1',
    gm: GM as PersonId,
    siteName: undefined,
    side: { gm: true, takes: null, players: [] } as unknown as Parameters<
      typeof makeLink
    >[1]['side']
  })
  expect((await seats()).Ada).toMatchObject({ character: null })
})

it('writes nothing while a site can’t say', async () => {
  await keep(ADA, 'Old Name', 'duality-town')
  up = false
  expect(await keepCharacters(on(), 'c')).toBe(false)
  expect(await kept()).toEqual({ name: 'Old Name', site: 'duality-town' })
})

it('takes the page of a character with its player’s account on the site', async () => {
  there = [{ ...wren, sheetUrl: null }]
  await wiki()
  await forgetCharactersOf(env as Env, ADA as PersonId, 'duality-town', [])
  const left = await db(env)
    .select()
    .from(wikiPages)
    .where(eq(wikiPages.playerId, ADA as PersonId))
  expect(left).toEqual([])
})
