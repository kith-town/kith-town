/** Rows a test puts in D1, each with what the row must have and the rest up to the test. */
import { usersToWrite } from '../src/db/people-tables.ts'
import { env } from 'cloudflare:test'
import { and, eq, isNotNull } from 'drizzle-orm'
import { db, schema } from '../src/db/index.ts'
import { type DiscordId, type PersonId, discordIdIn } from '../src/people.ts'
import { putOwnCharacter } from '../src/hub/characters.ts'
import type { Site } from '../src/sites/index.ts'
import { type CampaignSeed, type SessionSeed, seedStatements } from './seed-sql.ts'

/** The usual table, for {@link seedRun}: its id is `age-of-umbra`. */
export const AGE_OF_UMBRA = {
  name: 'Age of Umbra',
  kind: 'run',
  discordChannelId: 'chan-1',
  discordRoleId: 'role-1'
} as const

/** Its twelfth session, `age-of-umbra-s12`. */
export const SESSION_12 = {
  number: 12,
  startsAt: Date.parse('2026-09-20T19:00:00Z') / 1000,
  endsAt: Date.parse('2026-09-20T23:00:00Z') / 1000,
  location: 'The Wreck'
}

/** A campaign and one session of it, by the operator's own seed SQL. */
export async function seedRun(
  campaign: CampaignSeed = AGE_OF_UMBRA,
  session: SessionSeed = SESSION_12
): Promise<void> {
  for (const statement of seedStatements(campaign, session)) {
    await env.DB.prepare(statement).run()
  }
}

/** An id as Discord's own, for a test to say to a call that takes only those. */
export const discord = (id: string): DiscordId => id as DiscordId

/**
 * The two ids on a person's row, for one whose id came from their Discord (the
 * same characters) or who has none (`account:<id>`).
 */
export const bothIds = (id: string) => ({ id, discordId: discordIdIn(id) })

/** Somebody clicking in Discord, as an interaction names them. */
export const clicker = (id: string, username = id) => ({
  id: discord(id),
  username,
  global_name: null
})

/**
 * Somebody Kith knows. A string is the name they show (`Ada`, whose username is
 * `ada`); adding them twice is adding them once.
 */
export async function addPerson(
  id: string,
  over: string | Partial<typeof schema.users.$inferInsert> = {}
): Promise<void> {
  await db(env)
    .insert(usersToWrite)
    .values({
      ...bothIds(id),
      username: id,
      feedToken: `t-${id}`,
      ...(typeof over === 'string' ? { username: over.toLowerCase(), globalName: over } : over)
    })
    .onConflictDoNothing()
}

/** Somebody on a campaign's roster, a player unless told otherwise. */
export async function addMember(
  campaignId: string,
  userId: string,
  over: Partial<typeof schema.campaignMembers.$inferInsert> = {}
): Promise<void> {
  await addPerson(userId)
  await db(env)
    .insert(schema.campaignMembers)
    .values({ campaignId, userId, ...over })
}

/** Somebody's answer to a session. */
export async function addAnswer(
  sessionId: string,
  userId: string,
  intent: 'in' | 'out' | 'maybe'
): Promise<void> {
  await db(env).insert(schema.attendance).values({ sessionId, userId, intent })
}

/** A running campaign. */
export async function addCampaign(
  id: string,
  over: Partial<typeof schema.campaigns.$inferInsert> = {}
): Promise<void> {
  await db(env)
    .insert(schema.campaigns)
    .values({ id, name: 'Age of Umbra', kind: 'run', state: 'RUNNING', ...over })
}

/** A campaign's session, four hours long; answers its id. */
export async function addSession(
  id: string,
  campaignId: string,
  startsAt: number,
  over: Partial<typeof schema.sessions.$inferInsert> = {}
): Promise<string> {
  await db(env)
    .insert(schema.sessions)
    .values({
      id,
      kind: 'campaign_session',
      campaignId,
      startsAt,
      endsAt: startsAt + 4 * 3600,
      ...over
    })
  return id
}

/** A character on somebody's seat or signup as `site` had it when Kith wrote it down (`keepCharacters`). */
export async function keepFrom(
  site: Site,
  campaignId: string,
  userId: string,
  character: { name: string; sheetUrl?: string | null }
): Promise<'saved' | 'not-a-player'> {
  const { name, sheetUrl = null } = character
  const outcome = await putOwnCharacter(env, campaignId, userId as PersonId, { name, sheetUrl })
  if (outcome === 'not-a-player') return outcome
  const { campaignMembers: members, signups } = schema
  const from = { characterSite: site }
  await db(env)
    .update(members)
    .set(from)
    .where(
      and(
        eq(members.campaignId, campaignId),
        eq(members.userId, userId as PersonId),
        isNotNull(members.characterName)
      )
    )
  await db(env)
    .update(signups)
    .set(from)
    .where(
      and(
        eq(signups.targetId, campaignId),
        eq(signups.userId, userId as PersonId),
        isNotNull(signups.characterName)
      )
    )
  await env.DB.prepare(
    `UPDATE audit_log SET detail = json_set(detail, '$.after.characterSite', ?1)
     WHERE rowid = (SELECT max(rowid) FROM audit_log WHERE action = 'member.character')`
  )
    .bind(site)
    .run()
  return outcome
}
