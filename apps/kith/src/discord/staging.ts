import { postToWebhook, type RelayMessage } from '@kithtown/bot/relay'
import type { Env } from '../env.ts'

/**
 * Discord as staging.kith.town has it (docs/SHIPPING.md, "Staging"): one
 * channel, and nothing else. `discordFetch` answers from here on staging and
 * never sends the bot token, so a staging campaign cannot reach a real server,
 * channel or person whatever ids it holds.
 *
 * - A message, to a channel or a person, posts through the Staging channel's
 *   webhook, under a name that says where it would have gone.
 * - Any other write (an event, a role, a thread, an invite) posts a line saying
 *   what would have happened, and answers with a made-up id.
 * - A read answers with an empty server: staging.sql has given each circle and campaign its channels.
 *
 * Buttons are left out: Discord sends a press to the live app.
 */

/** The path of a DM channel as `POST /users/@me/channels` answers here. */
const DM = 'dm-'

export interface StagingAnswer {
  status: number
  body: unknown
  /** Why it was refused. */
  message?: string
}

export async function stagingDiscord(
  env: Partial<Pick<Env, 'DISCORD_WEBHOOK_URL'>>,
  method: string,
  path: string,
  body: unknown
): Promise<StagingAnswer> {
  if (method === 'GET') return { status: 200, body: read(path) }
  if (path === '/users/@me/channels')
    return { status: 200, body: { id: `${DM}${(body as { recipient_id: string }).recipient_id}` } }

  const channel = /^\/channels\/([^/]+)\/messages$/.exec(path)?.[1]
  const [to, message]: [string, RelayMessage] =
    method === 'POST' && channel
      ? [
          channel.startsWith(DM) ? `DM to ${channel.slice(DM.length)}` : `channel ${channel}`,
          body as RelayMessage
        ]
      : ['not a message', { content: wouldHave(method, path, body) }]

  if (!env.DISCORD_WEBHOOK_URL)
    return { status: 503, body: null, message: 'staging has no DISCORD_WEBHOOK_URL' }
  const posted = await postToWebhook(
    { url: env.DISCORD_WEBHOOK_URL, name: `Kith.town staging: ${to}` },
    message
  )
  if (!posted.ok)
    return {
      status: posted.status ?? 503,
      body: null,
      message: `the staging webhook: ${posted.message}`
    }
  return {
    status: 200,
    body: {
      id: posted.messageId,
      channel_id: channel ?? null,
      code: 'staging',
      name: 'staging',
      status: 1
    }
  }
}

/** An empty server. */
function read(path: string): unknown {
  const [route = ''] = path.split('?')
  const member = /^\/guilds\/[^/]+\/members\/(\d+)$/.exec(route)?.[1]
  if (member) return { roles: [], user: { id: member } }
  const user = /^\/users\/(\d+)$/.exec(route)?.[1]
  if (user) return { id: user, bot: false }
  return []
}

function wouldHave(method: string, path: string, body: unknown): string {
  const sent =
    body === undefined ? '' : `\n${JSON.stringify(body).replaceAll('`', "'").slice(0, 1500)}`
  return `Staging would have sent Discord:\n\`\`\`\n${method} ${path}${sent}\n\`\`\``
}
