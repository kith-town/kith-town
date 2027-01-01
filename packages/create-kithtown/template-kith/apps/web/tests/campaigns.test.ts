/** The site's campaigns, kept on a fake Kith.town, over the site's real migrations in memory. */
import { describe, expect, test } from 'bun:test'
import { fakeKith } from 'kithtown/client/testing'
import type { Identity } from 'kithtown/worker/auth'
import { seedAccounts, testDatabase } from 'kithtown/worker/d1/testing'
import type { SiteEnv } from '../src/worker/auth'
import { exportCampaigns, forgetCampaigns, handleCampaigns } from '../src/worker/campaigns'
import { ACCOUNT_PAGE, kithOf } from '../src/worker/kith'

const MIGRATIONS = new URL('../migrations', import.meta.url).pathname
const SITE = 'https://{{domain}}'
/** What `start/` is sent to link an account. */
const LINK = { link: true }
const ID = '11111111-1111-4111-8111-111111111111'

const who = (accountId: string, discordId: string): Identity => ({
  accountId,
  discordId,
  name: accountId,
  avatarUrl: null,
  admin: false
})
const GM = who('gia', '100000000000000001')
const PLAYER = who('pat', '200000000000000002')
const STRANGER = who('sam', '300000000000000003')

function site() {
  const db = testDatabase({ migrations: MIGRATIONS })
  for (const { accountId, discordId } of [GM, PLAYER, STRANGER])
    seedAccounts(db, { accountId, discordId, name: accountId })
  const kith = fakeKith({ gm: GM.discordId, players: [] })
  const env = { SHARED: db, KITH: kith.binding } as unknown as SiteEnv
  const ask = async (me: Identity | null, method: string, path: string, body?: unknown) => {
    const res = await handleCampaigns(
      new Request(`${SITE}/api/campaigns/${path}`, {
        method,
        headers: { origin: SITE },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      }),
      env,
      me
    )
    const said = res.status === 204 ? null : ((await res.json()) as Record<string, unknown>)
    return { status: res.status, said }
  }
  /** A campaign GM started, with PLAYER in it. */
  const played = async () => {
    await ask(GM, 'POST', 'start/', LINK)
    await ask(GM, 'POST', 'start/', { id: ID, name: 'The Salt Road' })
    const invite = String((await ask(GM, 'GET', `${ID}/`)).said?.invite)
    await ask(PLAYER, 'POST', 'join/', { invite })
    return invite
  }
  return { db, kith, env, ask, played }
}

describe('campaigns on Kith.town', () => {
  test('nobody starts one before linking their account, or while Kith.town is away', async () => {
    const { ask, kith } = site()
    const campaign = { id: ID, name: 'The Salt Road' }
    expect((await ask(null, 'GET', '')).status).toBe(401)
    expect((await ask(GM, 'POST', 'start/', campaign)).status).toBe(403)
    expect((await ask(GM, 'POST', 'start/', LINK)).said).toMatchObject({
      linked: true,
      away: false
    })
    kith.state.up = false
    expect((await ask(GM, 'POST', 'start/', campaign)).status).toBe(503)
    kith.state.up = true
    expect((await ask(GM, 'POST', 'start/', campaign)).said).toMatchObject({ id: ID, runs: true })
    expect(kith.state.copy).toMatchObject({ siteCampaignId: ID, name: 'The Salt Road' })
  })

  test('one they run on Kith.town already is linked, by its name there', async () => {
    const { ask } = site()
    await ask(GM, 'POST', 'start/', LINK)
    const made = await ask(GM, 'POST', 'start/', { id: ID, name: 'Mine', kithCampaignId: 'c1' })
    expect(made.status).toBe(200)
    expect((await ask(GM, 'GET', '')).said).toEqual({
      campaigns: [{ id: ID, name: 'The Hollow Crown', role: 'gm' }]
    })
  })

  test('a player joins by the invite, sees it, and leaves', async () => {
    const { ask, played } = site()
    const invite = await played()
    expect((await ask(STRANGER, 'GET', `join/${invite}/`)).said).toMatchObject({
      name: 'The Salt Road'
    })
    const seen = (await ask(PLAYER, 'GET', `${ID}/`)).said
    expect(seen).toMatchObject({ runs: false, players: [{ name: 'pat' }] })
    expect(seen).not.toHaveProperty('invite')
    expect((await ask(STRANGER, 'GET', `${ID}/`)).status).toBe(404)
    expect((await ask(PLAYER, 'DELETE', `${ID}/`)).status).toBe(204)
    expect((await ask(PLAYER, 'GET', `${ID}/`)).status).toBe(404)
  })

  test('its GM hands it to a player, and plays in it from now', async () => {
    const { ask, played, kith } = site()
    await played()
    const hand = (me: Identity, accountId: string) => ask(me, 'PUT', `${ID}/gm/`, { accountId })
    expect((await hand(PLAYER, 'pat')).status).toBe(403)
    expect((await hand(GM, 'sam')).status).toBe(409)
    expect((await hand(GM, 'pat')).said).toMatchObject({ runs: false })
    expect(kith.state.copy?.gm).toMatchObject({ discordId: PLAYER.discordId })
    expect((await ask(PLAYER, 'GET', `${ID}/`)).said).toMatchObject({
      runs: true,
      players: [{ accountId: 'gia' }]
    })
  })

  test('its Kith.town side is read as whoever looks', async () => {
    const { ask, played, kith } = site()
    await played()
    expect((await ask(GM, 'GET', `${ID}/kith/`)).said).toHaveProperty('table.next.sessionId', 's1')
    const answered = await ask(GM, 'PUT', `${ID}/kith/answer/`, { sessionId: 's1', intent: 'in' })
    expect(answered.said).toHaveProperty('table.next.myIntent', 'in')
    kith.state.up = false
    expect((await ask(GM, 'GET', `${ID}/kith/`)).said).toMatchObject({ table: null, why: 'away' })
  })

  test('anybody in it stops play, its GM sees who, and the GM resumes it', async () => {
    const { ask, played, kith } = site()
    await played()
    const pressed = (await ask(PLAYER, 'POST', `${ID}/stop/`)).said as { stop: { at: number } }
    expect(pressed.stop).toMatchObject({ mine: true, mayLift: true })
    const seen = (await ask(GM, 'GET', `${ID}/stop/`)).said
    expect(seen).toMatchObject({ stop: { mine: false, mayLift: true, by: 'pat' } })
    expect((await ask(STRANGER, 'GET', `${ID}/stop/`)).status).toBe(404)
    const { at } = pressed.stop
    expect((await ask(GM, 'DELETE', `${ID}/stop/?at=${at}`)).said).toEqual({ stop: null })
    // Kith.town away, it still shows here.
    kith.state.up = false
    expect((await ask(PLAYER, 'POST', `${ID}/stop/`)).said).toHaveProperty('stop.mine', true)
  })

  test('deleted here, it is gone there too', async () => {
    const { ask, played, kith } = site()
    await played()
    expect((await ask(GM, 'DELETE', `${ID}/`)).status).toBe(204)
    expect(kith.state.changes.at(-1)?.body).toEqual({ change: 'delete' })
    expect((await ask(GM, 'GET', '')).said).toEqual({ campaigns: [] })
  })

  test('an account that goes leaves its campaign to its longest player', async () => {
    const { ask, played, env } = site()
    await played()
    expect(await exportCampaigns(env, GM)).toHaveLength(1)
    expect(await forgetCampaigns(env, GM)).toBeNull()
    expect((await ask(PLAYER, 'GET', `${ID}/`)).said).toMatchObject({ runs: true, players: [] })
  })

  test('only Kith.town may call the site, and what it sends is taken', async () => {
    const { played, env, kith, ask } = site()
    await played()
    const { copy } = kith.state
    if (copy === null) throw new Error('not linked')
    const renamed = { ...copy, number: copy.number + 1, name: 'Iron Coast' }
    const calls = (caller?: string) => kithOf(env).calls(caller ? { caller } : {}, ACCOUNT_PAGE)
    await expect(calls().campaign(renamed)).rejects.toThrow('not_kith')
    await calls('kith').campaign(renamed)
    expect((await ask(GM, 'GET', `${ID}/`)).said).toMatchObject({ name: 'Iron Coast' })
    expect(await kithOf(env).check()).toBe(0)
  })
})
