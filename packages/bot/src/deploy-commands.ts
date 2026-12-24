// Registers a bot's slash commands with Discord: the one way every SRD site's
// deploy does it (`bun run commands:register`). Unlike @randsum/discord's
// registerCommands it takes Discord's JSON as is (a builder's `toJSON()`, a
// plain object, an Entry Point command), signs in with a bot token or the
// OAuth client, and can clear a test server's own set.

import { API, USER_AGENT } from './api'
import { jsonOf, sendRetrying } from './retry'

/**
 * Each call here may be sent again: a register replaces the whole set, and a
 * token is only asked for. A deploy can wait on a slow Discord.
 */
const RETRY = { retries: 3, repeatable: true, timeoutMs: 60_000 } as const

/** How the application signs in: its bot token, or its OAuth client secret (client credentials). */
type DeployAuth = { readonly botToken: string } | { readonly clientSecret: string }

interface DeployCommandsOptions {
  readonly applicationId: string
  readonly auth: DeployAuth
  /** The whole set, as Discord's JSON. The PUT replaces what Discord has: a command left out is removed. */
  readonly commands: readonly object[]
  /** The server `guildOnly` and `clearGuild` act on. */
  readonly guildId?: string | undefined
  /** Register on `guildId` alone, not globally: it updates at once, for trying a change. */
  readonly guildOnly?: boolean | undefined
  /**
   * After a global register, empty `guildId`'s own set, so a server that once
   * had guild-scoped commands lists each command once.
   */
  readonly clearGuild?: boolean | undefined
  /** Register nothing: remove the global set (or `guildId`'s, with `guildOnly`). */
  readonly clear?: boolean | undefined
  /** For tests, or a runtime with its own fetch. */
  readonly fetch?: typeof fetch | undefined
}

export interface DeployCommandsResult {
  /** Where the set went: `global` or the server's id. */
  readonly scope: string
  /** The command names Discord now has there. */
  readonly names: readonly string[]
  /** The server whose own set was cleared after a global register, if any. */
  readonly clearedGuild?: string
}

/**
 * Discord refused a step. `status` is its HTTP status; the message never echoes a credential.
 * @internal
 */
export class DeployCommandsError extends Error {
  readonly status: number
  constructor(step: string, status: number, body: string) {
    super(`Discord refused ${step} (${status})${body ? `: ${body.slice(0, 2000)}` : ''}`)
    this.name = 'DeployCommandsError'
    this.status = status
  }
}

async function authorization(options: DeployCommandsOptions, send: typeof fetch): Promise<string> {
  if ('botToken' in options.auth) return `Bot ${options.auth.botToken}`
  const basic = btoa(`${options.applicationId}:${options.auth.clientSecret}`)
  const { ok, status, text } = await sendRetrying(
    signal =>
      send(`${API}/oauth2/token`, {
        method: 'POST',
        signal,
        headers: {
          ...USER_AGENT,
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${basic}`
        },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          scope: 'applications.commands.update'
        })
      }),
    RETRY
  )
  // Discord's status only: its body can echo the request.
  if (!ok) throw new DeployCommandsError('the client credentials', status, '')
  const reply = jsonOf(text) as { access_token?: unknown } | null
  const access_token = reply?.access_token
  if (typeof access_token !== 'string' || !access_token)
    throw new Error('Discord answered the client credentials without an access token')
  return `Bearer ${access_token}`
}

/**
 * Registers (or clears) the whole command set, globally by default.
 * @internal
 */
export async function deployCommands(
  options: DeployCommandsOptions
): Promise<DeployCommandsResult> {
  const send = options.fetch ?? fetch
  const guildId = options.guildId || undefined
  if (options.guildOnly && options.clearGuild)
    throw new Error(
      'guildOnly and clearGuild do not go together: clearGuild follows a global register'
    )
  if ((options.guildOnly || options.clearGuild) && !guildId)
    throw new Error('guildOnly and clearGuild need a guildId')
  const auth = await authorization(options, send)
  const base = `${API}/applications/${options.applicationId}`
  const put = async (route: string, body: readonly object[]): Promise<string[]> => {
    const { ok, status, text } = await sendRetrying(
      signal =>
        send(`${base}${route}`, {
          method: 'PUT',
          headers: { ...USER_AGENT, Authorization: auth, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal
        }),
      RETRY
    )
    if (!ok) throw new DeployCommandsError(`PUT ${route}`, status, text)
    const saved = jsonOf(text)
    const names = Array.isArray(saved) ? saved.map(c => (c as { name?: unknown } | null)?.name) : []
    if (!Array.isArray(saved) || !names.every(name => typeof name === 'string'))
      throw new DeployCommandsError(`PUT ${route}`, status, 'the reply was not a list of commands')
    return names as string[]
  }
  const body = options.clear ? [] : options.commands
  if (options.guildOnly && guildId) {
    return { scope: guildId, names: await put(`/guilds/${guildId}/commands`, body) }
  }
  const names = await put('/commands', body)
  if (!options.clearGuild || !guildId) return { scope: 'global', names }
  try {
    await put(`/guilds/${guildId}/commands`, [])
  } catch (error) {
    throw new Error(
      `Registered ${names.length} command(s) globally, but could not clear server ${guildId}'s own set: ${(error as Error).message}`
    )
  }
  return { scope: 'global', names, clearedGuild: guildId }
}

const FLAGS = ['--guild', '--clear-guild', '--clear']

/**
 * The `commands:register` script every site runs, locally and on deploy:
 * reads DISCORD_APPLICATION_ID, then DISCORD_BOT_TOKEN or
 * DISCORD_CLIENT_SECRET, and DISCORD_GUILD_ID. `--guild` registers on that
 * server alone, `--clear-guild` empties that server's own set after a global
 * register, and `--clear` removes the global set (or the server's, with
 * `--guild`). Prints what Discord now has;
 * a missing variable, an unknown flag or a refusal throws.
 */
export async function deployCommandsFromEnv(
  commands: readonly object[],
  env: Record<string, string | undefined> = process.env,
  argv: readonly string[] = process.argv
): Promise<DeployCommandsResult> {
  const applicationId = env.DISCORD_APPLICATION_ID
  const botToken = env.DISCORD_BOT_TOKEN
  const clientSecret = env.DISCORD_CLIENT_SECRET
  const guildId = env.DISCORD_GUILD_ID || undefined
  // Every argument after the runtime and the script is a flag, so a typo never
  // falls through to a global register.
  const flags = argv.slice(2)
  const unknown = flags.find(flag => !FLAGS.includes(flag))
  if (unknown) throw new Error(`Unknown flag ${unknown}: use ${FLAGS.join(', ')}.`)
  const guildOnly = flags.includes('--guild')
  const clearGuild = flags.includes('--clear-guild')
  if (guildOnly && clearGuild)
    throw new Error(
      '--guild and --clear-guild do not go together: --clear-guild follows a global register.'
    )
  const clear = flags.includes('--clear')
  const missing = !applicationId
    ? 'DISCORD_APPLICATION_ID'
    : !botToken && !clientSecret
      ? 'DISCORD_BOT_TOKEN or DISCORD_CLIENT_SECRET'
      : (guildOnly || clearGuild) && !guildId
        ? `DISCORD_GUILD_ID (for ${guildOnly ? '--guild' : '--clear-guild'})`
        : undefined
  if (missing || !applicationId) throw new Error(`Set ${missing}.`)
  const auth: DeployAuth = botToken ? { botToken } : { clientSecret: clientSecret ?? '' }
  const result = await deployCommands({
    applicationId,
    auth,
    commands,
    guildId,
    guildOnly,
    clearGuild,
    clear
  })
  const where = result.scope === 'global' ? 'globally' : `on server ${result.scope}`
  const lines = [
    `${clear ? 'Cleared' : 'Registered'} ${result.names.length} command(s) ${where}.`,
    ...result.names.map(name => `  /${name}`),
    ...(result.clearedGuild
      ? [`Cleared server ${result.clearedGuild}'s own set, so it lists each command once.`]
      : [])
  ]
  // biome-ignore lint/suspicious/noConsole: a CLI prints its results
  console.log(lines.join('\n'))
  return result
}
