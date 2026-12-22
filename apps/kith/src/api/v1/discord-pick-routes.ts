import { type DiscordId, personIdFor } from '../../people.ts'
import { peopleOfDiscord } from '../../db/users.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { and, eq, inArray, or, sql, type SQL } from 'drizzle-orm'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'
import { db, schema } from '../../db/index.ts'
import type { Env } from '../../env.ts'
import { discordFetch, searchGuildMembers } from '../../discord/rest.ts'
import { throughGovernor } from '../../discord/governor.ts'
import { circleToRun } from './circle-routes.ts'
import { Id, json, refusal, refuse, type V1Env } from './http.ts'

/**
 * What the dashboard's pickers choose from, so nobody pastes a Discord id:
 * a circle's server's text and voice channels and its roles, and the people
 * in it, found by name. Only for whoever runs the circle, and only on
 * kith.town's own door: a sister site or a token never lists a server.
 */
const Named = z.object({ id: z.string(), name: z.string() })
const ServerParts = z
  .object({
    connected: z.boolean().openapi({
      description: 'False when the circle has no server yet, or Kith.town can’t read it.'
    }),
    channels: z.array(Named.extend({ voice: z.boolean() })),
    roles: z.array(Named)
  })
  .openapi('ServerParts')
const Person = z
  .object({ id: z.string(), name: z.string(), avatarUrl: z.string().nullable() })
  .openapi('PickedPerson')

const partsRoute = createRoute({
  method: 'get',
  path: '/circles/{id}/server',
  summary: 'The channels and roles of a circle’s Discord server, to pick from; kith.town only',
  request: { params: Id },
  responses: {
    200: json(ServerParts, 'Its channels and roles'),
    401: refusal('Not signed in'),
    404: refusal('Not a circle you run')
  }
})

const peopleRoute = createRoute({
  method: 'get',
  path: '/circles/{id}/server/people',
  summary:
    'People in a circle’s server or in its campaigns whose name starts with what you typed; kith.town only',
  request: { params: Id, query: z.object({ q: z.string().min(1).max(40) }) },
  responses: {
    200: json(z.object({ people: z.array(Person) }), 'Up to ten people'),
    400: refusal('Nothing typed'),
    401: refusal('Not signed in'),
    404: refusal('Not a circle you run')
  }
})

/** Discord's channel types Kith may post to (text, announcement) or meet in (voice, stage). */
const TEXT = new Set([0, 5])
const VOICE = new Set([2, 13])

interface DiscordChannel {
  id: string
  name: string
  type: number
  position?: number
}
interface DiscordRole {
  id: string
  name: string
  managed?: boolean
  position?: number
}

/** A name starting with what was typed; a typed % or _ is a letter, not a wildcard. */
function startsWith(column: SQLiteColumn, typed: string): SQL {
  const pattern = `${typed.replace(/[\\%_]/g, ch => `\\${ch}`)}%`
  return sql`${column} LIKE ${pattern} ESCAPE '\\'`
}

async function guildOf(env: Env, circleId: string): Promise<string | null> {
  const row = await db(env)
    .select({ guildId: schema.circles.guildId })
    .from(schema.circles)
    .where(eq(schema.circles.id, circleId))
    .get()
  return row?.guildId ?? null
}

const avatarUrl = (id: DiscordId | null, avatar: string | null | undefined) =>
  id && avatar ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=64` : null

export function discordPickRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(partsRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    if (c.get('via') !== 'site')
      return refuse(c, 'not_found', 'Kith.town has no circle here that you run.')
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', 'Kith.town has no circle here that you run.')
    const guildId = await guildOf(c.env, circleId)
    if (!guildId) return c.json({ connected: false, channels: [], roles: [] }, 200)
    try {
      const [channels, roles] = await throughGovernor(c.env, guildId, () =>
        Promise.all([
          discordFetch<DiscordChannel[]>(c.env, `/guilds/${guildId}/channels`),
          discordFetch<DiscordRole[]>(c.env, `/guilds/${guildId}/roles`)
        ])
      )
      const byPosition = (a: { position?: number }, b: { position?: number }) =>
        (a.position ?? 0) - (b.position ?? 0)
      return c.json(
        {
          connected: true,
          channels: channels
            .filter(ch => TEXT.has(ch.type) || VOICE.has(ch.type))
            .sort(byPosition)
            .map(ch => ({ id: ch.id, name: ch.name, voice: VOICE.has(ch.type) })),
          // @everyone shares the server's id; a bot's own role is Discord's to give.
          roles: roles
            .filter(r => r.id !== guildId && !r.managed)
            .sort((a, b) => byPosition(b, a))
            .map(r => ({ id: r.id, name: r.name }))
        },
        200
      )
    } catch (error) {
      console.error('server parts failed', circleId, error)
      return c.json({ connected: false, channels: [], roles: [] }, 200)
    }
  })

  v1.openapi(peopleRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    if (c.get('via') !== 'site')
      return refuse(c, 'not_found', 'Kith.town has no circle here that you run.')
    const circleId = await circleToRun(c.env, c.req.valid('param').id, userId)
    if (!circleId) return refuse(c, 'not_found', 'Kith.town has no circle here that you run.')
    const q = c.req.valid('query').q.trim()
    if (!q) return refuse(c, 'invalid', 'Type a name.')
    const found = new Map<string, z.infer<typeof Person>>()

    // The server first: anybody in it, found the way Discord's own search does.
    const guildId = await guildOf(c.env, circleId)
    if (guildId) {
      const members = await throughGovernor(c.env, guildId, () =>
        searchGuildMembers(c.env, guildId, q)
      ).catch(() => [])
      // Somebody Kith knows by their own id, so a pick names the person; anybody else by Discord's.
      const known = await peopleOfDiscord(
        c.env,
        members.map(m => m.user.id)
      )
      for (const m of members) {
        const id = known.get(m.user.id) ?? personIdFor(m.user.id)
        found.set(id, {
          id,
          name: m.nick ?? m.user.global_name ?? m.user.username,
          avatarUrl: avatarUrl(m.user.id, m.user.avatar)
        })
      }
    }

    // Then anybody Kith knows from this circle's tables, whatever Discord allows the bot to search.
    if (found.size < 10) {
      const campaigns = db(c.env)
        .select({ id: schema.campaigns.id })
        .from(schema.campaigns)
        .where(eq(schema.campaigns.circleId, circleId))
      const atTables = db(c.env)
        .select({ userId: schema.campaignMembers.userId })
        .from(schema.campaignMembers)
        .where(inArray(schema.campaignMembers.campaignId, campaigns))
      const rows = await db(c.env)
        .select({
          id: schema.users.id,
          discordId: schema.users.discordId,
          username: schema.users.username,
          globalName: schema.users.globalName,
          avatar: schema.users.avatar
        })
        .from(schema.users)
        .where(
          and(
            inArray(schema.users.id, atTables),
            or(startsWith(schema.users.globalName, q), startsWith(schema.users.username, q))
          )
        )
        .limit(10)
        .all()
      for (const row of rows) {
        if (found.has(row.id)) continue
        found.set(row.id, {
          id: row.id,
          name: row.globalName ?? row.username ?? row.id,
          avatarUrl: avatarUrl(row.discordId, row.avatar)
        })
      }
    }
    return c.json({ people: [...found.values()].slice(0, 10) }, 200)
  })
}
