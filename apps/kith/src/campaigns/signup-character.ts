import { and, eq, isNull, sql } from 'drizzle-orm'
import { type Db, db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'

const SIGNUP = sql.raw(`FROM signups s WHERE s.target_type = 'campaign_forming'
  AND s.target_id = campaign_members.campaign_id AND s.user_id = campaign_members.user_id
  AND s.state <> 'out'`)

/**
 * A player's seat on the roster that never had a character has the one they
 * gave their signup, or that they took it off there: on one campaign, or all.
 */
export function characterFromSignup(d: Db, userId: PersonId, campaignId?: string) {
  const { campaignMembers: members } = schema
  return d
    .update(members)
    .set({
      characterName: sql`(SELECT s.character_name ${SIGNUP})`,
      characterSheetUrl: sql`(SELECT s.character_sheet_url ${SIGNUP})`,
      characterSetAt: sql`(SELECT s.character_set_at ${SIGNUP})`,
      characterSite: sql`(SELECT s.character_site ${SIGNUP})`
    })
    .where(
      and(
        eq(members.userId, userId),
        campaignId === undefined ? undefined : eq(members.campaignId, campaignId),
        eq(members.role, 'player'),
        isNull(members.characterName),
        isNull(members.characterSetAt),
        sql`EXISTS (SELECT 1 ${SIGNUP})`
      )
    )
}

/**
 * One person made of two plays one character on a campaign: the seat's, or
 * where it never had one the signup's. For a batch written straight to D1.
 */
export function oneCharacter(env: Env, userId: PersonId, campaignId?: string) {
  const { sql: text, params } = characterFromSignup(db(env), userId, campaignId).toSQL()
  const seat = `FROM campaign_members m WHERE m.campaign_id = signups.target_id
    AND m.user_id = signups.user_id AND m.role = 'player'
    AND (m.character_name IS NOT NULL OR m.character_set_at IS NOT NULL)`
  return [
    env.DB.prepare(text).bind(...params),
    env.DB.prepare(
      `UPDATE signups SET (character_name, character_sheet_url, character_set_at, character_site) =
         (SELECT m.character_name, m.character_sheet_url, m.character_set_at, m.character_site ${seat})
       WHERE target_type = 'campaign_forming' AND user_id = ?1 AND (?2 IS NULL OR target_id = ?2)
         AND EXISTS (SELECT 1 ${seat})`
    ).bind(userId, campaignId ?? null)
  ]
}
