import type { PersonId } from '../../people.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { and, desc, eq, gte, inArray, isNotNull, lte, sql } from 'drizzle-orm'
import { chunks } from '../../db/chunks.ts'
import { db, schema } from '../../db/index.ts'
import type { Env } from '../../env.ts'
import { personFrom } from '../../hub/people.ts'
import { json, refusal, refuse, type V1Env } from './http.ts'
import { Person } from './schemas.ts'
import { tablesOf } from './table-routes.ts'
import { placesAt } from '../../campaigns/claims.ts'
import { NOBODY, type Played, charactersOn, keptAt } from '../../sites/characters.ts'
import { learnBots } from '../../campaigns/ghosts.ts'

/**
 * Everybody at the tables you run (the People page): which of
 * your tables they sit at, or have signed up to while it forms, how often they came, when they last said they
 * couldn't, whether the bot can DM them, and who they play. Only the tables
 * `tablesOf` says you run count, so a person's other tables never show.
 *
 * Attendance is information, never a consequence: the same counts the Record
 * tab shows (`flakeFor`), summed over your tables in one query.
 */
export const PersonAtYourTables = z
  .object({
    person: Person,
    tables: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        role: z.enum(['gm', 'player']),
        ghost: z.boolean().openapi({
          description:
            'Holds the seat but no longer plays there: left out of everything that reaches the table.'
        }),
        signedUp: z.boolean().openapi({
          description:
            'Signed up to a campaign still forming: no seat yet, and a player once it starts.'
        })
      })
    ),
    played: z.number().int().openapi({
      description: 'Played sessions in your campaigns, since they joined each, with a register.'
    }),
    attended: z.number().int(),
    lastOut: z
      .object({
        sessionId: z.string(),
        tableId: z.string(),
        startsAt: z.number().int(),
        note: z.string().nullable()
      })
      .nullable()
      .openapi({
        description:
          'The last session in your campaigns they said they couldn’t make; null if never.'
      }),
    dms: z
      .enum(['open', 'closed', 'unknown'])
      .openapi({ description: 'Whether the bot’s last DM reached them.' }),
    botDms: z.boolean().openapi({
      description: 'Whether they let the bot DM them about their campaigns (Account).'
    }),
    bot: z.boolean().openapi({
      description:
        'Whether Discord says this account is a bot. A bot is made a ghost where it sits.'
    }),
    characters: z.array(z.string()),
    charactersAway: z.array(z.string()).openapi({
      description: 'The game sites that couldn’t say whom they play just now, by name.'
    })
  })
  .openapi('PersonAtYourTables')

export const PeopleAtYourTables = z
  .object({ people: z.array(PersonAtYourTables) })
  .openapi('PeopleAtYourTables')
type PeopleAtYourTables = z.infer<typeof PeopleAtYourTables>

const peopleRoute = createRoute({
  method: 'get',
  path: '/me/people',
  summary: 'Everybody in the campaigns you run',
  responses: { 200: json(PeopleAtYourTables, 'Them, by name'), 401: refusal('Not signed in') }
})

export async function peopleOf(env: Env, userId: PersonId, now: Date): Promise<PeopleAtYourTables> {
  const tables = await tablesOf(env, userId)
  if (tables.length === 0) return { people: [] }
  const ids = tables.map(t => t.id)
  const nameOf = new Map(tables.map(t => [t.id, t.name]))
  const d = db(env)
  const everyone = await d
    .selectDistinct({ userId: schema.campaignMembers.userId })
    .from(schema.campaignMembers)
    .where(inArray(schema.campaignMembers.campaignId, ids))
    .all()
  await learnBots(
    env,
    everyone.map(row => row.userId)
  )

  const seats = await d
    .select({
      campaignId: schema.campaignMembers.campaignId,
      userId: schema.campaignMembers.userId,
      role: schema.campaignMembers.role,
      ghost: schema.campaignMembers.ghost,
      bot: schema.users.bot,
      username: schema.users.username,
      globalName: schema.users.globalName,
      avatar: schema.users.avatar,
      discordId: schema.users.discordId,
      dmState: schema.users.dmState,
      botDms: schema.users.botDms
    })
    .from(schema.campaignMembers)
    .leftJoin(schema.users, eq(schema.users.id, schema.campaignMembers.userId))
    .where(inArray(schema.campaignMembers.campaignId, ids))
    .all()

  // With a place at one still forming: a player once it starts, with no seat to count from yet.
  const places = await placesAt(env, ids)
  const known = new Map<string, typeof schema.users.$inferSelect>()
  for (const some of chunks([...new Set(places.map(place => place.userId))]))
    for (const user of await d
      .select()
      .from(schema.users)
      .where(inArray(schema.users.id, some))
      .all())
      known.set(user.id, user)
  const signedUp = places.flatMap(({ campaignId, userId: id }) => {
    const user = known.get(id)
    if (!user) return []
    const { bot, username, globalName, avatar, discordId, dmState, botDms } = user
    return [
      {
        ...{ campaignId, userId: id, role: 'player' as const, ghost: 0 },
        ...{ bot, username, globalName, avatar, discordId, dmState, botDms }
      }
    ]
  })

  // The Party tab's counts (`flakeFor`), for every table at once: played sessions
  // since each person joined that table, with a register row written for them.
  const counted = await d
    .select({
      userId: schema.campaignMembers.userId,
      played: sql<number>`count(*)`,
      attended: sql<number>`sum(case when ${schema.attendance.attended} = 1 then 1 else 0 end)`
    })
    .from(schema.campaignMembers)
    .innerJoin(
      schema.sessions,
      and(
        eq(schema.sessions.campaignId, schema.campaignMembers.campaignId),
        eq(schema.sessions.state, 'PLAYED'),
        gte(schema.sessions.startsAt, schema.campaignMembers.joinedAt)
      )
    )
    .innerJoin(
      schema.attendance,
      and(
        eq(schema.attendance.sessionId, schema.sessions.id),
        eq(schema.attendance.userId, schema.campaignMembers.userId)
      )
    )
    .where(
      and(inArray(schema.campaignMembers.campaignId, ids), isNotNull(schema.attendance.attended))
    )
    .groupBy(schema.campaignMembers.userId)
    .all()
  const flakes = new Map(
    counted.map(row => [
      row.userId,
      { played: Number(row.played), attended: Number(row.attended ?? 0) }
    ])
  )

  // Said out, for a session that has started: a future "out" is an answer still open to change.
  const outs = await d
    .select({
      userId: schema.attendance.userId,
      sessionId: schema.sessions.id,
      tableId: schema.sessions.campaignId,
      startsAt: schema.sessions.startsAt,
      note: schema.attendance.note
    })
    .from(schema.attendance)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.attendance.sessionId))
    .where(
      and(
        inArray(schema.sessions.campaignId, ids),
        eq(schema.attendance.intent, 'out'),
        // Played: an evening called off was never one anybody missed.
        eq(schema.sessions.state, 'PLAYED'),
        lte(schema.sessions.startsAt, Math.floor(now.getTime() / 1000))
      )
    )
    .orderBy(desc(schema.sessions.startsAt))
    .all()
  const lastOut = new Map<string, PeopleAtYourTables['people'][number]['lastOut']>()
  for (const out of outs) {
    if (!lastOut.has(out.userId) && out.tableId)
      lastOut.set(out.userId, {
        sessionId: out.sessionId,
        tableId: out.tableId,
        startsAt: out.startsAt,
        note: out.note
      })
  }

  const playedAt = new Map(
    await Promise.all(
      ids.map(async id => {
        const [characters, kept] = await Promise.all([charactersOn(env, id), keptAt(env, id)])
        return [id, { characters, kept }] as const
      })
    )
  )
  const people = new Map<string, PeopleAtYourTables['people'][number]>()
  for (const [seat, waiting] of [
    ...seats.map(row => [row, false] as const),
    ...signedUp.map(row => [row, true] as const)
  ]) {
    const entry =
      people.get(seat.userId) ??
      (() => {
        const flake = flakes.get(seat.userId) ?? { played: 0, attended: 0 }
        const made: PeopleAtYourTables['people'][number] = {
          person: personFrom({
            id: seat.userId,
            discordId: seat.discordId,
            username: seat.username,
            globalName: seat.globalName,
            avatar: seat.avatar
          }),
          tables: [],
          played: flake.played,
          attended: flake.attended,
          lastOut: lastOut.get(seat.userId) ?? null,
          dms: seat.dmState ?? 'unknown',
          // As `dmPlayers` reads it: somebody who never signed in has not said no.
          botDms: seat.botDms !== 0,
          bot: seat.bot === 1,
          characters: [],
          charactersAway: []
        }
        people.set(seat.userId, made)
        return made
      })()
    entry.tables.push({
      id: seat.campaignId,
      name: nameOf.get(seat.campaignId) ?? seat.campaignId,
      role: seat.role,
      ghost: seat.ghost === 1,
      signedUp: waiting
    })
    const here = playedAt.get(seat.campaignId)
    const kept = here?.kept.get(seat.userId) ?? NOBODY
    const { name, away }: Played =
      seat.role === 'gm' || !here
        ? { name: kept.characterName, sheetUrl: null }
        : here.characters.of(seat.userId, kept)
    if (name && !entry.characters.includes(name)) entry.characters.push(name)
    if (away && !entry.charactersAway.includes(away)) entry.charactersAway.push(away)
  }

  for (const entry of people.values()) entry.tables.sort((a, b) => a.name.localeCompare(b.name))
  return { people: [...people.values()].sort((a, b) => a.person.name.localeCompare(b.person.name)) }
}

export function peopleRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(peopleRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(await peopleOf(c.env, userId, new Date()), 200)
  })
}
