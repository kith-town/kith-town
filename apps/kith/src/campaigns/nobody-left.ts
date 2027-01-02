import { myCampaignsLeftEmpty } from '../circles/own.ts'
import { FIRST_CIRCLE_ID } from '../db/schema.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { NotYet } from '../jobs/not-yet.ts'
import { keepCharacters, takeCharactersOff } from '../sites/characters.ts'
import { concludeNow, removeIfEmpty } from '../sites/gone.ts'
import { copiedOn } from '../sites/links.ts'

export const NOBODY_LEFT_JOB = 'campaign.nobody-left'
/** How long a site has to say who played whom before the campaign ends without it. */
const SITE_SAYS_SECONDS = 24 * 3600

/** The campaigns somebody has a seat in, signed up for, or is invited to. */
export async function campaignsIn(env: Env, person: PersonId): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT campaign_id AS id FROM campaign_members WHERE user_id = ?1
     UNION SELECT target_id FROM signups WHERE target_type = 'campaign_forming' AND user_id = ?1
     UNION SELECT campaign_id FROM named_invites WHERE user_id = ?1`
  )
    .bind(person)
    .all<{ id: string }>()
  return results.map(({ id }) => id)
}

/**
 * Arms a look, `seconds` from now, at each campaign somebody leaves with their account
 * ({@link nobodyLeft}): `campaignIds`, and those in the circles they run.
 */
export function lookForNobody(
  env: Env,
  person: PersonId,
  campaignIds: readonly string[],
  seconds: number
): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO jobs (id, kind, payload, idempotency_key, run_at)
     SELECT '${NOBODY_LEFT_JOB}:' || id, '${NOBODY_LEFT_JOB}', json_object('campaignId', id, 'since', unixepoch()),
       '${NOBODY_LEFT_JOB}:' || id, unixepoch() + ?3
     FROM campaigns WHERE state != 'CONCLUDED' AND (id IN (SELECT value FROM json_each(?1))
       OR circle_id IN (SELECT id FROM circles WHERE owner_user_id = ?2))
     ON CONFLICT (id) DO UPDATE SET
       payload = excluded.payload, run_at = excluded.run_at, state = 'pending', attempts = 0, last_error = NULL`
  ).bind(JSON.stringify(campaignIds), person, seconds)
}

/**
 * Nobody is in a campaign (`?1`), and nobody can run it (`canAct`). Ghosts and bots are not
 * somebody (a seat says so, whatever its signup does); a person whose account is switched off is. Never one still hidden from a game site's
 * GM who hasn't signed in (`src/sites/backport.ts`), or with an invite waiting on somebody to be
 * its GM (`src/campaigns/again.ts`): it is waiting for them.
 */
const NOBODY = `NOT EXISTS (SELECT 1 FROM campaign_members m JOIN users u ON u.person_id = m.user_id
    WHERE m.campaign_id = ?1 AND m.ghost = 0 AND coalesce(u.bot, 0) = 0)
  AND NOT EXISTS (SELECT 1 FROM signups s JOIN users u ON u.person_id = s.user_id
    WHERE s.target_type = 'campaign_forming' AND s.target_id = ?1 AND s.state IN ('in', 'waitlisted')
      AND coalesce(u.bot, 0) = 0
      AND NOT EXISTS (SELECT 1 FROM campaign_members m WHERE m.campaign_id = ?1 AND m.user_id = s.user_id))
  AND NOT EXISTS (SELECT 1 FROM campaigns c JOIN circles ci ON ci.id = coalesce(c.circle_id, '${FIRST_CIRCLE_ID}')
    JOIN users u ON u.person_id = ci.owner_user_id WHERE c.id = ?1)
  AND NOT EXISTS (SELECT 1 FROM site_backports WHERE campaign_id = ?1 AND uncovered_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM named_invites WHERE campaign_id = ?1 AND role = 'gm' AND declined_at IS NULL)`

/**
 * A campaign somebody left with their account: if nobody is left, it goes when it is empty, as
 * one deleted on its game site does, and is concluded when it isn't. A game site's own stays there,
 * and is no longer linked.
 */
export async function nobodyLeft(env: Env, payload: Record<string, unknown>): Promise<void> {
  const { campaignId, since } = payload as { campaignId: string; since: number }
  const left = () =>
    env.DB.prepare(
      `SELECT c.state, ci.owner_user_id AS owner FROM campaigns c
       LEFT JOIN circles ci ON ci.id = c.circle_id WHERE c.id = ?1 AND ${NOBODY}`
    )
      .bind(campaignId)
      .first<{ state: string; owner: PersonId | null }>()
  const now = await left()
  if (!now) return
  if (now.state !== 'CONCLUDED') {
    // A ghost's seat is somebody's history there.
    const bare = `${NOBODY} AND NOT EXISTS (SELECT 1 FROM campaign_members WHERE campaign_id = ?1)`
    if (await removeIfEmpty(env, campaignId, null, { nobodyLeft: true }, bare)) {
      if (now.owner !== null) await myCampaignsLeftEmpty(env, now.owner)
      return
    }
    // Who played whom, while its site can still be asked. It never says so of one it hides, or has no more.
    const waited = Date.now() / 1000 - since > SITE_SAYS_SECONDS
    if (!(await keepCharacters(env, campaignId)) && !waited)
      throw new NotYet(600, 'a site can’t say yet')
    // Somebody may have joined meanwhile, and concluding is final.
    if (!(await left())) return
  }
  await concludeNow(env, campaignId, null)
  // Nobody is there to be its GM in a copy, so its site is told by the link being gone.
  const at = Math.floor(Date.now() / 1000)
  await env.DB.batch([
    env.DB.prepare('DELETE FROM site_links WHERE campaign_id = ?').bind(campaignId),
    ...[...(await copiedOn(env, campaignId))].flatMap(site =>
      takeCharactersOff(env, site, at, '?4', campaignId)
    )
  ])
}
