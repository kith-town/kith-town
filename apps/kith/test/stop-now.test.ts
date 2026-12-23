import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { type KithBinding, kithGateway } from '../../../packages/client/src/index.ts'
import type { StoppedInput } from '@kithtown/worker/kith'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import type { Env } from '../src/env.ts'
import { gatewayFetch } from '../src/gateway/index.ts'
import type { PersonId } from '../src/people.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { deliverStopSign, gameFor, pressStopSign } from '../src/hub/safety.ts'
import { isIn, liftStopSign, tellSites, tellStops } from '../src/hub/stop-now.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { fakeDiscord } from './discord.ts'
import { makeGm } from './gm.ts'
import { testEnv } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'

/** The stop sign as every site shares it: up and down through a site's gateway, and told to each site. */
const GM = '111111111111111111'
const ADA = '222222222222222222'
const BO = '333333333333333333'

const discord = await fakeDiscord()
let posts: { channel: string; content: string }[] = []
let su: ReturnType<typeof vi.fn>
let dt: ReturnType<typeof vi.fn>
let suLinked: () => Promise<boolean>
let dtLinked: () => Promise<boolean>
const bindings = () =>
  ({
    ...discord.env(testEnv({})),
    SALVAGEUNION: { stopped: su, linked: suLinked },
    DUALITY_TOWN: { stopped: dt, linked: () => dtLinked() }
  }) as unknown as Env

/** Kith as Duality.town reaches it for one person, through the kit's own client. */
function as(viewer: string) {
  const binding: KithBinding = {
    fetch: async request => {
      const ctx = createExecutionContext()
      const answer = await gatewayFetch(request, bindings(), ctx, { site: 'duality-town' })
      await waitOnExecutionContext(ctx)
      return answer
    }
  }
  return kithGateway(binding, viewer)
}
const lastTold = (site: typeof su) => site.mock.lastCall?.[0] as StoppedInput | undefined
const waiting = async () =>
  (await env.DB.prepare('SELECT site FROM site_stops ORDER BY site').all<{ site: string }>())
    .results
const later = () => tellStops(bindings(), new Date(Date.now() + 120_000))

beforeEach(async () => {
  posts = []
  suLinked = async () => true
  dtLinked = async () => true
  su = vi.fn(async () => ({ ok: true, lifted: [] }))
  dt = vi.fn(async () => ({ ok: true, lifted: [] }))
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    const channel = url.match(/\/channels\/([^/]+)\/messages$/)?.[1]
    if (channel === undefined) return Response.json({ id: 'dm-1' })
    posts.push({ channel, content: JSON.parse(String(init?.body)).content })
    return Response.json({ id: `msg-${posts.length}`, channel_id: channel })
  }) as typeof fetch
  for (const table of [
    'site_stops',
    'stop_signs',
    'signups',
    'publications',
    'jobs',
    'campaign_members',
    'campaigns',
    'users',
    'circle_settings'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await makeGm(env, null)
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await setSetting(env, SETTING_KEYS.schedulingChannelId, 'sched-1', FIRST_CIRCLE_ID)
  await addPerson(GM, 'Rowan')
  await addPerson(ADA, 'Ada')
  await addPerson(BO, 'Bo')
  await addCampaign('umbra')
  await env.DB.prepare("UPDATE campaigns SET discord_channel_id = 'umbra-chan'").run()
  await addMember('umbra', GM, { role: 'gm' })
  await addMember('umbra', ADA)
  await addMember('umbra', BO)
})

const alerts = () => posts.filter(p => p.channel === 'umbra-chan').map(p => p.content)

describe('the stop sign, shared by every site', () => {
  it('pressed on a site, it is up for everybody, and only the GM is told who', async () => {
    const pressed = await as(ADA).stop('umbra', 'press-ada-1')
    expect(pressed).toMatchObject({ id: 'press-ada-1', channel: true, posted: true })

    expect((await as(ADA).stopSign('umbra')).stop).toMatchObject({ mine: true, mayLift: true })
    const bo = (await as(BO).stopSign('umbra')).stop
    expect(bo).toMatchObject({ mine: false, mayLift: false })
    expect(bo).not.toHaveProperty('by')
    expect((await as(GM).stopSign('umbra')).stop).toMatchObject({ mayLift: true, by: 'Ada' })

    for (const site of [su, dt])
      expect(lastTold(site)).toMatchObject({
        kithCampaignId: 'umbra',
        up: [{ id: 'press-ada-1', name: 'Ada', person: { discordId: ADA } }]
      })
    expect(await waiting()).toEqual([])
  })

  it('taken down by its presser or the GM, and by nobody else', async () => {
    await as(ADA).stop('umbra')
    await expect(as(BO).resume('umbra')).rejects.toMatchObject({ status: 403 })
    await as(ADA).resume('umbra')
    expect((await as(GM).stopSign('umbra')).stop).toBeNull()
    expect(lastTold(su)?.up).toEqual([])

    // A second person's press makes it the GM's to take down.
    await as(ADA).stop('umbra')
    await as(BO).stop('umbra')
    await expect(as(ADA).resume('umbra')).rejects.toMatchObject({ status: 403 })
    await as(GM).resume('umbra')
    expect((await as(BO).stopSign('umbra')).stop).toBeNull()
  })

  it('is the X Card in the channel of a campaign played on Duality.town', async () => {
    await as(ADA).stop('umbra')
    // Its end is said by the same name, though the site can't be asked again.
    dtLinked = async () => {
      throw new Error('down')
    }
    await as(ADA).resume('umbra')
    await drainJobs(bindings())
    expect(alerts()[0]).toContain('pressed the X Card.')
    expect(alerts().at(-1)).toContain('The X Card is down.')
  })

  it('says nothing of a press taken down while its name was being asked', async () => {
    dtLinked = async () => {
      await env.DB.prepare('UPDATE stop_signs SET lifted_at = 1').run()
      return true
    }
    await as(ADA).stop('umbra')
    expect(alerts()).toEqual([])
  })

  it('is the stop sign for any other campaign, and when Duality.town can’t say', async () => {
    dtLinked = async () => false
    await as(ADA).stop('umbra')
    expect(alerts()[0]).toContain('pressed the stop sign.')
    await as(ADA).resume('umbra')
    dtLinked = async () => {
      throw new Error('down')
    }
    await as(BO).stop('umbra')
    expect(alerts().at(-1)).toContain('pressed the stop sign.')
  })

  it('leaves up a press made since the one taken down', async () => {
    await as(ADA).stop('umbra', 'press-ada-1')
    await as(BO).stop('umbra', 'press-bo-01')
    await as(GM).resume('umbra', ['press-ada-1'])
    expect((await as(GM).stopSign('umbra')).stop).toMatchObject({ by: 'Bo' })
  })

  it('two presses by one person are still theirs to take down', async () => {
    await as(ADA).stop('umbra', 'press-ada-1')
    await env.DB.prepare('UPDATE stop_signs SET created_at = created_at - 300').run()
    await as(ADA).stop('umbra', 'press-ada-2')
    expect((await as(ADA).stopSign('umbra')).stop).toMatchObject({
      mayLift: true,
      presses: ['press-ada-1', 'press-ada-2']
    })
    await as(ADA).resume('umbra')
    expect((await as(BO).stopSign('umbra')).stop).toBeNull()
  })

  it('pressed again on a site that has not heard it is over, it is up again', async () => {
    await as(ADA).stop('umbra', 'press-ada-1')
    await as(ADA).resume('umbra')
    await as(ADA).stop('umbra', 'press-ada-1')
    // Once, however often it is sent.
    await as(ADA).stop('umbra', 'press-ada-1')
    const { stop } = await as(GM).stopSign('umbra')
    expect(stop).toMatchObject({ by: 'Ada' })
    expect(stop?.presses).toHaveLength(1)
    expect(alerts()).toHaveLength(2)
  })

  it('pressed again after its site took it down unheard, it is a new press', async () => {
    await as(ADA).stop('umbra', 'press-ada-1')
    await env.DB.prepare('UPDATE stop_signs SET created_at = created_at - 40').run()
    dt.mockImplementation(async ({ up }: StoppedInput) => ({
      ok: true,
      lifted: up.map(({ id }) => id).filter(id => id === 'press-ada-1')
    }))
    await as(ADA).stop('umbra')
    const { stop } = await as(GM).stopSign('umbra')
    expect(stop?.presses).toHaveLength(1)
    expect(stop?.presses).not.toContain('press-ada-1')
  })

  it('a lift that never arrived is found out from the site', async () => {
    await as(ADA).stop('umbra', 'press-ada-1')
    dt.mockResolvedValue({ ok: true, lifted: ['press-ada-1'] })
    await tellStops(bindings(), new Date(Math.ceil(Date.now() / 240_000) * 240_000))
    expect((await as(GM).stopSign('umbra')).stop).toBeNull()
  })

  it('an alert that never went is not sent once the pause is over', async () => {
    const answers = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL) =>
      String(input instanceof Request ? input.url : input).includes('umbra-chan')
        ? Response.json({ message: 'no' }, { status: 403 })
        : Response.json({ id: 'dm-1' })) as typeof fetch
    const { id } = await as(ADA).stop('umbra')
    globalThis.fetch = answers
    await as(ADA).resume('umbra')
    expect(await deliverStopSign(bindings(), id)).toMatchObject({ posted: false, postGaveUp: true })
    expect(alerts()).toEqual([])
  })

  it('the circle’s owner can take it down where the campaign has no GM, but reads no name', async () => {
    await env.DB.prepare("UPDATE campaign_members SET role = 'player'").run()
    await env.DB.prepare('UPDATE circles SET owner_user_id = ?').bind(GM).run()
    await as(ADA).stop('umbra')
    await as(BO).stop('umbra')
    const seen = (await as(GM).stopSign('umbra')).stop
    expect(seen).toMatchObject({ mayLift: true })
    expect(seen).not.toHaveProperty('by')
    await as(GM).resume('umbra')
    expect((await as(BO).stopSign('umbra')).stop).toBeNull()
  })

  it('somebody made GM since is not told who, here or on a site', async () => {
    await as(ADA).stop('umbra')
    await env.DB.prepare(
      "UPDATE campaign_members SET role = CASE user_id WHEN ?1 THEN 'gm' ELSE 'player' END"
    )
      .bind(BO)
      .run()
    const seen = (await as(BO).stopSign('umbra')).stop
    expect(seen).toMatchObject({ mayLift: true })
    expect(seen).not.toHaveProperty('by')
    expect((await as(GM).stopSign('umbra')).stop).not.toHaveProperty('by')
    await env.DB.prepare('UPDATE site_stops SET tried_at = 0').run()
    await tellSites(bindings(), { kind: 'campaign', id: 'umbra' })
    expect(lastTold(su)?.up).toMatchObject([{ name: '' }])
  })

  it('comes down on the sites when whoever pressed it deletes their account', async () => {
    await as(ADA).stop('umbra')
    await deleteUserData(bindings(), ADA as PersonId)
    await later()
    expect(lastTold(su)?.up).toEqual([])
  })

  it('says once in the channel that it is up, however many press, and once that it is down', async () => {
    await as(ADA).stop('umbra')
    await as(BO).stop('umbra')
    expect(alerts()).toHaveLength(1)
    await as(GM).resume('umbra')
    await drainJobs(bindings())
    await drainJobs(bindings())
    expect(alerts()).toHaveLength(2)
    expect(alerts()[1]).toContain('The X Card is down')
    expect(alerts().join()).not.toMatch(/Ada|Bo|Rowan/)
  })

  it('stays on the sites for a campaign with no channel of its own', async () => {
    await env.DB.prepare('UPDATE campaigns SET discord_channel_id = NULL').run()
    const pressed = await as(ADA).stop('umbra')
    expect(pressed).toMatchObject({ channel: false, posted: false, postGaveUp: true })
    expect(posts.filter(p => p.channel === 'sched-1')).toEqual([])
    expect(su).toHaveBeenCalled()
  })

  it('tells a site that was away again, as it is by then', async () => {
    su.mockRejectedValueOnce(new Error('away'))
    await as(ADA).stop('umbra')
    expect(await waiting()).toEqual([{ site: 'salvageunion' }])
    await later()
    expect(lastTold(su)?.up).toHaveLength(1)
    expect(await waiting()).toEqual([])
  })

  it('a site with no such campaign yet is told again, for a link made meanwhile', async () => {
    suLinked = async () => false
    await as(ADA).stop('umbra')
    // It hears nothing of who pressed until it is linked.
    expect(su).not.toHaveBeenCalled()
    expect(await waiting()).toEqual([{ site: 'salvageunion' }])
    suLinked = async () => true
    await later()
    expect(lastTold(su)?.up).toHaveLength(1)
    expect(await waiting()).toEqual([])
  })

  it('says which GM each name is for', async () => {
    await env.DB.prepare(
      "UPDATE campaign_members SET role = 'gm', joined_at = joined_at + 9 WHERE user_id = ?"
    )
      .bind(BO)
      .run()
    await as(ADA).stop('umbra')
    await as(GM).stop('umbra')
    expect(lastTold(dt)?.up).toMatchObject([
      { name: 'Ada', gm: { discordId: GM } },
      { name: 'Rowan', gm: { discordId: BO } }
    ])
  })

  it('sixty presses by one person come down together', async () => {
    const ids = Array.from({ length: 60 }, (_, i) => `press-ada-${i}`)
    await env.DB.batch(
      ids.map(id =>
        env.DB.prepare(
          "INSERT INTO stop_signs (id, game_kind, game_id, user_id) VALUES (?, 'campaign', 'umbra', ?)"
        ).bind(id, ADA)
      )
    )
    await as(GM).resume('umbra', ids)
    expect((await as(BO).stopSign('umbra')).stop).toBeNull()
  })

  it('says it is down once, taken down press by press', async () => {
    await as(ADA).stop('umbra', 'press-ada-1')
    await as(BO).stop('umbra', 'press-bo-1')
    await as(GM).resume('umbra', ['press-ada-1'])
    await as(GM).resume('umbra', ['press-bo-1'])
    await drainJobs(bindings())
    await drainJobs(bindings())
    expect(alerts().filter(said => said.includes('is down'))).toHaveLength(1)
  })

  it('says it is down once a visitor’s quiet press is over too, though that one had no alert', async () => {
    await addPerson('444444444444444444', 'Cy')
    const cy = '444444444444444444' as PersonId
    const game = (await gameFor(bindings(), 'umbra', {
      userId: ADA as PersonId,
      organiser: false
    }))!
    const press = () => pressStopSign(bindings(), game, cy, { visitor: true })
    const lift = () => liftStopSign(bindings(), game, cy, undefined, { visitor: true })
    for (let alerted = 0; alerted < 3; alerted += 1) {
      await press()
      await tellSites(bindings(), game)
      expect(lastTold(dt)?.up).toMatchObject([{ name: 'Cy (not on the roster)' }])
      await lift()
    }
    expect(await press()).toMatchObject({ posted: false })
    // Of a quiet one the game's sites aren't told who.
    await tellSites(bindings(), game)
    expect(lastTold(dt)?.up).toMatchObject([{ name: '', gm: null }])
    await drainJobs(bindings())
    expect(alerts().filter(said => said.includes('is down'))).toHaveLength(0)
    await lift()
    await drainJobs(bindings())
    expect(alerts().filter(said => said.includes('is down'))).toHaveLength(1)
  })

  it('says nothing for a quiet press long after a pause that ended', async () => {
    await as(ADA).stop('umbra', 'press-ada-1')
    await as(GM).resume('umbra')
    await drainJobs(bindings())
    const said = alerts().length
    await env.DB.prepare(
      'UPDATE stop_signs SET created_at = created_at - 18000, lifted_at = lifted_at - 18000'
    ).run()
    await env.DB.prepare('DELETE FROM publications').run()
    const cy = '444444444444444444' as PersonId
    await addPerson(cy, 'Cy')
    const game = (await gameFor(bindings(), 'umbra', {
      userId: ADA as PersonId,
      organiser: false
    }))!
    await env.DB.prepare(
      "INSERT INTO stop_signs (id, game_kind, game_id, user_id, visitor, quiet) VALUES ('quiet', 'campaign', 'umbra', ?, 1, 1)"
    )
      .bind(cy)
      .run()
    await liftStopSign(bindings(), game, cy, undefined, { visitor: true })
    await drainJobs(bindings())
    expect(alerts()).toHaveLength(said)
  })

  it('says it is down after all where Discord failed the first time', async () => {
    await as(ADA).stop('umbra')
    const discordNow = globalThis.fetch
    let failed = 0
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(init?.body).includes('is down') && failed++ === 0)
        return Response.json({ message: 'nope' }, { status: 503 })
      return discordNow(input, init)
    }) as typeof fetch
    await as(ADA).resume('umbra')
    await drainJobs(bindings())
    await env.DB.prepare('UPDATE jobs SET run_at = 0').run()
    await drainJobs(bindings())
    expect(alerts().filter(said => said.includes('is down'))).toHaveLength(1)
  })

  it('tells the channel it is over when whoever pressed deletes their account', async () => {
    await as(ADA).stop('umbra')
    await deleteUserData(bindings(), ADA as PersonId)
    await drainJobs(bindings())
    expect(alerts()[1]).toContain('The X Card is down')
  })

  it('is there for somebody whose place is a signup', async () => {
    await env.DB.prepare("UPDATE campaigns SET state = 'FORMING' WHERE id = 'umbra'").run()
    await env.DB.prepare('DELETE FROM campaign_members WHERE user_id = ?').bind(BO).run()
    await env.DB.prepare(
      "INSERT INTO signups (target_type, target_id, user_id, state) VALUES ('campaign_forming', 'umbra', ?, 'in')"
    )
      .bind(BO)
      .run()
    const game = await gameFor(bindings(), 'umbra', { userId: BO as PersonId, organiser: false })
    expect(await isIn(bindings(), game!, BO as PersonId)).toBe(true)
  })

  it('lets be a site that has no stop sign of Kith.town’s yet', async () => {
    su.mockRejectedValue(new TypeError('The RPC receiver does not implement the method "stopped".'))
    await as(ADA).stop('umbra')
    expect(await waiting()).toEqual([])
  })

  it('takes a site’s word for what was taken down there, and tells the others', async () => {
    su.mockResolvedValueOnce({ ok: true, lifted: ['press-ada-1', 'not-one'] })
    await as(ADA).stop('umbra', 'press-ada-1')
    expect((await as(GM).stopSign('umbra')).stop).toBeNull()
    expect(lastTold(dt)?.up).toEqual([])
    expect(await waiting()).toEqual([])
  })

  it('is nobody’s to see or press who can’t see the campaign', async () => {
    await env.DB.prepare("UPDATE campaigns SET visibility = 'organisers'").run()
    await addPerson('444444444444444444', 'Cy')
    const cy = as('444444444444444444')
    await expect(cy.stopSign('umbra')).rejects.toMatchObject({ status: 404 })
    await expect(cy.stop('umbra')).rejects.toMatchObject({ status: 404 })
  })
})
