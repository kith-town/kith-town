import { personOfDiscord } from '../src/db/users.ts'
import type { DiscordId } from '../src/people.ts'
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { VIEWER_HEADER, gatewayFetch } from '../src/gateway/index.ts'
import type { SeatInput } from '../src/sites.ts'
import { resetSettings } from './reset-settings.ts'
import { as, caller, testEnv } from './helpers.ts'
import { bothIds } from './rows.ts'

/**
 * One invite path: a seat taken on Kith (its invite, its Party tab) is taken
 * on every linked game site's campaign too, and a site's own invite, followed
 * there, seats its player on Kith through the gateway, and on the other sites.
 */
const app = createApp()
const NEW = '300000000000000001'

let seats: { site: string; input: SeatInput }[] = []
/** Who each site says is seated on its campaign linked to a Kith table. */
let vouched: string[] = []
/** Who runs the site's campaign there. */
let siteGm: string | null = 'gm-1'
const site = (name: string) =>
  ({
    seat: async (input: SeatInput) => {
      seats.push({ site: name, input })
      return { ok: true, url: `https://${name}.test/c/1` }
    },
    seated: async (input: { discordId: string; kithCampaignId: string }) => ({
      seated: vouched.includes(`${name}:${input.kithCampaignId}:${input.discordId}`),
      gm: siteGm
    })
  }) as never

const bindings = () =>
  testEnv({ SALVAGEUNION: site('salvageunion'), DUALITY_TOWN: site('duality-town') })

const api = caller({ env: bindings, base: '/api/v1', settle: true })

async function viaSite(path: string, viewer: string, props: unknown = { site: 'salvageunion' }) {
  const ctx = createExecutionContext()
  const res = await gatewayFetch(
    new Request(`https://kith/v1${path}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', [VIEWER_HEADER]: viewer },
      body: '{}'
    }),
    bindings(),
    ctx,
    props
  )
  await waitOnExecutionContext(ctx)
  return res
}

async function onKith(discordId: string) {
  const userId = await personOfDiscord(env, discordId as DiscordId)
  return db(env)
    .select({ role: schema.campaignMembers.role })
    .from(schema.campaignMembers)
    .where(
      and(
        eq(schema.campaignMembers.campaignId, 'hollowmere'),
        eq(schema.campaignMembers.userId, userId)
      )
    )
    .get()
}

beforeEach(async () => {
  seats = []
  vouched = [`salvageunion:hollowmere:${NEW}`]
  siteGm = 'gm-1'
  globalThis.fetch = (async () => Response.json({ roles: [] })) as typeof fetch
  for (const table of [
    'audit_log',
    'campaign_invites',
    'server_requests',
    'signups',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  for (const id of ['gm-1', 'p-1']) {
    await db(env)
      .insert(schema.users)
      .values({ ...bothIds(id), username: `u${id}`, globalName: `Name ${id}`, feedToken: `t${id}` })
  }
  await db(env)
    .insert(schema.campaigns)
    .values([
      {
        id: 'hollowmere',
        name: 'Hollowmere',
        kind: 'run',
        circleId: FIRST_CIRCLE_ID,
        state: 'RUNNING'
      },
      { id: 'forming', name: 'Forming', kind: 'run', circleId: FIRST_CIRCLE_ID, state: 'FORMING' }
    ])
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'hollowmere', userId: 'gm-1', role: 'gm' },
      { campaignId: 'forming', userId: 'gm-1', role: 'gm' }
    ])
})

describe('one invite path through Kith', () => {
  it('seats a player who follows a Kith invite on every linked site too', async () => {
    const link = await api('GET', '/campaigns/hollowmere/invite', await as('gm-1'))
    const { code } = (await link.json()) as { code: string }
    expect((await api('POST', `/invites/${code}`, await as('p-1'), {})).status).toBe(200)
    expect(seats.map(s => s.site).sort()).toEqual(['duality-town', 'salvageunion'])
    expect(seats[0]!.input).toMatchObject({
      discordId: 'p-1',
      username: 'up-1',
      name: 'Name p-1',
      kithCampaignId: 'hollowmere'
    })
    // Following it again seats nobody anywhere new.
    seats = []
    await api('POST', `/invites/${code}`, await as('p-1'), {})
    expect(seats).toEqual([])
  })

  it("leaves a forming campaign's signups to Kith until it starts", async () => {
    const link = await api('GET', '/campaigns/forming/invite', await as('gm-1'))
    const { code } = (await link.json()) as { code: string }
    await api('POST', `/invites/${code}`, await as('p-1'), {})
    expect(seats).toEqual([])
  })

  it('seats a new player the GM adds on the Party tab on the sites, but not a ghost or a GM', async () => {
    await api('PUT', '/campaigns/hollowmere/members/p-1', await as('gm-1'), { role: 'player' })
    expect(seats.map(s => s.input.discordId)).toEqual(['p-1', 'p-1'])
    seats = []
    await api('PUT', '/campaigns/hollowmere/members/p-1', await as('gm-1'), { characterName: 'V' })
    await api('PUT', `/campaigns/hollowmere/members/${NEW}`, await as('gm-1'), { ghost: true })
    await api('PUT', '/campaigns/hollowmere/members/300000000000000002', await as('gm-1'), {
      role: 'gm'
    })
    expect(seats).toEqual([])
    // A ghost brought back, or a GM made a player, is playing now: on the sites too.
    await api('PUT', `/campaigns/hollowmere/members/${NEW}`, await as('gm-1'), { ghost: false })
    await api('PUT', '/campaigns/hollowmere/members/300000000000000002', await as('gm-1'), {
      role: 'player'
    })
    // A site that has them seated already is not asked again.
    expect(seats.map(s => `${s.site}:${s.input.discordId}`)).toEqual([
      `duality-town:${NEW}`,
      'salvageunion:300000000000000002',
      'duality-town:300000000000000002'
    ])
  })

  it('seats only in a site campaign whose GM there runs this campaign here, and names that GM', async () => {
    await api('PUT', '/campaigns/hollowmere/members/p-1', await as('gm-1'), { role: 'player' })
    expect(seats.map(s => s.input.gm)).toEqual(['gm-1', 'gm-1'])
    seats = []
    for (const gm of ['p-1', null]) {
      siteGm = gm
      await api('DELETE', '/campaigns/hollowmere/members/p-1', await as('gm-1'), {})
      await api('PUT', '/campaigns/hollowmere/members/p-1', await as('gm-1'), { role: 'player' })
    }
    expect(seats).toEqual([])
    siteGm = 'gm-1'
    await api('DELETE', '/campaigns/hollowmere/members/p-1', await as('gm-1'), {})
    await api('PUT', '/campaigns/hollowmere/members/p-1', await as('gm-1'), { role: 'player' })
    expect(seats).toHaveLength(2)
  })

  it('seats nobody on the sites for a test campaign', async () => {
    await env.DB.prepare("UPDATE campaigns SET staging = 1 WHERE id = 'hollowmere'").run()
    await api('PUT', '/campaigns/hollowmere/members/p-1', await as('gm-1'), { role: 'player' })
    expect(seats).toEqual([])
  })

  it("seats a forming campaign's signups on the sites once it starts", async () => {
    await db(env)
      .insert(schema.signups)
      .values([
        { targetType: 'campaign_forming', targetId: 'forming', userId: 'p-1', state: 'in' },
        // Its GM, signed up too, stays its GM: not a player on the sites.
        { targetType: 'campaign_forming', targetId: 'forming', userId: 'gm-1', state: 'in' }
      ])
    const res = await api('POST', '/campaigns/forming/transition', await as('gm-1'), {
      to: 'RUNNING'
    })
    expect(res.status).toBe(200)
    expect(seats.map(s => [s.site, s.input.discordId]).sort()).toEqual([
      ['duality-town', 'p-1'],
      ['salvageunion', 'p-1']
    ])
  })

  it("takes no seat once the site campaign's GM no longer runs the Kith campaign", async () => {
    siteGm = 'p-1'
    expect((await viaSite('/campaigns/hollowmere/seat', NEW)).status).toBe(404)
    siteGm = null
    expect((await viaSite('/campaigns/hollowmere/seat', NEW)).status).toBe(404)
    expect(await onKith(NEW)).toBeUndefined()
  })

  it('takes no seat from a site that has nobody seated there', async () => {
    vouched = []
    expect((await viaSite('/campaigns/hollowmere/seat', NEW)).status).toBe(404)
    expect(await onKith(NEW)).toBeUndefined()
  })

  it("seats a site's own invitee on Kith, and on the other sites only", async () => {
    const res = await viaSite('/campaigns/hollowmere/seat', NEW)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ campaignId: 'hollowmere', outcome: 'seated' })
    expect(await onKith(NEW)).toEqual({ role: 'player' })
    expect(seats.map(s => s.site)).toEqual(['duality-town'])
    seats = []
    expect(await (await viaSite('/campaigns/hollowmere/seat', NEW)).json()).toMatchObject({
      outcome: 'already'
    })
    expect(seats).toEqual([])
  })

  it('refuses a seat from any door but a game site’s', async () => {
    expect((await api('PUT', '/campaigns/hollowmere/seat', await as('p-1'), {})).status).toBe(403)
    expect((await viaSite('/campaigns/hollowmere/seat', NEW, { site: 'elsewhere' })).status).toBe(
      403
    )
    expect(await onKith('p-1')).toBeUndefined()
  })

  it('refuses a seat in a campaign that has ended, or no such campaign', async () => {
    await env.DB.prepare("UPDATE campaigns SET state = 'CONCLUDED' WHERE id = 'hollowmere'").run()
    expect((await viaSite('/campaigns/hollowmere/seat', NEW)).status).toBe(409)
    expect((await viaSite('/campaigns/nowhere/seat', NEW)).status).toBe(404)
    expect(await onKith(NEW)).toBeUndefined()
  })

  it('keeps the seat on Kith when a site is away', async () => {
    const away = {
      ...bindings(),
      SALVAGEUNION: {
        seat: async () => {
          throw new Error('away')
        }
      } as never
    }
    const ctx = createExecutionContext()
    const link = await api('GET', '/campaigns/hollowmere/invite', await as('gm-1'))
    const { code } = (await link.json()) as { code: string }
    const res = await app.fetch(
      new Request(`https://kith.test/api/v1/invites/${code}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: await as('p-1') },
        body: '{}'
      }),
      away,
      ctx
    )
    await waitOnExecutionContext(ctx)
    expect(res.status).toBe(200)
    expect(await onKith('p-1')).toEqual({ role: 'player' })
    expect(seats.map(s => s.site)).toEqual(['duality-town'])
  })
})
