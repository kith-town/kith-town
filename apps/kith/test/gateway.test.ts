import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { KITH_VIEWER_HEADER } from '../../../packages/client/src/index.ts'
import { otherDoorRefusal } from '../src/api/doors.ts'
import { VIEWER_HEADER, gatewayRefusal, gatewayFetch, siteOf } from '../src/gateway/index.ts'
import worker, { KithGateway } from '../src/index.ts'
import { resetSettings } from './reset-settings.ts'
import { bothIds } from './rows.ts'

/**
 * KithGateway, the sister sites' door. What matters: it answers the same
 * `/v1`, through the same functions, for the person the site names; only a
 * site Kith knows gets in; and it takes a player's own answers but never
 * running a table.
 */
const ROWAN = '300000000000000003'
const ADA = '300000000000000001'
const STRANGER = '300000000000000009'
const MAIL_ACCOUNT = '5f0c9e2a-0000-4000-8000-00000000000a'
const MAIL = `account:${MAIL_ACCOUNT}`
const later = Math.floor(Date.now() / 1000) + 7 * 86_400

const gwEnv = () => ({ ...env, DISCORD_BOT_TOKEN: 'bot-token', PUBLIC_ORIGIN: 'https://kith.town' })

/** `env.DB`, counting its round trips: reads asked at once go as one. */
function countingTrips(): { DB: D1Database; trips: () => number } {
  let trips = 0
  let waiting: Promise<void> | undefined
  const trip = () => {
    waiting ??= new Promise(resolve => {
      setTimeout(() => {
        trips += 1
        waiting = undefined
        resolve()
      }, 2)
    })
    return waiting
  }
  const counted = <T extends object>(target: T): T =>
    new Proxy(target, {
      get(on, name) {
        const value: unknown = Reflect.get(on, name)
        if (typeof value !== 'function') return value
        if (name === 'prepare' || name === 'bind')
          return (...args: unknown[]) => counted(value.apply(on, args) as object)
        return async (...args: unknown[]) => {
          await trip()
          return value.apply(on, args)
        }
      }
    })
  return { DB: counted(env.DB), trips: () => trips }
}

async function call(
  path: string,
  init: RequestInit & { viewer?: string; props?: unknown; DB?: D1Database } = {}
) {
  const props = 'props' in init ? init.props : { site: 'salvageunion' }
  const headers = new Headers(init.headers)
  if (init.viewer) headers.set(VIEWER_HEADER, init.viewer)
  if (init.body) headers.set('content-type', 'application/json')
  const ctx = createExecutionContext()
  const res = await gatewayFetch(
    new Request(`https://kith/v1${path}`, { ...init, headers }),
    { ...gwEnv(), ...(init.DB ? { DB: init.DB } : {}) },
    ctx,
    props
  )
  await waitOnExecutionContext(ctx)
  return res
}

async function wipe() {
  for (const table of [
    'sign_in_accounts',
    'attendance',
    'sessions',
    'signups',
    'campaign_members',
    'campaigns',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
}

beforeEach(async () => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (/\/members\/\d+/.test(url)) return Response.json({ roles: [] })
    return new Response('unexpected', { status: 500 })
  }) as typeof fetch
  await wipe()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await db(env)
    .insert(schema.users)
    .values([
      { ...bothIds(ADA), username: 'ada', globalName: 'Ada', feedToken: 't-ada' },
      { ...bothIds(ROWAN), username: 'rowan', globalName: 'Rowan', feedToken: 't-rowan' }
    ])
  await db(env)
    .insert(schema.campaigns)
    .values([
      {
        id: 'umbra',
        name: 'Umbra',
        kind: 'run',
        state: 'RUNNING',
        visibility: 'public',
        circleId: FIRST_CIRCLE_ID
      },
      {
        id: 'quiet',
        name: 'Quiet',
        kind: 'run',
        state: 'RUNNING',
        visibility: 'members',
        circleId: FIRST_CIRCLE_ID
      }
    ])
  await db(env)
    .insert(schema.campaignMembers)
    .values([
      { campaignId: 'umbra', userId: ADA, role: 'gm' },
      { campaignId: 'umbra', userId: ROWAN, role: 'player', characterName: 'Wren' },
      { campaignId: 'quiet', userId: ROWAN, role: 'player' }
    ])
  await db(env)
    .insert(schema.sessions)
    .values([
      {
        id: 'u-next',
        kind: 'campaign_session',
        campaignId: 'umbra',
        startsAt: later,
        endsAt: later + 3600
      }
    ])
})

afterEach(async () => {
  await wipe()
})

describe('a campaign’s wiki, for its Wiki tab on a game site', () => {
  const WIKI = '/homes/umbra/wiki'
  const page = { title: 'Oda Marrow', kind: 'npc', summary: '', body: 'A guard.', pictureUrl: null }
  const send = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) })
  const add = async (viewer: string, more: object = {}): Promise<string> => {
    const added = await call(WIKI, { viewer, ...send('POST', { ...page, ...more }) })
    expect(added.status).toBe(201)
    return `${WIKI}/${((await added.json()) as { slug: string }).slug}`
  }

  it('lets everybody in it read and write, and only its GM hide and delete', async () => {
    const at = await add(ROWAN)
    const read = (await (await call(at, { viewer: ADA })).json()) as {
      id: string
      version: string
      body: string
    }
    expect(read.body).toBe('A guard.')
    const change = {
      ...page,
      body: 'A smith.',
      id: read.id,
      version: read.version,
      given: read.body
    }
    expect((await call(at, { viewer: ROWAN, ...send('PUT', change) })).status).toBe(200)
    // Begun from a save that isn't the last any more.
    expect((await call(at, { viewer: ADA, ...send('PUT', change) })).status).toBe(409)
    const saves = (await (await call(`${at}/history`, { viewer: ROWAN })).json()) as {
      edits: unknown[]
    }
    expect(saves.edits).toHaveLength(2)
    const hide = send('PUT', { hidden: true })
    expect((await call(`${at}/hidden`, { viewer: ROWAN, ...hide })).status).toBe(403)
    expect((await call(`${at}/hidden`, { viewer: ADA, ...hide })).status).toBe(200)
    expect((await call(at, { viewer: ROWAN })).status).toBe(404)
    const now = (await (await call(at, { viewer: ADA })).json()) as { version: string }
    const gone = send('DELETE', { id: read.id, version: now.version })
    expect((await call(at, { viewer: ADA, ...gone })).status).toBe(200)
  })

  it('never tells a player what the GM keeps', async () => {
    const at = await add(ADA, { gmNotes: 'She is the wolf.' })
    expect(await (await call(at, { viewer: ADA })).json()).toMatchObject({
      gmNotes: 'She is the wolf.'
    })
    expect(await (await call(at, { viewer: ROWAN })).text()).not.toContain('wolf')
  })

  it('has none for anybody else', async () => {
    await env.DB.prepare('DELETE FROM campaign_members WHERE user_id = ?').bind(ROWAN).run()
    expect((await call(WIKI, { viewer: ROWAN })).status).toBe(404)
    expect((await call(WIKI, { viewer: STRANGER })).status).toBe(401)
    expect((await call(WIKI)).status).toBe(401)
  })
})

describe('a campaign’s safety tools, for its Safety tab on a game site', () => {
  const LINES = '/homes/umbra/lines'
  const line = (kind: string, body: string) => ({
    method: 'POST',
    body: JSON.stringify({ kind, body })
  })

  it('lets the people in it read and add, and its GM change one and take it off', async () => {
    const added = await call(LINES, { viewer: ROWAN, ...line('line', 'Spiders') })
    expect(added.status).toBe(200)
    const { lines } = (await added.json()) as { lines: { id: string }[] }
    const at = `${LINES}/${lines[0]!.id}`
    const veil = { ...line('veil', 'Big spiders'), method: 'PUT' }
    expect((await call(at, { viewer: ROWAN, ...veil })).status).toBe(403)
    expect(await (await call(at, { viewer: ADA, ...veil })).json()).toMatchObject({
      lines: [{ kind: 'veil', body: 'Big spiders' }]
    })
    const one = { method: 'DELETE', body: '{}' }
    expect((await call(`${LINES}/${lines[0]!.id}`, { viewer: ROWAN, ...one })).status).toBe(403)
    expect(await (await call(LINES, { viewer: ADA })).json()).toMatchObject({ mayRemove: true })
    const gone = await call(`${LINES}/${lines[0]!.id}`, { viewer: ADA, ...one })
    expect(await gone.json()).toEqual({ lines: [], mayRemove: true })
  })

  it('has none for anybody else', async () => {
    // Somebody Kith knows, who isn't in this one.
    await env.DB.prepare('DELETE FROM campaign_members WHERE user_id = ?').bind(ROWAN).run()
    expect((await call(LINES, { viewer: ROWAN })).status).toBe(404)
    expect((await call(LINES, { viewer: STRANGER })).status).toBe(401)
    expect((await call(LINES)).status).toBe(401)
  })

  it('answers a members-only campaign’s player too', async () => {
    await env.DB.prepare("UPDATE campaigns SET visibility = 'members' WHERE id = 'umbra'").run()
    for (const what of ['lines', 'conduct'])
      expect((await call(`/homes/umbra/${what}`, { viewer: ROWAN })).status, what).toBe(200)
  })

  it('stays off the token door', () => {
    for (const method of ['GET', 'POST'])
      expect(otherDoorRefusal(method, LINES), method).not.toBeUndefined()
    for (const method of ['PUT', 'DELETE'])
      expect(otherDoorRefusal(method, `${LINES}/l1`), method).not.toBeUndefined()
    expect(gatewayRefusal('PUT', '/campaigns/umbra/conduct')).not.toBeUndefined()
  })
})

describe('who may come through', () => {
  it('lets in only a site Kith knows', async () => {
    expect(siteOf({ site: 'salvageunion' })).toBe('salvageunion')
    expect(siteOf({ site: 'duality-town' })).toBe('duality-town')
    for (const props of [undefined, {}, { site: 'elsewhere' }, { site: 7 }]) {
      const res = await call('/campaigns/umbra', { props })
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({
        error: { code: 'forbidden', message: expect.any(String) }
      })
    }
  })

  it('answers only under /v1', async () => {
    const ctx = createExecutionContext()
    const res = await gatewayFetch(
      new Request('https://kith/api/v1/campaigns/umbra'),
      gwEnv(),
      ctx,
      { site: 'salvageunion' }
    )
    expect(res.status).toBe(404)
    // Under /v1, only what a player reads gets through: anything else is refused before routing.
    expect((await call('/no-such-route')).status).toBe(403)
  })

  it('takes the viewer as a Discord id or a Kith.town account only', async () => {
    for (const viewer of ['ada', 'account:', 'account:a/b', 'test:abc']) {
      const res = await call('/me', { viewer })
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: { code: 'invalid', message: expect.any(String) } })
    }
  })

  it('relays a site’s own sign-in page to Kith.town’s accounts, as the site its binding names', async () => {
    const relay = async (route: string, body: unknown) => {
      const ctx = createExecutionContext()
      const res = await gatewayFetch(
        new Request(`https://kith/auth/relay/${route}/`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'relay-caller': '203.0.113.7' },
          body: JSON.stringify(body)
        }),
        gwEnv(),
        ctx,
        { site: 'salvageunion' }
      )
      await waitOnExecutionContext(ctx)
      return res
    }
    const wren = { email: 'wren@example.com', password: 'correct horse battery', name: 'Wren' }
    expect((await relay('sign-up', wren)).status).toBe(202)
    // Signs in nowhere until the address is confirmed.
    const early = await relay('sign-in', { ...wren, challenge: 'a'.repeat(64) })
    expect(early.status).toBe(403)
    const wrong = await relay('sign-in', {
      ...wren,
      password: 'nope nope',
      challenge: 'a'.repeat(64)
    })
    expect(wrong.status).toBe(401)
    expect((await relay('no-such-route', wren)).status).toBe(404)
  })

  it('answers the same when asked again beside the database, and nobody else there', async () => {
    const seen: Request[] = []
    const ctx = createExecutionContext()
    const here = { ...gwEnv(), CONSOLE_SESSION_SECRET: 'secret' }
    const withSelf = (self: (request: Request) => Response | Promise<Response>) =>
      ({ ...here, SELF: { fetch: self } }) as unknown as typeof env
    const site = withSelf(request => {
      seen.push(request.clone() as Request)
      return worker.fetch(request, here, ctx)
    })
    const ask = (on: typeof env, init: RequestInit = {}, path = '/v1/session') =>
      KithGateway.prototype.fetch.call(
        { env: on, ctx: { props: { site: 'salvageunion' }, waitUntil: () => {} } },
        new Request(`https://kith${path}`, { headers: { [VIEWER_HEADER]: ROWAN }, ...init })
      )
    const plain = await call('/session', { viewer: ROWAN })
    expect(await (await ask(site)).text()).toBe(await plain.text())
    expect(new URL(seen[0]!.url).pathname).toBe('/api/near/v1/session')

    // A write keeps its body, and a refusal its words.
    const body = JSON.stringify({ name: '' })
    const headers = { [VIEWER_HEADER]: ROWAN, 'content-type': 'application/json' }
    const refused = await ask(site, { method: 'POST', headers, body }, '/v1/site-campaigns')
    const direct = await call('/site-campaigns', { method: 'POST', viewer: ROWAN, body })
    expect([refused.status, await refused.text()]).toEqual([direct.status, await direct.text()])
    const wrote = seen[1]
    expect(wrote?.url).toContain('/api/near/')

    // One with no body still has none: a stop sign pressed by an older client.
    const press = '/homes/no-such-home/stop'
    const bare = await ask(site, { method: 'POST' }, `/v1${press}`)
    const pressed = await call(press, { method: 'POST', viewer: ROWAN })
    expect([bare.status, await bare.text()]).toEqual([pressed.status, await pressed.text()])
    seen.splice(1)

    // Changed in any part, late or made up, it is nobody's.
    const sent = seen[0]!
    const changed = (to: Record<string, string>, url = sent.url) =>
      new Request(url, { headers: { ...Object.fromEntries(sent.headers), ...to } })
    const [at, mac] = sent.headers.get('kith-near-mac')!.split('.')
    for (const forged of [
      changed({ [VIEWER_HEADER]: ADA }),
      changed({ 'kith-near-site': 'duality-town' }),
      changed({}, `${sent.url}?x=1`),
      changed({ 'kith-near-mac': `${Number(at) + 1}.${mac}` }),
      changed({ 'kith-near-mac': '' }),
      new Request('https://kith.town/api/near/v1/session', { headers: { [VIEWER_HEADER]: ROWAN } })
    ])
      expect((await worker.fetch(forged, here, ctx)).status).toBe(404)
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ['Date'] })
    expect((await worker.fetch(changed({}), here, ctx)).status).toBe(404)
    vi.useRealTimers()

    const swapped = new Request('https://kith/api/near/v1/site-campaigns', {
      method: 'POST',
      headers: wrote!.headers,
      body: JSON.stringify({ name: 'Other' })
    })
    expect((await worker.fetch(swapped, here, ctx)).status).toBe(404)

    // Not let in there, or asked of a version without it, it is answered where it was asked.
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const other = withSelf(request =>
      worker.fetch(request, { ...gwEnv(), CONSOLE_SESSION_SECRET: 'another' }, ctx)
    )
    expect((await ask(other)).status).toBe(200)
    expect((await ask(withSelf(() => new Response('{}', { status: 404 })))).status).toBe(200)
    expect(said).toHaveBeenCalledTimes(2)
    said.mockRestore()
  })

  it("is the Worker's KithGateway entrypoint", () => {
    expect(typeof KithGateway).toBe('function')
    expect(typeof KithGateway.prototype.fetch).toBe('function')
  })
})

describe('reads, as the person the site names', () => {
  it('answers who they are', async () => {
    const res = await call('/me', { viewer: ROWAN })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ user: { id: ROWAN, name: 'Rowan' } })
    expect((await call('/me')).status).toBe(401)
    expect((await call('/me', { viewer: STRANGER })).status).toBe(401)
  })

  it('answers somebody without Discord, as the site names them', async () => {
    await db(env).insert(schema.signInAccounts).values({
      accountId: MAIL_ACCOUNT,
      discordId: null,
      createdAt: 0,
      updatedAt: 0
    })
    await db(env)
      .insert(schema.users)
      .values({
        ...bothIds(MAIL_ACCOUNT),
        globalName: 'Mail',
        feedToken: 't-mail',
        dmState: 'closed',
        bot: 0
      })
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'quiet', userId: MAIL_ACCOUNT, role: 'player' })
    const res = await call('/me', { viewer: MAIL })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ user: { id: MAIL_ACCOUNT, name: 'Mail' } })
    expect((await call('/campaigns/quiet', { viewer: MAIL })).status).toBe(200)
  })

  it("reads a site's name for somebody as whoever they are here now", async () => {
    // Born by email, then attached Rowan's Discord here: the site still says account:<id>.
    await db(env).insert(schema.signInAccounts).values({
      accountId: MAIL_ACCOUNT,
      discordId: null,
      linkedDiscordId: ROWAN,
      createdAt: 0,
      updatedAt: 0
    })
    const res = await call('/me', { viewer: MAIL })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ user: { id: ROWAN } })
  })

  it('reads a name Kith has no sign-in account for as nobody', async () => {
    expect((await call('/me', { viewer: 'account:nobody' })).status).toBe(401)
    expect((await call('/campaigns/umbra', { viewer: 'account:nobody' })).status).toBe(200)
    expect((await call('/campaigns/quiet', { viewer: 'account:nobody' })).status).toBe(404)
  })

  it('keeps a members-only campaign to its members, as on kith.town', async () => {
    expect((await call('/campaigns/umbra')).status).toBe(200)
    expect((await call('/campaigns/quiet')).status).toBe(404)
    expect((await call('/campaigns/quiet', { viewer: ADA })).status).toBe(404)
    expect((await call('/campaigns/quiet', { viewer: ROWAN })).status).toBe(200)
  })

  it('links to kith.town, not to the binding', async () => {
    const res = await call('/campaigns/umbra', { viewer: ROWAN })
    expect(JSON.stringify(await res.json())).not.toContain('https://kith/')
  })
})

describe('writes', () => {
  it("takes a player's answer, through the same lock as the buttons", async () => {
    const res = await call('/sessions/u-next/rsvp', {
      method: 'PUT',
      viewer: ROWAN,
      body: JSON.stringify({ intent: 'out' })
    })
    expect(res.status).toBe(200)
    const row = await env.DB.prepare(
      `SELECT intent FROM attendance WHERE session_id = 'u-next' AND user_id = '${ROWAN}'`
    ).first<{ intent: string }>()
    expect(row?.intent).toBe('out')
  })

  it('refuses an answer for somebody not in the campaign, or nobody', async () => {
    expect(
      (
        await call('/sessions/u-next/rsvp', {
          method: 'PUT',
          viewer: STRANGER,
          body: JSON.stringify({ intent: 'in' })
        })
      ).status
    ).toBe(401)
    expect(
      (
        await call('/sessions/u-next/rsvp', {
          method: 'PUT',
          body: JSON.stringify({ intent: 'in' })
        })
      ).status
    ).toBe(401)
  })

  it('still wants JSON, though no origin is asked', async () => {
    const res = await call('/sessions/u-next/rsvp', {
      method: 'PUT',
      viewer: ROWAN,
      headers: { origin: 'https://salvageunion.io' },
      body: JSON.stringify({ intent: 'in' })
    })
    expect(res.status).toBe(200)
    const ctx = createExecutionContext()
    const form = await gatewayFetch(
      new Request('https://kith/v1/sessions/u-next/rsvp', {
        method: 'PUT',
        headers: { [VIEWER_HEADER]: ROWAN, 'content-type': 'application/x-www-form-urlencoded' },
        body: 'intent=in'
      }),
      gwEnv(),
      ctx,
      { site: 'salvageunion' }
    )
    expect(form.status).toBe(415)
  })

  it('never runs a campaign, even for its GM', async () => {
    for (const [method, path, body] of [
      ['PATCH', '/campaigns/umbra', { name: 'Mine now' }],
      ['POST', '/campaigns/umbra/transition', { to: 'PAUSED' }],
      ['PUT', `/campaigns/umbra/members/${STRANGER}`, { role: 'player' }],
      ['POST', '/sessions/u-next/cancel', {}],
      ['PUT', '/circles/kith/settings/timezone', { value: 'UTC' }]
    ] as const) {
      const res = await call(path, { method, viewer: ADA, body: JSON.stringify(body) })
      expect(res.status, `${method} ${path}`).toBe(403)
    }
    const umbra = await env.DB.prepare(
      "SELECT name, state FROM campaigns WHERE id = 'umbra'"
    ).first()
    expect(umbra).toEqual({ name: 'Umbra', state: 'RUNNING' })
  })

  it('shows nothing only whoever runs a campaign or circle reads, even to its GM', async () => {
    for (const path of [
      '/campaigns/umbra/plan',
      '/campaigns/umbra/members',
      '/campaigns/umbra/record',
      '/campaigns/umbra/words',
      '/sessions/u-next/plan',
      '/me/tables',
      '/me/inbox',
      '/circles/kith/settings',
      '/circles/kith/changes',
      '/circles/kith/door',
      '/circles/kith/organisers'
    ]) {
      expect((await call(path, { viewer: ADA })).status, path).toBe(403)
    }
  })

  it('answers a campaign with its sessions, the read a site’s Kith.town section makes', async () => {
    const res = await call('/campaigns/umbra/table', { viewer: ADA })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ campaign: { id: 'umbra' }, sessions: {} })
  })

  it('answers that read in few trips to the database, which may be an ocean away', async () => {
    const { DB, trips } = countingTrips()
    expect((await call('/campaigns/umbra/table', { viewer: ADA, DB })).status).toBe(200)
    // One read after another it was 34, and a site linking a campaign timed out.
    expect(trips()).toBeLessThanOrEqual(12)
  })

  it('reads its person from the header @kithtown/client sends', () => {
    expect(VIEWER_HEADER).toBe(KITH_VIEWER_HEADER)
  })

  it('lists every write it takes', () => {
    expect(gatewayRefusal('GET', '/campaigns/c')).toBeUndefined()
    expect(gatewayRefusal('GET', '/circle-pages/thursday-mechs')).toBeUndefined()
    expect(gatewayRefusal('GET', '/anything')).not.toBeUndefined()
    expect(gatewayRefusal('PUT', '/polls/p/response')).toBeUndefined()
    expect(gatewayRefusal('PUT', '/campaigns/c/signup')).toBeUndefined()
    expect(gatewayRefusal('POST', '/homes/h/stop')).toBeUndefined()
    expect(gatewayRefusal('PUT', '/homes/h/character')).toBeUndefined()
    expect(gatewayRefusal('GET', '/me/waiting')).toBeUndefined()
    expect(gatewayRefusal('GET', '/me/hearing')).toBeUndefined()
    expect(gatewayRefusal('PUT', '/me/hearing')).toBeUndefined()
    expect(gatewayRefusal('PUT', '/me/email-reminders')).not.toBeUndefined()
    expect(gatewayRefusal('PUT', '/sessions/s/rsvp/extra')).not.toBeUndefined()
    expect(gatewayRefusal('DELETE', '/campaigns/c/members/u')).not.toBeUndefined()
  })
})
