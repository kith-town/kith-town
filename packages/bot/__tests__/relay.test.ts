import { describe, expect, test } from 'bun:test'
import {
  ALERT_POST_MAX,
  EVENT_LINE_MAX,
  EVENTS_POST_MAX_CHARS,
  EVENTS_POST_MAX_LINES,
  RELAY_POST_ALERT_PATH,
  RELAY_POST_EVENTS_PATH,
  RELAY_POST_STOP_PATH,
  alertText,
  createRelay,
  eventLines,
  postToChannel,
  postToWebhook,
  relayAnswer,
  relayClient,
  relayUrl
} from '../src/relay'
import type { RelayBinding, RelayDesign } from '../src/relay'

const CHANNEL = '123456789012345678'

interface Sent {
  readonly url: string
  readonly auth: string
  readonly body: Record<string, unknown>
}

/** A fake Discord: records each post and answers with `status` (an id on success). */
function fakeDiscord(status = 200, code?: number): { sent: Sent[]; fetch: typeof fetch } {
  const sent: Sent[] = []
  const fake = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    expect(new Headers(init?.headers).get('User-Agent')).toStartWith('DiscordBot (')
    sent.push({
      url: String(input),
      auth: new Headers(init?.headers).get('Authorization') ?? '',
      body: JSON.parse(String(init?.body))
    })
    return status === 200
      ? Response.json({ id: '999' })
      : Response.json({ code: code ?? 0, message: 'no' }, { status })
  }
  return { sent, fetch: fake as typeof fetch }
}

// An invented game's design: plain content, so the tests read what was posted.
const design: RelayDesign = {
  stop: ({ game }) => ({ content: `STOP ${game ?? 'table'}` }),
  alert: ({ message }) => ({ content: `ALERT ${message}` }),
  events: ({ game, lines }) => ({ content: [...(game ? [game] : []), ...lines].join('\n') })
}

function call(path: string, body: unknown, method = 'POST'): Request {
  return new Request(relayUrl(path), {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify(body) } : {})
  })
}

describe('postToChannel', () => {
  test('posts with the bot token, pinging nobody, and answers the id', async () => {
    const discord = fakeDiscord()
    const result = await postToChannel('tok', CHANNEL, { content: '@everyone hi' }, discord)
    expect(result).toEqual({ ok: true, messageId: '999' })
    expect(discord.sent[0]?.url).toBe(`https://discord.com/api/v10/channels/${CHANNEL}/messages`)
    expect(discord.sent[0]?.auth).toBe('Bot tok')
    expect(discord.sent[0]?.body).toEqual({
      content: '@everyone hi',
      allowed_mentions: { parse: [] }
    })
  })

  test("words Discord's refusals for whoever posted", async () => {
    const gone = await postToChannel('t', CHANNEL, {}, fakeDiscord(404, 10003))
    expect(gone).toEqual({ ok: false, status: 404, message: 'The bound channel no longer exists.' })
    const barred = await postToChannel('t', CHANNEL, {}, fakeDiscord(403, 50013))
    expect(barred.ok === false && barred.message).toContain('cannot post')
    const busy = await postToChannel('t', CHANNEL, {}, fakeDiscord(429))
    expect(busy.ok === false && busy.message).toContain('rate-limiting')
  })

  test('refuses anything but a channel id, without calling Discord', async () => {
    const discord = fakeDiscord()
    const result = await postToChannel('t', '../../guilds/1', {}, discord)
    expect(result).toEqual({
      ok: false,
      status: null,
      message: 'That channel cannot be posted to.'
    })
    expect(discord.sent).toHaveLength(0)
  })

  test('an unreachable Discord is a failure, told to onError', async () => {
    const errors: unknown[] = []
    const result = await postToChannel(
      't',
      CHANNEL,
      {},
      {
        fetch: (() => Promise.reject(new Error('down'))) as unknown as typeof fetch,
        onError: e => errors.push(e)
      }
    )
    expect(result).toEqual({ ok: false, status: null, message: 'Discord could not be reached.' })
    expect(errors).toHaveLength(1)
  })
})

describe('alertText and eventLines', () => {
  test('an alert is trimmed and capped', () => {
    expect(alertText('  hi  ')).toBe('hi')
    const long = alertText('x'.repeat(3000))
    expect(long).toHaveLength(ALERT_POST_MAX)
    expect(long.endsWith('…')).toBe(true)
  })

  test('events are flattened, escaped, capped and counted', () => {
    expect(eventLines(['a\n  b', '  ', '*bold*'])).toEqual(['a b', '\\*bold\\*'])
    expect(eventLines(['y'.repeat(300)])[0]).toHaveLength(EVENT_LINE_MAX)
    const burst = eventLines(Array.from({ length: 15 }, (_, i) => `line ${i}`))
    expect(burst).toHaveLength(EVENTS_POST_MAX_LINES + 1)
    expect(burst.at(-1)).toBe('and 3 more')
    const long = eventLines(Array.from({ length: 12 }, () => 'z'.repeat(300)))
    expect(long.slice(0, -1).join('\n').length).toBeLessThanOrEqual(EVENTS_POST_MAX_CHARS)
    expect(long.at(-1)).toBe(`and ${12 - (long.length - 1)} more`)
  })
})

describe('createRelay', () => {
  test('posts each kind in the bot design', async () => {
    const discord = fakeDiscord()
    const relay = createRelay({ token: 'tok', design, fetch: discord.fetch })
    const stop = await relay(call(RELAY_POST_STOP_PATH, { channelId: CHANNEL, game: 'Gx' }))
    expect(await stop.json()).toEqual({ ok: true, messageId: '999' })
    await relay(call(RELAY_POST_STOP_PATH, { channelId: CHANNEL }))
    await relay(call(RELAY_POST_ALERT_PATH, { channelId: CHANNEL, message: '  Break  ' }))
    await relay(call(RELAY_POST_EVENTS_PATH, { channelId: CHANNEL, lines: ['a', 'b'] }))
    expect(discord.sent.map(s => s.body.content)).toEqual([
      'STOP Gx',
      'STOP table',
      'ALERT Break',
      'a\nb'
    ])
  })

  test('refuses a bad request in words, without posting', async () => {
    const discord = fakeDiscord()
    const relay = createRelay({ token: 'tok', design, fetch: discord.fetch })
    const bad = [
      call(RELAY_POST_STOP_PATH, { channelId: 'general' }),
      call(RELAY_POST_ALERT_PATH, { channelId: CHANNEL, message: '   ' }),
      call(RELAY_POST_EVENTS_PATH, { channelId: CHANNEL, lines: [1] }),
      call(RELAY_POST_EVENTS_PATH, { channelId: CHANNEL, lines: [' '] })
    ]
    for (const request of bad) {
      const response = await relay(request)
      expect(response.status).toBe(400)
      const body = (await response.json()) as { ok: boolean; message: string }
      expect(body.ok).toBe(false)
      expect(body.message.length).toBeGreaterThan(0)
    }
    expect(discord.sent).toHaveLength(0)
  })

  test('an unknown path, a GET, or a post the design leaves out is 404', async () => {
    const relay = createRelay({ token: 'tok', design: { stop: design.stop } })
    expect((await relay(call('/relay/nope', {}))).status).toBe(404)
    expect((await relay(call(RELAY_POST_STOP_PATH, null, 'GET'))).status).toBe(404)
    expect(
      (await relay(call(RELAY_POST_ALERT_PATH, { channelId: CHANNEL, message: 'x' }))).status
    ).toBe(404)
  })

  test('with no token, a post says posting is not set up', async () => {
    const relay = createRelay({ token: undefined, design })
    const response = await relay(call(RELAY_POST_STOP_PATH, { channelId: CHANNEL }))
    expect(await response.json()).toEqual({
      ok: false,
      status: null,
      message: 'Posting to Discord is not set up.'
    })
  })

  test("a game's own route gets the body and the poster", async () => {
    const discord = fakeDiscord()
    const relay = createRelay({
      token: 'tok',
      design,
      fetch: discord.fetch,
      routes: {
        '/relay/post-roll': async (body, post) => {
          const { channelId, total } = body as { channelId: string; total: number }
          return relayAnswer(await post(channelId, { content: `rolled ${total}` }))
        }
      }
    })
    const response = await relay(call('/relay/post-roll', { channelId: CHANNEL, total: 7 }))
    expect(await response.json()).toEqual({ ok: true, messageId: '999' })
    expect(discord.sent[0]?.body.content).toBe('rolled 7')
  })
})

describe('createRelay when the design throws', () => {
  test('answers in words and tells onError', async () => {
    const errors: unknown[] = []
    const relay = createRelay({
      token: 'tok',
      design: {
        stop: () => {
          throw new Error('bad design')
        }
      },
      routes: { '/relay/post-roll': body => Promise.resolve(Response.json((body as { x: 1 }).x)) },
      onError: e => errors.push(e)
    })
    const stop = await relay(call(RELAY_POST_STOP_PATH, { channelId: CHANNEL }))
    expect(stop.status).toBe(500)
    expect(await stop.json()).toMatchObject({
      ok: false,
      message: 'The bot could not build that post.'
    })
    const roll = await relay(
      new Request(relayUrl('/relay/post-roll'), { method: 'POST', body: 'not json' })
    )
    expect(roll.status).toBe(500)
    expect(errors).toHaveLength(2)
  })
})

describe('relayClient', () => {
  test('goes through the binding to the relay and back', async () => {
    const discord = fakeDiscord()
    const relay = createRelay({ token: 'tok', design, fetch: discord.fetch })
    const binding: RelayBinding = { fetch: (input, init) => relay(new Request(input, init)) }
    const client = relayClient(binding)
    expect(await client.stop({ channelId: CHANNEL, game: 'Gx' })).toEqual({
      ok: true,
      messageId: '999'
    })
    expect(await client.alert({ channelId: CHANNEL, message: 'hi' })).toMatchObject({ ok: true })
    expect(await client.events({ channelId: CHANNEL, lines: ['x'] })).toMatchObject({ ok: true })
    // Named where its channel has more than one campaign.
    await client.events({ channelId: CHANNEL, game: 'Gx', lines: ['x'] })
    expect(discord.sent.at(-1)?.body).toMatchObject({ content: 'Gx\nx' })
    const refused = await client.alert({ channelId: CHANNEL, message: '' })
    expect(refused).toEqual({ ok: false, status: null, message: 'That alert cannot be posted.' })
  })

  test('no binding, a dead bot or a bad answer is a worded failure', async () => {
    expect(await relayClient(undefined).stop({ channelId: CHANNEL })).toEqual({
      ok: false,
      status: null,
      message: 'Posting to Discord is not set up.'
    })
    const dead: RelayBinding = { fetch: () => Promise.reject(new Error('gone')) }
    expect(await relayClient(dead).stop({ channelId: CHANNEL })).toMatchObject({
      message: 'The bot could not be reached; the post may still arrive.'
    })
    const odd: RelayBinding = { fetch: () => Promise.resolve(new Response('nope')) }
    expect(await relayClient(odd).stop({ channelId: CHANNEL })).toMatchObject({
      message: 'The bot did not answer.'
    })
  })
})

describe('a staging webhook', () => {
  const url = 'https://discord.com/api/webhooks/1/secret'

  test('every relay post goes to it, whichever channel it names, with no token', async () => {
    const { sent, fetch } = fakeDiscord()
    const relay = createRelay({
      token: 'live-token',
      webhook: { url, name: 'Lantern staging' },
      design,
      fetch
    })
    const response = await relay(
      new Request(relayUrl(RELAY_POST_STOP_PATH), {
        method: 'POST',
        body: JSON.stringify({ channelId: CHANNEL })
      })
    )
    expect(await response.json()).toEqual({ ok: true, messageId: '999' })
    expect(sent).toEqual([
      {
        url: `${url}?wait=true&with_components=true`,
        auth: '',
        body: {
          content: 'STOP table',
          username: 'Lantern staging',
          allowed_mentions: { parse: [] }
        }
      }
    ])
  })

  test('leaves out what only an app can answer, and keeps the rest', async () => {
    const { sent, fetch } = fakeDiscord()
    const text = { type: 10, content: 'Hello' }
    const press = { type: 2, style: 1, custom_id: 'x', label: 'Press' }
    const link = { type: 2, style: 5, url: 'https://example.com', label: 'Open' }
    await postToWebhook(
      { url },
      {
        flags: 1 << 15,
        components: [
          {
            type: 17,
            components: [
              text,
              { type: 9, components: [text], accessory: press },
              { type: 1, components: [press, link] },
              { type: 1, components: [press] },
              { type: 1, components: [{ type: 3, custom_id: 'menu' }] }
            ]
          }
        ]
      },
      { fetch }
    )
    expect(sent[0]?.body.components).toEqual([
      { type: 17, components: [text, text, { type: 1, components: [link] }] }
    ])
  })
})
