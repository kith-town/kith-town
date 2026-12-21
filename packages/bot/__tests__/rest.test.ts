import { describe, expect, test } from 'bun:test'
import { DiscordRestError, discordRest } from '../src/rest'

interface Sent {
  url: string
  init: RequestInit
}

/** A client on a Discord that gives `answers` in turn (the last one again), and what it was sent. */
function client(answers: readonly (() => Response)[], retries?: number) {
  const sent: Sent[] = []
  const fetch = (async (url: string, init: RequestInit) => {
    const answer = answers[Math.min(sent.length, answers.length - 1)]
    sent.push({ url, init })
    if (answer === undefined) throw new Error('no answer')
    return answer()
  }) as unknown as typeof globalThis.fetch
  return { rest: discordRest('a-token', { fetch, retries }), sent }
}

const refusal = (rest: Promise<unknown>): Promise<unknown> =>
  rest.then(
    () => {
      throw new Error('it was not refused')
    },
    error => error
  )

describe('discordRest', () => {
  test('reads with the bot token, its query on the path', async () => {
    const { rest, sent } = client([() => Response.json([{ id: '1' }])])
    expect(await rest.get<{ id: string }[]>('/users/@me/guilds', { limit: '200' })).toEqual([
      { id: '1' }
    ])
    expect(sent[0]?.url).toBe('https://discord.com/api/v10/users/@me/guilds?limit=200')
    expect(new Headers(sent[0]?.init.headers).get('authorization')).toBe('Bot a-token')
    expect(new Headers(sent[0]?.init.headers).get('user-agent')).toMatch(
      /^DiscordBot \(https:.+, .+\)$/
    )
    expect(sent[0]?.init.body).toBeUndefined()
  })

  test('posts and edits JSON; an empty answer is undefined', async () => {
    const { rest, sent } = client([() => new Response(null, { status: 204 })])
    expect(await rest.post('/webhooks/1/t', { content: 'Hi' })).toBeUndefined()
    await rest.patch('/webhooks/1/t/messages/@original', { content: 'Ho' })
    expect(sent.map(({ init }) => [init.method, init.body])).toEqual([
      ['POST', '{"content":"Hi"}'],
      ['PATCH', '{"content":"Ho"}']
    ])
    expect(new Headers(sent[0]?.init.headers).get('content-type')).toBe('application/json')
  })

  test('a refusal carries the status and Discord’s code, never the path', async () => {
    const { rest } = client([
      () => Response.json({ message: 'Unknown', code: 10015 }, { status: 404 })
    ])
    const error = await refusal(rest.get('/webhooks/1/secret-token'))
    expect(error).toBeInstanceOf(DiscordRestError)
    expect(error).toMatchObject({ status: 404, code: 10015 })
    expect(String(error)).not.toContain('secret-token')
  })

  test('a refused form names the fields Discord refused', async () => {
    const errors = { content: { _errors: [{ code: 'BASE_TYPE_MAX_LENGTH', message: 'Too long' }] } }
    const { rest } = client([
      () => Response.json({ message: 'Invalid Form Body', code: 50035, errors }, { status: 400 })
    ])
    expect(String(await refusal(rest.post('/webhooks/1/t', {})))).toBe(
      `DiscordRestError: Discord refused a POST (400, code 50035): Invalid Form Body ${JSON.stringify(errors)}`
    )
  })

  test('a refusal that is not JSON has no code', async () => {
    const { rest } = client([() => new Response('<html>', { status: 502 })])
    expect(await refusal(rest.get('/users/@me'))).toMatchObject({ status: 502, code: null })
  })

  test('tries once unless told to retry', async () => {
    const { rest, sent } = client([() => Response.json({ retry_after: 0 }, { status: 429 })])
    expect(await refusal(rest.get('/users/@me'))).toMatchObject({ status: 429 })
    expect(sent).toHaveLength(1)
  })

  test('with retries, waits out a short rate limit and rides over a server error', async () => {
    const { rest, sent } = client(
      [
        () => Response.json({ retry_after: 0.001 }, { status: 429 }),
        () => new Response('oops', { status: 500 }),
        () => Response.json({ id: '1' })
      ],
      2
    )
    expect(await rest.patch<{ id: string }>('/x', {})).toEqual({ id: '1' })
    expect(sent).toHaveLength(3)
  })

  test('a POST waits out a rate limit but is never sent again after a server error', async () => {
    const { rest, sent } = client(
      [
        () => Response.json({ retry_after: 0 }, { status: 429 }),
        () => new Response('oops', { status: 504 })
      ],
      3
    )
    expect(await refusal(rest.post('/channels/1/messages', {}))).toMatchObject({ status: 504 })
    expect(sent).toHaveLength(2)
  })

  test('with retries, an edit rides over a dropped connection and a POST does not', async () => {
    const dropped = (): Response => {
      throw new TypeError('connection reset')
    }
    const edit = client([dropped, () => Response.json({ id: '1' })], 3)
    expect(await edit.rest.patch<{ id: string }>('/x', {})).toEqual({ id: '1' })
    const post = client([dropped, () => Response.json({ id: '1' })], 3)
    expect(await refusal(post.rest.post('/x', {}))).toBeInstanceOf(TypeError)
    expect(post.sent).toHaveLength(1)
  })

  test('an answer cut short is a dropped connection', async () => {
    const cut = (): Response =>
      new Response(new ReadableStream({ start: c => c.error(new TypeError('connection reset')) }))
    const { rest, sent } = client([cut, () => Response.json({ id: '1' })], 1)
    expect(await rest.get<{ id: string }>('/x')).toEqual({ id: '1' })
    expect(sent).toHaveLength(2)
  })

  test('gives up on a Discord that never answers', async () => {
    const { rest, sent } = client([() => Response.json({})])
    await rest.get('/x')
    expect(sent[0]?.init.signal).toBeInstanceOf(AbortSignal)
  })

  test('never retries a refusal, or waits out a long rate limit', async () => {
    const refused = client([() => Response.json({ code: 50001 }, { status: 403 })], 3)
    await refusal(refused.rest.get('/x'))
    expect(refused.sent).toHaveLength(1)
    const limited = client([() => Response.json({ retry_after: 600 }, { status: 429 })], 3)
    expect(await refusal(limited.rest.get('/x'))).toMatchObject({ status: 429 })
    expect(limited.sent).toHaveLength(1)
  })

  test('Discord out of reach is not a refusal', async () => {
    const { rest } = client([])
    expect(await refusal(rest.get('/x'))).not.toBeInstanceOf(DiscordRestError)
  })
})
