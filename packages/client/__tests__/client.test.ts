import { describe, expect, test } from 'bun:test'
import doc from '../openapi.json'
import { KITH_VIEWER_HEADER, KithError, kithClient, kithGateway } from '../src/index'

type Seen = { method: string; url: string; headers: Headers; body: string }

function fake(status: number, answer: unknown, seen: Seen[] = []) {
  return {
    seen,
    fetch: async (request: Request): Promise<Response> => {
      seen.push({
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: await request.text()
      })
      return new Response(typeof answer === 'string' ? answer : JSON.stringify(answer), { status })
    }
  }
}

describe('kithClient', () => {
  test('reads from kith.town by default, ids escaped', async () => {
    const f = fake(200, { id: 'c1' })
    const client = kithClient({ fetch: f.fetch })
    await client.campaign('a/b c')
    expect(f.seen[0]).toMatchObject({
      method: 'GET',
      url: 'https://kith.town/api/v1/campaigns/a%2Fb%20c'
    })
  })

  test('writes JSON to the route the contract names', async () => {
    const f = fake(200, { intent: 'in', session: null })
    const client = kithClient({
      baseUrl: 'https://kith.test/api/v1/',
      fetch: f.fetch,
      headers: { 'x-a': '1', 'Content-Type': 'text/plain' }
    })
    expect(await client.rsvp('s1', { intent: 'in', note: 'late' })).toEqual({
      intent: 'in',
      session: null
    })
    const [sent] = f.seen
    expect(sent).toMatchObject({ method: 'PUT', url: 'https://kith.test/api/v1/sessions/s1/rsvp' })
    expect(sent?.headers.get('content-type')).toBe('application/json')
    expect(sent?.headers.get('x-a')).toBe('1')
    expect(JSON.parse(sent?.body ?? '')).toEqual({ intent: 'in', note: 'late' })
  })

  test('presses the Stop Sign with JSON, which Kith asks of every write', async () => {
    const answer = {
      id: 'p1',
      channel: true,
      posted: true,
      unconfirmed: false,
      emailed: true,
      gmReached: true,
      toldGm: true,
      postGaveUp: false,
      emailGaveUp: false
    }
    const f = fake(200, answer)
    const client = kithClient({ baseUrl: 'https://kith.test/api/v1', fetch: f.fetch })
    expect(await client.stop('camp/1')).toEqual(answer)
    expect(f.seen[0]).toMatchObject({
      method: 'POST',
      url: 'https://kith.test/api/v1/homes/camp%2F1/stop',
      body: '{}'
    })
    expect(f.seen[0]?.headers.get('content-type')).toBe('application/json')
    await client.stop('camp/1', 'press-01')
    expect(f.seen[1]?.body).toBe('{"id":"press-01"}')
  })

  test("puts the person's own character on a campaign", async () => {
    const f = fake(200, { ok: true })
    const client = kithClient({ baseUrl: 'https://kith.test/api/v1', fetch: f.fetch })
    expect(
      await client.character('camp/1', { name: 'Marlowe', sheetUrl: 'https://example.test/s' })
    ).toEqual({ ok: true })
    const [sent] = f.seen
    expect(sent).toMatchObject({
      method: 'PUT',
      url: 'https://kith.test/api/v1/homes/camp%2F1/character'
    })
    expect(JSON.parse(sent?.body ?? '')).toEqual({
      name: 'Marlowe',
      sheetUrl: 'https://example.test/s'
    })
  })

  test("asks for a site campaign's Kith side", async () => {
    const f = fake(201, { campaignId: 'the-salt-road' })
    const client = kithClient({ baseUrl: 'https://kith.test/api/v1', fetch: f.fetch })
    expect(await client.siteCampaign({ siteCampaignId: 'g-9', name: 'The Salt Road' })).toEqual({
      campaignId: 'the-salt-road'
    })
    const [sent] = f.seen
    expect(sent).toMatchObject({ method: 'POST', url: 'https://kith.test/api/v1/site-campaigns' })
    expect(JSON.parse(sent?.body ?? '')).toEqual({ siteCampaignId: 'g-9', name: 'The Salt Road' })
  })

  test('still takes a seat as sites asked for one before they could say', async () => {
    const f = fake(200, { campaignId: 'c1', outcome: 'seated' })
    await kithClient({ baseUrl: 'https://kith.test/api/v1', fetch: f.fetch }).seat('c1')
    expect(f.seen[0]?.body).toBe('{}')
    expect(f.seen[0]?.headers.get('content-type')).toBe('application/json')
  })

  test("takes a site's invitee's seat, saying they were invited", async () => {
    const f = fake(200, { campaignId: 'c/1', outcome: 'seated' })
    const client = kithClient({ baseUrl: 'https://kith.test/api/v1', fetch: f.fetch })
    expect(await client.seat('c/1', { invited: true })).toEqual({
      campaignId: 'c/1',
      outcome: 'seated'
    })
    const [sent] = f.seen
    expect(sent).toMatchObject({
      method: 'PUT',
      url: 'https://kith.test/api/v1/campaigns/c%2F1/seat',
      body: '{"invited":true}'
    })
    expect(sent?.headers.get('content-type')).toBe('application/json')
  })

  test('throws a refusal as a KithError with its code', async () => {
    const client = kithClient({
      fetch: fake(404, { error: { code: 'not_found', message: 'No such campaign.' } }).fetch
    })
    const error = await client.campaign('nope').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(KithError)
    expect(error).toMatchObject({ status: 404, code: 'not_found', message: 'No such campaign.' })
  })

  test('names something else in the way by its status', async () => {
    const gateway = await kithClient({ fetch: fake(502, '<html>Bad gateway</html>').fetch })
      .me()
      .catch((e: unknown) => e)
    expect(gateway).toMatchObject({ status: 502, code: 'internal' })
    const odd = await kithClient({
      fetch: fake(418, { error: { code: 'teapot', message: 'x' } }).fetch
    })
      .me()
      .catch((e: unknown) => e)
    expect(odd).toMatchObject({ status: 418, code: 'invalid' })
    const limited = await kithClient({ fetch: fake(429, '').fetch })
      .me()
      .catch((e: unknown) => e)
    expect(limited).toMatchObject({ status: 429, code: 'rate_limited' })
  })

  test('refuses a relative base off a page, rather than failing on every call', () => {
    expect(() => kithClient({ baseUrl: '/api/v1' })).toThrow(/relative baseUrl/)
  })
})

describe('the contract', () => {
  test('covers every route the client calls, and every error code it knows', async () => {
    const f = fake(200, {})
    const client = kithClient({ baseUrl: 'https://kith.test/api/v1', fetch: f.fetch })
    await Promise.all([
      client.me(),
      client.circle('x'),
      client.agenda(),
      client.campaigns(),
      client.campaign('x'),
      client.roster('x'),
      client.campaignSessions('x'),
      client.session('x'),
      client.poll('x'),
      client.rsvp('x', { intent: 'out' }),
      client.answerPoll('x', { dates: [] }),
      client.directory(),
      client.stop('x'),
      client.seat('x', { invited: true }),
      client.leave('x', { removed: true })
    ])
    const routes = doc.paths as Record<string, Record<string, unknown>>
    for (const sent of f.seen) {
      const path = new URL(sent.url).pathname
        .replace('/api/v1', '')
        .replace(/\/x(?=\/|$)/g, '/{id}')
      const route = routes[path] ?? routes[path.replace('{id}', '{slug}')]
      expect(route?.[sent.method.toLowerCase()], `${sent.method} ${path}`).toBeDefined()
    }
    const codes = doc.components.schemas.Error.properties.error.properties.code.enum
    for (const code of codes) {
      const known: unknown = await kithClient({
        fetch: fake(400, { error: { code, message: 'm' } }).fetch
      })
        .me()
        .catch((e: KithError) => e.code)
      expect(known).toBe(code)
    }
  })
})

describe('kithGateway', () => {
  test('calls the binding under /v1, naming the person', async () => {
    const f = fake(200, { campaigns: [] })
    await kithGateway({ fetch: f.fetch }, '300000000000000003').campaigns()
    expect(f.seen[0]?.url).toBe('https://kith/v1/campaigns')
    expect(f.seen[0]?.headers.get(KITH_VIEWER_HEADER)).toBe('300000000000000003')
  })

  test('names nobody when it is given nobody', async () => {
    const f = fake(200, { id: 'c1' })
    await kithGateway({ fetch: f.fetch }).campaign('c1')
    expect(f.seen[0]?.headers.has(KITH_VIEWER_HEADER)).toBe(false)
  })
})
