import { DeployCommandsError, deployCommands } from '../src/deploy-commands'
import { describe, expect, test } from 'bun:test'
import { deployCommandsFromEnv } from '../src/index'

// An invented game's commands, as Discord's JSON has them.
const commands = [
  { name: 'gx', description: 'Roll the core die' },
  { name: 'gx-lookup', description: 'Look up an entry' }
]

interface Call {
  readonly url: string
  readonly method: string
  readonly auth: string
  readonly body: string
}

/** A fake Discord: records each request and answers a PUT with the set it was sent. */
function fakeDiscord(refuse?: { readonly url: string; readonly status: number }): {
  readonly calls: Call[]
  readonly fetch: typeof fetch
} {
  const calls: Call[] = []
  const fake = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input)
    const headers = new Headers(init?.headers)
    const body = String(init?.body ?? '')
    expect(headers.get('User-Agent')).toStartWith('DiscordBot (')
    calls.push({
      url,
      method: init?.method ?? 'GET',
      auth: headers.get('Authorization') ?? '',
      body
    })
    if (refuse && url.endsWith(refuse.url)) return new Response('nope', { status: refuse.status })
    if (url.endsWith('/oauth2/token')) return Response.json({ access_token: 'granted' })
    return Response.json(JSON.parse(body))
  }
  return { calls, fetch: fake as typeof fetch }
}

describe('deployCommands', () => {
  test('puts the whole set globally with the bot token', async () => {
    const discord = fakeDiscord()
    const result = await deployCommands({
      applicationId: '42',
      auth: { botToken: 'tok' },
      commands,
      fetch: discord.fetch
    })
    expect(result).toEqual({ scope: 'global', names: ['gx', 'gx-lookup'] })
    expect(discord.calls).toEqual([
      {
        url: 'https://discord.com/api/v10/applications/42/commands',
        method: 'PUT',
        auth: 'Bot tok',
        body: JSON.stringify(commands)
      }
    ])
  })

  test('signs in with the OAuth client when given a client secret', async () => {
    const discord = fakeDiscord()
    await deployCommands({
      applicationId: '42',
      auth: { clientSecret: 'shh' },
      commands,
      fetch: discord.fetch
    })
    expect(discord.calls.map(c => c.url)).toEqual([
      'https://discord.com/api/v10/oauth2/token',
      'https://discord.com/api/v10/applications/42/commands'
    ])
    expect(discord.calls[0]?.auth).toBe(`Basic ${btoa('42:shh')}`)
    expect(discord.calls[0]?.body).toContain('scope=applications.commands.update')
    expect(discord.calls[1]?.auth).toBe('Bearer granted')
  })

  test('a guild id alone leaves that server’s set alone', async () => {
    const discord = fakeDiscord()
    await deployCommands({
      applicationId: '42',
      auth: { botToken: 'tok' },
      commands,
      guildId: '7',
      fetch: discord.fetch
    })
    expect(discord.calls.map(c => c.url)).toEqual([
      'https://discord.com/api/v10/applications/42/commands'
    ])
  })

  test('clearGuild empties the server’s own set after the global one', async () => {
    const discord = fakeDiscord()
    const result = await deployCommands({
      applicationId: '42',
      auth: { botToken: 'tok' },
      commands,
      guildId: '7',
      clearGuild: true,
      fetch: discord.fetch
    })
    expect(result.clearedGuild).toBe('7')
    expect(discord.calls.map(c => [c.url.replace(/.*\/42/, ''), c.body])).toEqual([
      ['/commands', JSON.stringify(commands)],
      ['/guilds/7/commands', '[]']
    ])
  })

  test('guildOnly registers on the one server', async () => {
    const discord = fakeDiscord()
    const result = await deployCommands({
      applicationId: '42',
      auth: { botToken: 'tok' },
      commands,
      guildId: '7',
      guildOnly: true,
      fetch: discord.fetch
    })
    expect(result).toEqual({ scope: '7', names: ['gx', 'gx-lookup'] })
    expect(discord.calls.map(c => c.url)).toEqual([
      'https://discord.com/api/v10/applications/42/guilds/7/commands'
    ])
  })

  test('clear sends an empty set', async () => {
    const discord = fakeDiscord()
    const result = await deployCommands({
      applicationId: '42',
      auth: { botToken: 'tok' },
      commands,
      clear: true,
      fetch: discord.fetch
    })
    expect(result.names).toEqual([])
    expect(discord.calls[0]?.body).toBe('[]')
  })

  test('a refusal throws with Discord’s status, and never the client secret', async () => {
    const put = fakeDiscord({ url: '/commands', status: 403 })
    const refused = deployCommands({
      applicationId: '42',
      auth: { botToken: 'tok' },
      commands,
      fetch: put.fetch
    })
    await expect(refused).rejects.toBeInstanceOf(DeployCommandsError)
    await expect(refused).rejects.toMatchObject({ status: 403 })

    const token = fakeDiscord({ url: '/oauth2/token', status: 401 })
    const error = await deployCommands({
      applicationId: '42',
      auth: { clientSecret: 'shh' },
      commands,
      fetch: token.fetch
    }).then(
      () => new Error('resolved'),
      (e: unknown) => e as Error
    )
    expect(error.message).toBe('Discord refused the client credentials (401)')
  })
})

describe('retries', () => {
  test('waits out a short rate limit and tries once more', async () => {
    let tries = 0
    const send = (async (_input: string | URL | Request, init?: RequestInit) => {
      tries += 1
      if (tries === 1)
        return new Response('slow down', { status: 429, headers: { 'Retry-After': '0' } })
      return Response.json(JSON.parse(String(init?.body)))
    }) as typeof fetch
    const result = await deployCommands({
      applicationId: '42',
      auth: { botToken: 'tok' },
      commands,
      fetch: send
    })
    expect(tries).toBe(2)
    expect(result.names).toEqual(['gx', 'gx-lookup'])
  })

  test('rides over a server error, the client credentials included', async () => {
    const calls: string[] = []
    const send = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      calls.push(url.split('/').at(-1) ?? '')
      if (calls.filter(call => url.endsWith(call)).length === 1)
        return new Response('bad gateway', { status: 502 })
      return url.endsWith('/token')
        ? Response.json({ access_token: 'bearer' })
        : Response.json(JSON.parse(String(init?.body)))
    }) as typeof fetch
    const result = await deployCommands({
      applicationId: '42',
      auth: { clientSecret: 'shh' },
      commands,
      fetch: send
    })
    expect(calls).toEqual(['token', 'token', 'commands', 'commands'])
    expect(result.names).toEqual(['gx', 'gx-lookup'])
  })

  test('fails at once on a long one', async () => {
    let tries = 0
    const send = (async () => {
      tries += 1
      return new Response('daily limit', { status: 429, headers: { 'Retry-After': '3600' } })
    }) as unknown as typeof fetch
    await expect(
      deployCommands({ applicationId: '42', auth: { botToken: 'tok' }, commands, fetch: send })
    ).rejects.toMatchObject({ status: 429 })
    expect(tries).toBe(1)
  })
})

describe('deployCommandsFromEnv', () => {
  test('refuses a flag it does not know, rather than registering globally', async () => {
    await expect(
      deployCommandsFromEnv(commands, { DISCORD_APPLICATION_ID: '42', DISCORD_BOT_TOKEN: 'tok' }, [
        'bun',
        'register.ts',
        'guild'
      ])
    ).rejects.toThrow('Unknown flag guild')
  })

  test('names the variable that is missing', async () => {
    await expect(deployCommandsFromEnv(commands, {}, [])).rejects.toThrow(
      'Set DISCORD_APPLICATION_ID.'
    )
    await expect(
      deployCommandsFromEnv(commands, { DISCORD_APPLICATION_ID: '42' }, [])
    ).rejects.toThrow('Set DISCORD_BOT_TOKEN or DISCORD_CLIENT_SECRET.')
    await expect(
      deployCommandsFromEnv(commands, { DISCORD_APPLICATION_ID: '42', DISCORD_BOT_TOKEN: 'tok' }, [
        'bun',
        'register.ts',
        '--guild'
      ])
    ).rejects.toThrow('Set DISCORD_GUILD_ID (for --guild).')
  })
})
