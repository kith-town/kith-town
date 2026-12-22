import { personOfDiscord } from '../src/db/users.ts'
import type { DiscordId, PersonId } from '../src/people.ts'
import { rearm } from '../src/jobs/arm.ts'
import { placeJob } from '../src/jobs/place.ts'
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { VIEWER_HEADER, gatewayFetch } from '../src/gateway/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { joinForming } from '../src/campaigns/forming-signup.ts'
import { askedAt, seatedOnSites } from '../src/campaigns/seat-asks.ts'
import { settleUpcoming } from '../src/campaigns/starting.ts'
import { settlePlace } from '../src/campaigns/place.ts'
import { mergePeople } from '../src/people-move.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { askSiteAgain, syncSites } from '../src/site-seats.ts'
import { atTheDoor, checkLater } from '../src/hub/server-door.ts'
import type { SeatInput, UnseatInput } from '../src/sites.ts'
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
let unseats: { site: string; input: UnseatInput }[] = []
/** Who each site says is seated on its campaign linked to a Kith table. */
let vouched: string[] = []
/** Who runs the site's campaign there. */
let siteGm: string | null = 'gm-1'
let siteDown = false
const site = (name: string) =>
  ({
    seat: async (input: SeatInput) => {
      seats.push({ site: name, input })
      return { ok: true, url: `https://${name}.test/c/1` }
    },
    unseat: async (input: UnseatInput) => {
      unseats.push({ site: name, input })
      const seat = `${name}:${input.kithCampaignId}:${input.discordId}`
      vouched = vouched.filter(one => one !== seat)
      return { ok: true }
    },
    seated: async (input: { discordId: string; kithCampaignId: string }) => {
      if (siteDown) throw new Error('away')
      return {
        seated: vouched.includes(`${name}:${input.kithCampaignId}:${input.discordId}`),
        gm: siteGm
      }
    }
  }) as never

const bindings = () =>
  testEnv({ SALVAGEUNION: site('salvageunion'), DUALITY_TOWN: site('duality-town') })

const api = caller({ env: bindings, base: '/api/v1', settle: true })

async function viaSite(
  path: string,
  viewer: string,
  props: unknown = { site: 'salvageunion' },
  { method = 'PUT', body = {} }: { method?: string; body?: unknown } = {}
) {
  const ctx = createExecutionContext()
  const res = await gatewayFetch(
    new Request(`https://kith/v1${path}`, {
      method,
      headers: { 'content-type': 'application/json', [VIEWER_HEADER]: viewer },
      body: JSON.stringify(body)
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
  unseats = []
  vouched = [`salvageunion:hollowmere:${NEW}`]
  siteGm = 'gm-1'
  siteDown = false
  globalThis.fetch = (async () => Response.json({ roles: [] })) as typeof fetch
  for (const table of [
    'audit_log',
    'jobs',
    'attendance',
    'sessions',
    'campaign_invites',
    'seat_asks',
    'site_seats',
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
    expect(seats.every(s => s.input.invitedAt !== undefined)).toBe(true)
    // Following it again asks only a site that missed them the first time.
    seats = []
    vouched = ['salvageunion:hollowmere:p-1']
    const again = await api('POST', `/invites/${code}`, await as('p-1'), {})
    expect(await again.json()).toMatchObject({ outcome: 'already' })
    expect(seats.map(s => s.site)).toEqual(['duality-town'])
  })

  it('seats nobody on the sites who holds no seat here: its GM, or somebody waitlisted', async () => {
    const link = await api('GET', '/campaigns/forming/invite', await as('gm-1'))
    const { code } = (await link.json()) as { code: string }
    await api('POST', `/invites/${code}`, await as('gm-1'), {})
    await env.DB.prepare("UPDATE campaigns SET capacity = 0 WHERE id = 'forming'").run()
    const res = await api('POST', `/invites/${code}`, await as('p-1'), {})
    expect(await res.json()).toMatchObject({ outcome: 'waitlisted' })
    expect(seats).toEqual([])
  })

  it('seats a forming campaign’s invitee on the sites at once', async () => {
    const link = await api('GET', '/campaigns/forming/invite', await as('gm-1'))
    const { code } = (await link.json()) as { code: string }
    await api('POST', `/invites/${code}`, await as('p-1'), {})
    expect(seats.map(s => s.site).sort()).toEqual(['duality-town', 'salvageunion'])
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
    // No news to the others, one of which they may have left since.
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

  describe('leaving', () => {
    const LEAVE = '/campaigns/hollowmere/leave'
    /** What a site sends when they followed its invite just now, and when only their page opened. */
    const invited = { body: { invited: true } }
    const opened = { body: { invited: false } }
    const seat = (userId: string, campaignId = 'hollowmere') =>
      db(env).insert(schema.campaignMembers).values({ campaignId, userId, role: 'player' })
    const signUp = (userId: string, campaignId = 'forming') =>
      db(env).insert(schema.signups).values({
        targetType: 'campaign_forming',
        targetId: campaignId,
        userId,
        state: 'in'
      })
    const newcomer = () =>
      db(env)
        .insert(schema.users)
        .values({ ...bothIds(NEW), username: 'new', globalName: 'New', feedToken: 'tn' })
    const invite = async (campaignId = 'hollowmere') => {
      const link = await api('GET', `/campaigns/${campaignId}/invite`, await as('gm-1'))
      return ((await link.json()) as { code: string }).code
    }

    it('takes a player off here and on every site they sit on', async () => {
      await seat('p-1')
      vouched = ['salvageunion:hollowmere:p-1']
      expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(200)
      expect(await onKith('p-1')).toBeUndefined()
      expect(unseats).toEqual([
        {
          site: 'salvageunion',
          input: expect.objectContaining({
            discordId: 'p-1',
            kithCampaignId: 'hollowmere',
            gm: 'gm-1'
          })
        }
      ])
      // Their own leaving: an invite brings them back.
      expect((await api('POST', `/invites/${await invite()}`, await as('p-1'), {})).status).toBe(
        200
      )
      expect(await onKith('p-1')).toEqual({ role: 'player' })
    })

    it('refuses its GM, somebody not on it, and one that has ended', async () => {
      expect((await api('POST', LEAVE, await as('gm-1'), {})).status).toBe(409)
      expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(404)
      expect((await api('POST', '/campaigns/nowhere/leave', await as('p-1'), {})).status).toBe(404)
      await seat('p-1')
      await env.DB.prepare("UPDATE campaigns SET state = 'CONCLUDED' WHERE id = 'hollowmere'").run()
      expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(409)
      expect(unseats).toEqual([])
    })

    it('sticks when they leave a forming campaign on a site, whose start seats them nowhere', async () => {
      vouched = [`duality-town:forming:${NEW}`]
      await newcomer()
      await signUp(NEW)
      const site = { site: 'salvageunion' }
      const res = await viaSite('/campaigns/forming/leave', NEW, site, { method: 'POST' })
      expect(res.status).toBe(200)
      // Off the other site, never asked back of the one they left.
      expect(unseats.map(u => u.site)).toEqual(['duality-town'])
      await api('POST', '/campaigns/forming/transition', await as('gm-1'), { to: 'RUNNING' })
      expect(seats).toEqual([])
    })

    it('hears nothing of a leaving from a site that seats them again since', async () => {
      await newcomer()
      await signUp(NEW)
      const site = { site: 'salvageunion' }
      vouched = [`salvageunion:forming:${NEW}`]
      const leave = () => viaSite('/campaigns/forming/leave', NEW, site, { method: 'POST' })
      expect((await leave()).status).toBe(409)
      vouched = []
      expect((await leave()).status).toBe(200)
      // Nor does a site that can't be asked keep them here.
      siteDown = true
      expect((await leave()).status).toBe(404)
    })

    it('keeps out somebody the site’s GM took off, who runs this campaign too', async () => {
      await newcomer()
      await signUp(NEW)
      vouched = []
      const removed = { method: 'POST', body: { removed: true } }
      const site = { site: 'salvageunion' }
      siteGm = 'p-1'
      expect((await viaSite('/campaigns/forming/leave', NEW, site, removed)).status).toBe(403)
      siteGm = 'gm-1'
      expect((await viaSite('/campaigns/forming/leave', NEW, site, removed)).status).toBe(200)
      const back = await api('POST', `/invites/${await invite('forming')}`, await as(NEW), {})
      expect(back.status).toBe(409)
      // Only a site says so.
      await seat('p-1')
      expect((await api('POST', LEAVE, await as('p-1'), { removed: true })).status).toBe(403)
    })

    it('says so when the site could not be asked whether its GM did', async () => {
      await newcomer()
      await signUp(NEW)
      siteDown = true
      const res = await viaSite(
        '/campaigns/forming/leave',
        NEW,
        { site: 'salvageunion' },
        { method: 'POST', body: { removed: true } }
      )
      expect(res.status).toBe(500)
    })

    it('lets the site’s own invite bring back whoever its GM took off there', async () => {
      await newcomer()
      await seat(NEW)
      vouched = []
      const site = { site: 'salvageunion' }
      const removed = { method: 'POST', body: { removed: true } }
      expect((await viaSite(LEAVE, NEW, site, removed)).status).toBe(200)
      expect(await onKith(NEW)).toBeUndefined()
      vouched = [`salvageunion:hollowmere:${NEW}`, `duality-town:hollowmere:${NEW}`]
      // Not another site's, nor Kith's.
      const other = { site: 'duality-town' }
      expect((await viaSite('/campaigns/hollowmere/seat', NEW, other)).status).toBe(409)
      expect((await api('POST', `/invites/${await invite()}`, await as(NEW), {})).status).toBe(409)
      expect((await viaSite('/campaigns/hollowmere/seat', NEW, site, invited)).status).toBe(200)
      expect(await onKith(NEW)).toEqual({ role: 'player' })
    })

    it('gives up the signup they came by too, or the place held for them, once it started', async () => {
      await seat('p-1')
      await signUp('p-1', 'hollowmere')
      expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(200)
      await newcomer()
      await signUp(NEW, 'hollowmere')
      expect((await api('POST', LEAVE, await as(NEW), {})).status).toBe(200)
      const states = await db(env).select({ state: schema.signups.state }).from(schema.signups)
      expect(states).toEqual([{ state: 'out' }, { state: 'out' }])
      expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(404)
    })

    it('seats whoever moves up from the waitlist on the sites', async () => {
      await env.DB.prepare("UPDATE campaigns SET capacity = 1 WHERE id = 'forming'").run()
      await newcomer()
      await signUp('p-1')
      await api('POST', `/invites/${await invite('forming')}`, await as(NEW), {})
      expect(seats).toEqual([])
      await api('POST', '/campaigns/forming/leave', await as('p-1'), {})
      await drainJobs(bindings())
      // Asked as they joined the queue and as they left it; a site seats them once.
      expect([...new Set(seats.map(s => `${s.site}:${s.input.discordId}`))].sort()).toEqual([
        `duality-town:${NEW}`,
        `salvageunion:${NEW}`
      ])
    })

    it('forgets a removal once they are back on it, so their own leaving is just that', async () => {
      await newcomer()
      await signUp(NEW)
      vouched = []
      const site = { site: 'salvageunion' }
      const removed = { method: 'POST', body: { removed: true } }
      const code = await invite('forming')
      await viaSite('/campaigns/forming/leave', NEW, site, removed)
      vouched = [`salvageunion:forming:${NEW}`]
      expect((await viaSite('/campaigns/forming/seat', NEW, site, invited)).status).toBe(200)
      expect((await api('POST', `/invites/${code}`, await as(NEW), {})).status).toBe(200)
      expect((await api('POST', '/campaigns/forming/leave', await as(NEW), {})).status).toBe(200)
      expect((await api('POST', `/invites/${code}`, await as(NEW), {})).status).toBe(200)
    })

    it('lets nobody taken off sign themselves up again, and tells no site of mere Interest', async () => {
      await env.DB.prepare("UPDATE campaigns SET visibility = 'public' WHERE id = 'forming'").run()
      await newcomer()
      await signUp(NEW)
      const site = { site: 'salvageunion' }
      const removed = { method: 'POST', body: { removed: true } }
      vouched = []
      await viaSite('/campaigns/forming/leave', NEW, site, removed)
      const again = await api('PUT', '/campaigns/forming/signup', await as(NEW), { action: 'seat' })
      expect(again.status).toBe(409)

      vouched = ['duality-town:forming:p-1']
      for (const action of ['interested', 'out'])
        await api('PUT', '/campaigns/forming/signup', await as('p-1'), { action })
      await env.DB.prepare('DELETE FROM jobs WHERE payload LIKE ?').bind(`%${NEW}%`).run()
      await drainJobs(bindings())
      expect(unseats).toEqual([])
    })

    it('stays left when a site that still seats them opens its page', async () => {
      await newcomer()
      await seat(NEW)
      await signUp(NEW)
      siteDown = true
      for (const id of ['hollowmere', 'forming'])
        await api('POST', `/campaigns/${id}/leave`, await as(NEW), {})
      siteDown = false
      vouched = [`salvageunion:hollowmere:${NEW}`, `salvageunion:forming:${NEW}`]
      const site = { site: 'salvageunion' }
      for (const id of ['hollowmere', 'forming']) {
        expect((await viaSite(`/campaigns/${id}/seat`, NEW, site, opened)).status).toBe(409)
        expect((await viaSite(`/campaigns/${id}/seat`, NEW, site, invited)).status).toBe(200)
      }
    })

    it('guesses for a site that can’t say, or take anybody off, yet', async () => {
      await newcomer()
      const old = { ...(site('salvageunion') as object), unseat: undefined } as never
      const bound = testEnv({ SALVAGEUNION: old })
      const leaves = async () => {
        const call = caller({ env: () => bound, base: '/api/v1', settle: true })
        expect((await call('POST', LEAVE, await as(NEW), {})).status).toBe(200)
      }
      const unsaid = async () => (await viaSite('/campaigns/hollowmere/seat', NEW)).status
      // Still seated there when they left: only their page opened.
      await seat(NEW)
      await leaves()
      expect(await unsaid()).toBe(409)
      // Off it when they left, or before: its invite has seated them since.
      await env.DB.prepare('DELETE FROM audit_log').run()
      vouched = []
      await seat(NEW)
      await leaves()
      await env.DB.prepare('UPDATE jobs SET run_at = 0').run()
      await drainJobs(bound)
      vouched = [`salvageunion:hollowmere:${NEW}`]
      expect(await unsaid()).toBe(200)
    })

    it('takes a site’s word that they left there too, and its refusal to take them off', async () => {
      await newcomer()
      await seat(NEW)
      const no = async () => ({ ok: false, refusal: 'no' })
      const refuses = { ...(site('salvageunion') as object), unseat: no } as never
      const call = caller({
        env: () => testEnv({ SALVAGEUNION: refuses }),
        base: '/api/v1',
        settle: true
      })
      await call('POST', LEAVE, await as(NEW), {})
      // It has them still, so its page opened, by a site that can't say so, is no way back.
      expect((await viaSite('/campaigns/hollowmere/seat', NEW)).status).toBe(409)
      const post = { method: 'POST' }
      const seated = vouched
      vouched = []
      expect((await viaSite('/campaigns/hollowmere/leave', NEW, undefined, post)).status).toBe(404)
      vouched = seated
      expect((await viaSite('/campaigns/hollowmere/seat', NEW)).status).toBe(200)
    })

    it('takes them off the sites though they are Interested since', async () => {
      await env.DB.prepare("UPDATE campaigns SET visibility = 'public' WHERE id = 'forming'").run()
      await signUp('p-1')
      vouched = ['duality-town:forming:p-1']
      for (const action of ['out', 'interested'])
        await api('PUT', '/campaigns/forming/signup', await as('p-1'), { action })
      await drainJobs(bindings())
      expect(unseats.map(u => u.site)).toEqual(['duality-town'])
    })

    it('tells the other sites of a page only opened as just that', async () => {
      await newcomer()
      const site = { site: 'salvageunion' }
      expect((await viaSite('/campaigns/hollowmere/seat', NEW, site, opened)).status).toBe(200)
      expect(seats.map(s => [s.site, s.input.invitedAt !== undefined])).toEqual([
        ['duality-town', false]
      ])
    })

    it('stays left at a forming campaign though they are Interested since', async () => {
      await env.DB.prepare("UPDATE campaigns SET visibility = 'public' WHERE id = 'forming'").run()
      await newcomer()
      const other = '300000000000000077'
      await db(env)
        .insert(schema.users)
        .values({ ...bothIds(other), username: 'other', globalName: 'Other', feedToken: 'to' })
      await signUp(NEW)
      for (const action of ['out', 'interested'])
        await api('PUT', '/campaigns/forming/signup', await as(NEW), { action })
      await api('PUT', '/campaigns/forming/signup', await as(other), { action: 'interested' })
      vouched = [`salvageunion:forming:${NEW}`, `salvageunion:forming:${other}`]
      const opens = async (who: string) =>
        (await viaSite('/campaigns/forming/seat', who, { site: 'salvageunion' }, opened)).status
      expect(await opens(NEW)).toBe(409)
      // Only ever Interested here, and seated there: theirs to be seated here too.
      expect(await opens(other)).toBe(200)
    })

    it('leaves alone a site they sit on when they only queued here, or were held', async () => {
      await env.DB.prepare("UPDATE campaigns SET visibility = 'public' WHERE id = 'forming'").run()
      vouched = ['duality-town:forming:p-1']
      for (const state of ['waitlisted', 'in'] as const) {
        await db(env).delete(schema.signups)
        await signUp('p-1')
        await db(env).update(schema.signups).set({ state })
        await db(env).delete(schema.jobs)
        if (state === 'in')
          await env.DB.prepare(
            `INSERT INTO server_requests (user_id, circle_id, state) VALUES ('p-1', '${FIRST_CIRCLE_ID}', 'pending')`
          ).run()
        await rearm(db(env), [placeJob('p-1' as PersonId, 'forming', 'counted')])
        await api('PUT', '/campaigns/forming/signup', await as('p-1'), { action: 'out' })
        await drainJobs(bindings())
      }
      expect(unseats).toEqual([])
    })

    it('tells no site when somebody who only queued here leaves, or is taken off', async () => {
      vouched = ['duality-town:forming:p-1']
      const gone = [
        async () => api('POST', '/campaigns/forming/leave', await as('p-1'), {}),
        async () => api('DELETE', '/campaigns/forming/members/p-1', await as('gm-1'), {}),
        async () => api('DELETE', '/campaigns/forming/members/p-1', await as('gm-1'), {})
      ]
      for (const go of gone) {
        await db(env).delete(schema.signups)
        await signUp('p-1')
        await db(env)
          .update(schema.signups)
          .set({ state: go === gone[2] ? 'out' : 'waitlisted' })
        expect((await go()).status).toBe(200)
      }
      await drainJobs(bindings())
      expect(unseats).toEqual([])
    })

    it('says when they left, not when the site is told', async () => {
      await env.DB.prepare("UPDATE campaigns SET visibility = 'public' WHERE id = 'forming'").run()
      await signUp('p-1')
      await api('PUT', '/campaigns/forming/signup', await as('p-1'), { action: 'out' })
      await env.DB.prepare('UPDATE campaigns SET created_at = 500').run()
      await env.DB.prepare('UPDATE audit_log SET created_at = 1000').run()
      await api('PUT', '/campaigns/forming/signup', await as('p-1'), { action: 'interested' })
      vouched = ['duality-town:forming:p-1']
      await drainJobs(bindings())
      expect(unseats.map(u => u.input.leftAt)).toEqual([1000])
    })

    it('seats on the sites whoever a request that died had put on the roster', async () => {
      const unsettled = caller({ env: bindings, base: '/api/v1' })
      const put = await unsettled('PUT', '/campaigns/hollowmere/members/p-1', await as('gm-1'), {})
      expect(put.status).toBe(200)
      expect(seats).toEqual([])
      await drainJobs(bindings())
      expect(seats.map(s => s.site)).toEqual(['salvageunion', 'duality-town'])
    })

    it('takes off the sites somebody seated while Discord could not say they were outside', async () => {
      await signUp('p-1')
      await syncSites(bindings(), 'forming', 'p-1' as PersonId)
      expect(seats.map(s => s.site)).toEqual(['salvageunion', 'duality-town'])
      vouched = ['duality-town:forming:p-1']
      // Outside after all, and since then at the door of another campaign of the circle.
      await checkLater(env, 'p-1' as PersonId, FIRST_CIRCLE_ID)
      await env.DB.prepare(
        `INSERT INTO server_requests (user_id, circle_id, state) VALUES ('p-1', '${FIRST_CIRCLE_ID}', 'pending')`
      ).run()
      expect((await api('POST', '/campaigns/forming/leave', await as('p-1'), {})).status).toBe(200)
      expect(unseats.map(u => u.site)).toEqual(['duality-town'])
    })

    it('leaves whoever runs the site’s campaign on it, and minds its GM about somebody never here', async () => {
      siteGm = 'p-1'
      await db(env)
        .insert(schema.campaignMembers)
        .values({ campaignId: 'hollowmere', userId: 'p-1', role: 'gm' })
      vouched = ['duality-town:hollowmere:p-1']
      await rearm(db(env), [placeJob('p-1' as PersonId, 'hollowmere', 'gaveUp')])
      await drainJobs(bindings())
      expect(unseats).toEqual([])

      siteGm = 'gm-1'
      vouched = []
      await newcomer()
      const post = { method: 'POST', body: { removed: true } }
      const off = await viaSite('/campaigns/hollowmere/leave', NEW, undefined, post)
      expect(off.status).toBe(404)
      const back = await api('POST', `/invites/${await invite()}`, await as(NEW), {})
      expect(back.status).toBe(409)
    })

    it('has them back on the sites after a wait only if they asked for the place', async () => {
      for (const asked of [true, false]) {
        await db(env).delete(schema.jobs)
        await db(env).delete(schema.signups)
        await db(env).delete(schema.seatAsks)
        await joinForming(env, 'forming', 'p-1' as PersonId, 'seat', asked)
        await env.DB.prepare('UPDATE seat_asks SET asked_at = 1000').run()
        await drainJobs(bindings())
      }
      // As of when they asked, however late the sites hear.
      expect(seats.map(s => s.input.invitedAt)).toEqual([1000, 1000, undefined, undefined])
    })

    it('has them back on a site they left unheard, once they follow an invite again', async () => {
      const code = await invite()
      for (const id of [code, await invite('forming')]) {
        await api('POST', `/invites/${id}`, await as('p-1'), {})
        await env.DB.prepare('UPDATE seat_asks SET asked_at = 1000').run()
        seats = []
        await api('POST', `/invites/${id}`, await as('p-1'), {})
        expect(seats.map(s => (s.input.invitedAt ?? 0) > 1000)).toEqual([true, true])
      }
      // By another site's invite as by Kith's, but not by its page opened.
      await newcomer()
      await seat(NEW)
      for (const body of [opened, invited]) {
        seats = []
        const res = await viaSite('/campaigns/hollowmere/seat', NEW, { site: 'salvageunion' }, body)
        expect(await res.json()).toMatchObject({ outcome: 'already' })
        expect(seats.map(s => s.site)).toEqual(body === invited ? ['duality-town'] : [])
      }
    })

    it('keeps the later ask, and the sites that have them, when two of their accounts become one', async () => {
      const [from, to] = [NEW as string as PersonId, 'p-1' as PersonId]
      await newcomer()
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET discord_user_id = NULL WHERE discord_id = 'p-1'"),
        env.DB.prepare("INSERT INTO seat_asks VALUES ('forming', ?, 9), ('forming', ?, 5)").bind(
          from,
          to
        ),
        env.DB.prepare("INSERT INTO site_seats VALUES ('forming', ?, 'duality-town')").bind(from)
      ])
      await mergePeople(env, from, to, NEW as DiscordId)
      expect(await askedAt(env, 'forming', to)).toBe(9)
      expect(await seatedOnSites(env, 'forming', to, 'duality-town')).toBe(true)
    })

    it('knows somebody left as one of two accounts, and there as the other, is on it once they are one', async () => {
      const from = NEW as string as PersonId
      await newcomer()
      await signUp('p-1')
      await api('POST', '/campaigns/forming/leave', await as('p-1'), {})
      await env.DB.prepare("UPDATE users SET discord_user_id = NULL WHERE discord_id = 'p-1'").run()
      await signUp(from)
      // Off the waitlist only once they are one.
      await db(env)
        .update(schema.signups)
        .set({ state: 'waitlisted' })
        .where(eq(schema.signups.userId, from))
      await mergePeople(env, from, 'p-1' as PersonId, NEW as DiscordId)
      // Still in the queue, then let in.
      expect(await db(env).select({ state: schema.signups.state }).from(schema.signups)).toEqual([
        { state: 'waitlisted' }
      ])
      await db(env).update(schema.signups).set({ state: 'in' })
      vouched = [`salvageunion:forming:${NEW}`]
      const site = { site: 'salvageunion' }
      expect((await viaSite('/campaigns/forming/seat', NEW, site, opened)).status).toBe(200)
    })

    it('keeps a removal from a running campaign when their accounts become one', async () => {
      const from = NEW as string as PersonId
      await newcomer()
      await seat('p-1')
      await api('DELETE', '/campaigns/hollowmere/members/p-1', await as('gm-1'), {})
      // Signups outlived a removal once.
      await signUp('p-1', 'hollowmere')
      await env.DB.prepare("UPDATE users SET discord_user_id = NULL WHERE discord_id = 'p-1'").run()
      await mergePeople(env, from, 'p-1' as PersonId, NEW as DiscordId)
      const back = await api('POST', `/invites/${await invite()}`, await as(NEW), {})
      expect(back.status).toBe(409)
    })

    it('keeps a removal though they give up a signup left over from before it', async () => {
      await seat('p-1')
      await api('DELETE', '/campaigns/hollowmere/members/p-1', await as('gm-1'), {})
      await signUp('p-1', 'hollowmere')
      expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(200)
      expect((await api('POST', `/invites/${await invite()}`, await as('p-1'), {})).status).toBe(
        409
      )
      // But not at another campaign made under the same name since.
      await env.DB.prepare('UPDATE audit_log SET created_at = 1000').run()
      expect((await api('POST', `/invites/${await invite()}`, await as('p-1'), {})).status).toBe(
        200
      )
    })

    it('asks no door for somebody taken off who signs up again', async () => {
      await env.DB.prepare("UPDATE campaigns SET visibility = 'public' WHERE id = 'forming'").run()
      await signUp('p-1')
      await api('DELETE', '/campaigns/forming/members/p-1', await as('gm-1'), {})
      const again = await api('PUT', '/campaigns/forming/signup', await as('p-1'), {
        action: 'seat'
      })
      expect(again.status).toBe(409)
      expect(await db(env).select().from(schema.serverRequests)).toEqual([])
    })

    it('ends the signup too when the GM takes them off a forming campaign', async () => {
      await signUp('p-1')
      await seat('p-1', 'forming')
      vouched = ['salvageunion:forming:p-1']
      await api('DELETE', '/campaigns/forming/members/p-1', await as('gm-1'), {})
      expect(unseats.map(u => u.site)).toEqual(['salvageunion'])
      const { state } = (await db(env).select().from(schema.signups).get())!
      expect(state).toBe('out')
    })

    it('leaves no place to a GM taken off a forming campaign they had signed up to', async () => {
      await signUp('p-1')
      await db(env)
        .insert(schema.campaignMembers)
        .values({ campaignId: 'forming', userId: 'p-1', role: 'gm' })
      vouched = ['duality-town:forming:p-1']
      await api('DELETE', '/campaigns/forming/members/p-1', await as('gm-1'), {})
      await drainJobs(bindings())
      expect(await db(env).select({ state: schema.signups.state }).from(schema.signups)).toEqual([
        { state: 'out' }
      ])
      expect(seats).toEqual([])
      expect(unseats.map(u => u.site)).toEqual(['duality-town'])
    })

    it('takes whoever left before it ended, or is taken off since, off the sites of one that has', async () => {
      await seat('p-1')
      vouched = ['duality-town:hollowmere:p-1']
      siteDown = true
      await api('POST', LEAVE, await as('p-1'), {})
      siteDown = false
      await env.DB.batch([
        env.DB.prepare("UPDATE campaigns SET state = 'CONCLUDED' WHERE id = 'hollowmere'"),
        env.DB.prepare('UPDATE jobs SET run_at = 0')
      ])
      await drainJobs(bindings())
      // The seat's own job and the site's next try may both ask: once off is off.
      expect(new Set(unseats.map(u => u.site))).toEqual(new Set(['duality-town']))
    })

    it('seats by a site’s page whoever only withdrew their Interest once it had started', async () => {
      await newcomer()
      await db(env).insert(schema.signups).values({
        targetType: 'campaign_forming',
        targetId: 'hollowmere',
        userId: NEW,
        state: 'interested'
      })
      expect((await api('POST', LEAVE, await as(NEW), {})).status).toBe(200)
      const site = { site: 'salvageunion' }
      expect((await viaSite('/campaigns/hollowmere/seat', NEW, site, opened)).status).toBe(200)
    })

    it('drops the answers of a guest who was only signed up', async () => {
      await signUp('p-1', 'hollowmere')
      const startsAt = Math.floor(Date.now() / 1000) + 90_000
      await db(env)
        .insert(schema.sessions)
        .values({
          id: 'ahead',
          kind: 'campaign_session',
          campaignId: 'hollowmere',
          startsAt,
          endsAt: startsAt + 3600
        })
      await db(env)
        .insert(schema.attendance)
        .values({ sessionId: 'ahead', userId: 'p-1', intent: 'in' })
      expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(200)
      expect(await db(env).select().from(schema.attendance)).toEqual([])
    })

    it('knows their own leaving from being taken off once their account is gone', async () => {
      await seat('p-1')
      await api('POST', LEAVE, await as('p-1'), {})
      await env.DB.prepare('UPDATE audit_log SET actor_user_id = NULL').run()
      expect((await api('POST', `/invites/${await invite()}`, await as('p-1'), {})).status).toBe(
        200
      )
    })

    it('drops what they answered about sessions to come, and keeps what was played', async () => {
      await seat('p-1')
      const now = Math.floor(Date.now() / 1000)
      for (const [id, startsAt] of [
        ['played', now - 90_000],
        ['ahead', now + 90_000]
      ] as const) {
        await db(env)
          .insert(schema.sessions)
          .values({
            id,
            kind: 'campaign_session',
            campaignId: 'hollowmere',
            startsAt,
            endsAt: startsAt + 3600
          })
        await db(env)
          .insert(schema.attendance)
          .values({ sessionId: id, userId: 'p-1', intent: 'in' })
        await db(env)
          .insert(schema.datePolls)
          .values({
            id: `moved-${id}`,
            campaignId: 'hollowmere',
            targetSessionId: id,
            status: 'closed',
            openedBy: 'p-1'
          })
      }
      expect((await api('POST', LEAVE, await as('p-1'), {})).status).toBe(200)
      const polls = await db(env)
        .select({ id: schema.datePolls.id })
        .from(schema.datePolls)
        .where(eq(schema.datePolls.openedBy, 'p-1'))
      expect(polls).toEqual([{ id: 'moved-played' }])
      const left = await db(env).select({ id: schema.attendance.sessionId }).from(schema.attendance)
      expect(left).toEqual([{ id: 'played' }])
    })

    it('takes whoever the GM takes off here off the sites, and whoever un-signs up', async () => {
      await seat('p-1')
      vouched = ['salvageunion:hollowmere:p-1', 'duality-town:forming:p-1']
      await api('DELETE', '/campaigns/hollowmere/members/p-1', await as('gm-1'), {})
      expect(unseats.map(u => u.site)).toEqual(['salvageunion'])
      unseats = []
      await env.DB.prepare("UPDATE campaigns SET visibility = 'public' WHERE id = 'forming'").run()
      await signUp('p-1')
      const out = await api('PUT', '/campaigns/forming/signup', await as('p-1'), { action: 'out' })
      expect(out.status).toBe(200)
      await drainJobs(bindings())
      expect(unseats.map(u => u.site)).toEqual(['duality-town'])
    })
  })

  describe('a site that could not be reached', () => {
    const due = () => env.DB.prepare('UPDATE jobs SET run_at = 0').run()
    const away = () => {
      const down = { seated: async () => Promise.reject(new Error('away')) } as never
      return testEnv({ SALVAGEUNION: down, DUALITY_TOWN: site('duality-town') })
    }
    const join = async (bound: ReturnType<typeof bindings>) => {
      const link = await api('GET', '/campaigns/hollowmere/invite', await as('gm-1'))
      const { code } = (await link.json()) as { code: string }
      const down = caller({ env: () => bound, base: '/api/v1', settle: true })
      return down('POST', `/invites/${code}`, await as('p-1'), {})
    }

    it('is asked again later, and only that one', async () => {
      expect((await join(away())).status).toBe(200)
      expect(seats.map(s => s.site)).toEqual(['duality-town'])
      seats = []
      vouched = ['duality-town:hollowmere:p-1']
      await env.DB.prepare("DELETE FROM jobs WHERE kind = 'campaign.place'").run()
      await due()
      await drainJobs(bindings())
      expect(seats.map(s => [s.site, s.input.invitedAt !== undefined])).toEqual([
        ['salvageunion', true]
      ])
    })

    it('is asked for nobody who has left since', async () => {
      await join(away())
      seats = []
      await api('POST', '/campaigns/hollowmere/leave', await as('p-1'), {})
      await due()
      await drainJobs(bindings())
      expect(seats).toEqual([])
    })

    it('is asked to undo a seat that landed late, once they had left', async () => {
      const slow = {
        seated: async () => ({ seated: false, gm: 'gm-1' }),
        seat: async () => Promise.reject(new Error('too slow'))
      } as never
      await join(testEnv({ SALVAGEUNION: slow, DUALITY_TOWN: site('duality-town') }))
      await api('POST', '/campaigns/hollowmere/leave', await as('p-1'), {})
      await drainJobs(bindings())
      expect(unseats).toEqual([])
      vouched = ['salvageunion:hollowmere:p-1']
      await env.DB.prepare(
        "UPDATE jobs SET run_at = 0 WHERE id LIKE 'site.seat:%:counted:%' AND state = 'pending'"
      ).run()
      await env.DB.prepare('UPDATE audit_log SET created_at = 1000').run()
      await env.DB.prepare('UPDATE campaigns SET created_at = 500').run()
      await drainJobs(bindings())
      expect(unseats.map(u => u.site)).toEqual(['salvageunion'])
      // Since the seat landed, which was after they left.
      const { leftAt } = unseats[0]!.input
      expect(leftAt).toBeGreaterThan(1000)
      // But not since any seat its GM gave them later than that try.
      expect(leftAt).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 60)
    })

    it('undoes a seat that landed once they had left, whichever ask comes first', async () => {
      const seen = { seated: async () => ({ seated: false, gm: 'gm-1' }) }
      const seat = async () => Promise.reject(new Error('too slow'))
      const both = { DUALITY_TOWN: site('duality-town') }
      await join(testEnv({ SALVAGEUNION: { ...seen, seat } as never, ...both }))
      vouched = ['salvageunion:hollowmere:p-1']
      // Its seat is newer than their leaving, so the site keeps it, and says so.
      const keeps = {
        seated: async () => ({ seated: true, gm: 'gm-1' }),
        unseat: async () => ({ ok: true })
      } as never
      const leave = caller({
        env: () => testEnv({ SALVAGEUNION: keeps, ...both }),
        base: '/api/v1',
        settle: true
      })
      await leave('POST', '/campaigns/hollowmere/leave', await as('p-1'), {})
      expect(unseats.map(u => u.site)).not.toContain('salvageunion')
      await env.DB.prepare(
        "UPDATE jobs SET run_at = 0 WHERE id LIKE 'site.seat:%:counted:%' AND state = 'pending'"
      ).run()
      await drainJobs(bindings())
      expect(unseats.map(u => u.site)).toContain('salvageunion')
    })

    it('undoes a seat that landed late though the campaign has ended since', async () => {
      const slow = {
        seated: async () => ({ seated: false, gm: 'gm-1' }),
        seat: async () => Promise.reject(new Error('too slow'))
      } as never
      await join(testEnv({ SALVAGEUNION: slow, DUALITY_TOWN: site('duality-town') }))
      vouched = ['salvageunion:hollowmere:p-1']
      await env.DB.batch([
        env.DB.prepare("DELETE FROM campaign_members WHERE user_id = 'p-1'"),
        env.DB.prepare("UPDATE campaigns SET state = 'CONCLUDED' WHERE id = 'hollowmere'"),
        env.DB.prepare('DELETE FROM site_seats')
      ])
      await due()
      await drainJobs(bindings())
      expect(unseats.map(u => u.site)).toEqual(['salvageunion'])
    })

    it('knows a seat it asked for from another ask of the same second that never got there', async () => {
      await db(env)
        .insert(schema.campaignMembers)
        .values({ campaignId: 'hollowmere', userId: 'p-1', role: 'player' })
      const at = Math.floor(Date.now() / 1000)
      const ask = { campaignId: 'hollowmere', userId: 'p-1', site: 'salvageunion', at, step: 0 }
      const seat = async () => Promise.reject(new Error('too slow'))
      const seated = async () => ({ seated: false, gm: 'gm-1' })
      for (const slow of [{ seated: seat }, { seated, seat }])
        await askSiteAgain(testEnv({ SALVAGEUNION: slow as never }), { ...ask, change: 'counted' })
      const tried = await env.DB.prepare(
        "SELECT count(*) AS n FROM jobs WHERE json_extract(payload, '$.triedAt') IS NOT NULL"
      ).first()
      expect(tried).toEqual({ n: 1 })
    })

    it('has its next try waiting while it is asked, and none once it answers', async () => {
      const waiting = async () =>
        (await env.DB.prepare("SELECT 1 FROM jobs WHERE id LIKE 'site.seat:salvageunion:%'").all())
          .results.length
      let during = 0
      const answers = {
        seated: async () => ({ seated: false, gm: 'gm-1' }),
        seat: async () => {
          during = await waiting()
          return { ok: true }
        }
      } as never
      await db(env)
        .insert(schema.campaignMembers)
        .values({ campaignId: 'hollowmere', userId: 'p-1', role: 'player' })
      await syncSites(testEnv({ SALVAGEUNION: answers }), 'hollowmere', 'p-1' as PersonId)
      expect([during, await waiting()]).toEqual([1, 0])
    })

    it('is not taken to seat them still when only its answer to taking them off was lost', async () => {
      await join(bindings())
      vouched = ['salvageunion:hollowmere:p-1']
      const slow = {
        seated: async () => ({ seated: vouched.length > 0, gm: 'gm-1' }),
        unseat: async () => {
          vouched = []
          throw new Error('too slow')
        }
      } as never
      const bound = testEnv({ SALVAGEUNION: slow, DUALITY_TOWN: site('duality-town') })
      const slowly = caller({ env: () => bound, base: '/api/v1', settle: true })
      await slowly('POST', '/campaigns/hollowmere/leave', await as('p-1'), {})
      const noted = () => seatedOnSites(env, 'hollowmere', 'p-1' as PersonId, 'salvageunion')
      expect(await noted()).toBe(true)
      await due()
      await drainJobs(bindings())
      expect(await noted()).toBe(false)
    })

    it('is taken to have them still, when they left while it was away', async () => {
      await db(env)
        .insert(schema.users)
        .values({ ...bothIds(NEW), username: 'new', globalName: 'New', feedToken: 'tn' })
      await db(env)
        .insert(schema.campaignMembers)
        .values({ campaignId: 'hollowmere', userId: NEW, role: 'player' })
      const down = caller({ env: away, base: '/api/v1', settle: true })
      await down('POST', '/campaigns/hollowmere/leave', await as(NEW), {})
      // Back, it still seats them, and can't say that only their page opened.
      expect((await viaSite('/campaigns/hollowmere/seat', NEW)).status).toBe(409)
    })

    it('still takes off somebody whose data is gone from Kith since', async () => {
      await join(bindings())
      vouched = ['salvageunion:hollowmere:p-1']
      const down = caller({ env: away, base: '/api/v1', settle: true })
      await down('POST', '/campaigns/hollowmere/leave', await as('p-1'), {})
      await env.DB.prepare("DELETE FROM users WHERE discord_id = 'p-1'").run()
      await due()
      await drainJobs(bindings())
      expect(unseats.map(u => u.site)).toContain('salvageunion')
    })

    it('leaves nothing to ask again for a campaign deleted while it was asked', async () => {
      const deleted = {
        seated: async () => {
          await env.DB.prepare("DELETE FROM campaigns WHERE id = 'hollowmere'").run()
          throw new Error('timed out')
        }
      } as never
      await syncSites(testEnv({ SALVAGEUNION: deleted }), 'hollowmere', 'p-1' as PersonId, {
        change: 'gaveUp'
      })
      const kept = await env.DB.batch([
        env.DB.prepare("SELECT 1 FROM jobs WHERE kind = 'site.seat'"),
        env.DB.prepare('SELECT 1 FROM site_seats')
      ])
      expect(kept.map(rows => rows.results)).toEqual([[], []])
    })

    it('asks nothing for a later campaign of the same id', async () => {
      await db(env)
        .insert(schema.campaignMembers)
        .values({ campaignId: 'hollowmere', userId: 'p-1', role: 'player' })
      const now = Math.floor(Date.now() / 1000)
      const ask = (at: number) =>
        askSiteAgain(bindings(), {
          campaignId: 'hollowmere',
          userId: 'p-1',
          site: 'salvageunion',
          change: 'counted',
          at,
          step: 1
        })
      await ask(now - 3600)
      expect(seats).toEqual([])
      await ask(now + 1)
      expect(seats.map(s => s.site)).toEqual(['salvageunion'])
    })

    it('is given up on after a few tries', async () => {
      await join(away())
      for (let i = 0; i < 8; i++) {
        await due()
        await drainJobs(away())
      }
      const left = await env.DB.prepare(
        "SELECT count(*) AS n FROM jobs WHERE kind = 'site.seat' AND state <> 'done'"
      ).first<{ n: number }>()
      expect(left?.n).toBe(0)
    })
  })

  it('keeps the answer for a session under way of somebody who leaves, not the next', async () => {
    const now = Math.floor(Date.now() / 1000)
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: 'p-1', role: 'player' })
    for (const [id, starts] of [
      ['on', now - 3600],
      ['next', now + 86_400]
    ] as const)
      await env.DB.batch([
        env.DB.prepare(
          "INSERT INTO sessions (id, kind, campaign_id, starts_at, ends_at, state) VALUES (?, 'campaign_session', 'hollowmere', ?, ?, 'CONFIRMED')"
        ).bind(id, starts, starts + 7200),
        env.DB.prepare(
          "INSERT INTO attendance (session_id, user_id, intent) VALUES (?, 'p-1', 'in')"
        ).bind(id)
      ])
    expect((await api('POST', '/campaigns/hollowmere/leave', await as('p-1'), {})).status).toBe(200)
    const kept = await env.DB.prepare('SELECT session_id FROM attendance').all()
    expect(kept.results).toEqual([{ session_id: 'on' }])
  })

  it('settles nothing on a break, and settles it as the campaign is taken up again', async () => {
    const starts = Math.floor(Date.now() / 1000) + 86_400
    await env.DB.batch([
      env.DB.prepare("UPDATE campaigns SET state = 'HIATUS', quorum = 1 WHERE id = 'hollowmere'"),
      env.DB.prepare(
        "INSERT INTO sessions (id, kind, campaign_id, starts_at, ends_at, state) VALUES ('s', 'campaign_session', 'hollowmere', ?, ?, 'SCHEDULED')"
      ).bind(starts, starts + 3600),
      env.DB.prepare(
        "INSERT INTO attendance (session_id, user_id, intent) VALUES ('s', 'gm-1', 'in')"
      )
    ])
    const state = async () => {
      await settleUpcoming(bindings(), 'hollowmere', 'leave')
      return (await env.DB.prepare('SELECT state FROM sessions').first<{ state: string }>())?.state
    }
    expect(await state()).toBe('SCHEDULED')
    await env.DB.prepare("UPDATE campaigns SET state = 'RUNNING' WHERE id = 'hollowmere'").run()
    expect(await state()).toBe('CONFIRMED')
  })

  it('tells no site of a hidden campaign until its GM is back', async () => {
    await env.DB.prepare("UPDATE campaigns SET off_at = 1 WHERE id = 'hollowmere'").run()
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'hollowmere', userId: 'p-1', role: 'player' })
    await syncSites(bindings(), 'hollowmere', 'p-1', { change: 'counted' })
    expect(seats).toEqual([])
    await env.DB.batch([
      env.DB.prepare('UPDATE campaigns SET off_at = NULL'),
      env.DB.prepare('UPDATE jobs SET run_at = 0')
    ])
    await drainJobs(bindings())
    expect(seats.map(s => s.site)).toEqual(['salvageunion', 'duality-town'])
  })

  it('waits to seat somebody let in until they are in the server', async () => {
    await env.DB.prepare(
      `INSERT INTO server_requests (user_id, circle_id, state) VALUES ('p-1', '${FIRST_CIRCLE_ID}', 'approved')`
    ).run()
    await db(env).insert(schema.signups).values({
      targetType: 'campaign_forming',
      targetId: 'hollowmere',
      userId: 'p-1',
      state: 'in'
    })
    await settlePlace(bindings(), { userId: 'p-1', campaignId: 'hollowmere' })
    expect(await onKith('p-1')).toBeUndefined()
    await env.DB.prepare("UPDATE server_requests SET state = 'declined', joined_at = 1").run()
    await settlePlace(bindings(), { userId: 'p-1', campaignId: 'hollowmere' })
    expect(await onKith('p-1')).toBeUndefined()
    await env.DB.prepare("UPDATE server_requests SET state = 'approved'").run()
    await settlePlace(bindings(), { userId: 'p-1', campaignId: 'hollowmere' })
    expect(await onKith('p-1')).toEqual({ role: 'player' })
  })

  it('seats somebody let into the server after the campaign started without them', async () => {
    await env.DB.prepare(
      `INSERT INTO server_requests (user_id, circle_id, state) VALUES ('p-1', '${FIRST_CIRCLE_ID}', 'approved')`
    ).run()
    await db(env).insert(schema.signups).values({
      targetType: 'campaign_forming',
      targetId: 'hollowmere',
      userId: 'p-1',
      state: 'in',
      characterName: 'Vex'
    })
    const startsAt = Math.floor(Date.now() / 1000) + 86_400
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 'tomorrow',
        campaignId: 'hollowmere',
        kind: 'campaign_session',
        startsAt,
        endsAt: startsAt + 3600,
        state: 'SCHEDULED'
      })
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: 'tomorrow', userId: 'p-1', intent: 'out' })
    await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
    expect(await atTheDoor(bindings(), 'p-1' as never, FIRST_CIRCLE_ID)).toBe('member')
    await drainJobs(bindings())
    expect(await onKith('p-1')).toEqual({ role: 'player' })
    expect(seats.map(s => s.site).sort()).toEqual(['duality-town', 'salvageunion'])
    // The session they had said no to, as a guest, is on hold now.
    const met = await db(env).select({ state: schema.sessions.state }).from(schema.sessions)
    expect(met).toEqual([{ state: 'JEOPARDY' }])
  })
})
