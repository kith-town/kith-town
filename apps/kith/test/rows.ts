/** Rows a test puts in D1, each with what the row must have and the rest up to the test. */
import { env } from 'cloudflare:test'
import { db, schema } from '../src/db/index.ts'
import { type CampaignSeed, type SessionSeed, seedStatements } from '../src/db/seed-sql.ts'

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

/**
 * Somebody Kith knows. A string is the name they show (`Ada`, whose username is
 * `ada`); adding them twice is adding them once.
 */
export async function addPerson(
  id: string,
  over: string | Partial<typeof schema.users.$inferInsert> = {}
): Promise<void> {
  await db(env)
    .insert(schema.users)
    .values({
      discordId: id,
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
