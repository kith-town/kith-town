import { FIRST_CIRCLE_ID } from '../db/schema.ts'
import type { Env } from '../env.ts'
import { discordOf } from '../db/users.ts'
import { HELD } from '../jobs/held.ts'
import { accountIdIn, type PersonId } from '../people.ts'

/**
 * Deleting a Kith.town account switches it off (Jrvs, Dec 22): nothing Kith
 * holds is erased, and the accounts on the game sites stay. The person is
 * signed out everywhere, nothing reaches them, and the campaigns nobody else
 * can run are hidden from everybody. Signing in on Kith.town again puts it all
 * back ({@link switchOn}). Erasing is Delete my data (`privacy/delete.ts`).
 */
export async function switchOff(env: Env, person: PersonId, now: Date): Promise<void> {
  const accounts = `SELECT account_id FROM sign_in_accounts
    WHERE (?1 IS NULL AND account_id = ?2) OR discord_id = ?1 OR linked_discord_id = ?1`
  const whose = [await discordOf(env, person), accountIdIn(person)] as const
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET off_at = coalesce(off_at, ?2) WHERE discord_id = ?1').bind(
      person,
      Math.floor(now.getTime() / 1000)
    ),
    ...settle(env),
    env.DB.prepare(`DELETE FROM sign_in_passes WHERE account_id IN (${accounts})`).bind(...whose),
    env.DB.prepare(`DELETE FROM sign_in_sessions WHERE account_id IN (${accounts})`).bind(...whose)
  ])
}

/**
 * They signed in on Kith.town (again): the account is on, and their campaigns
 * show. At every such sign-in, since campaigns can have come to them from an
 * account switched off (two people merged).
 */
export async function switchOn(env: Env, person: PersonId): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET off_at = NULL WHERE discord_id = ?').bind(person),
    ...settle(env)
  ])
}

/** Whether somebody's Kith.town account is switched off. */
export async function isOff(env: Env, person: PersonId): Promise<boolean> {
  const row = await env.DB.prepare('SELECT off_at FROM users WHERE discord_id = ?')
    .bind(person)
    .first<{ off_at: number | null }>()
  return row?.off_at != null
}

/**
 * Hides or shows whatever should be, by who can run it now. Every hour as well
 * as at each switch: a GM added, taken off or erased changes the answer too.
 */
export async function settleCampaigns(env: Env): Promise<void> {
  await env.DB.batch(settle(env))
}

/** Somebody who can run the campaign (`canAct`: its GM, or its circle's), whose account is as asked. */
const runBy = (account: string) => `(
  EXISTS (SELECT 1 FROM campaign_members m JOIN users u ON u.discord_id = m.user_id
    WHERE m.campaign_id = campaigns.id AND m.role = 'gm' AND m.ghost = 0
      AND coalesce(u.bot, 0) = 0 AND ${account})
  OR EXISTS (SELECT 1 FROM circles c JOIN users u ON u.discord_id = c.owner_user_id
    WHERE c.id = coalesce(campaigns.circle_id, '${FIRST_CIRCLE_ID}') AND ${account}))`

/** Hidden: somebody switched off could run it, and nobody whose account is on can. */
const HIDDEN = `(${runBy('u.off_at IS NOT NULL')} AND NOT ${runBy('u.off_at IS NULL')})`
const CHANGING = `(campaigns.off_at IS NOT NULL) <> ${HIDDEN}`

/**
 * The statements, for a batch after the change they answer. The sessions still
 * to come are projected again, which puts them up or takes them down
 * (`jobs/held.ts`), and the jobs held meanwhile are let go: one whose campaign
 * is still hidden is held again.
 */
function settle(env: Env): D1PreparedStatement[] {
  return [
    env.DB.prepare(
      `INSERT INTO jobs (id, kind, payload, idempotency_key, run_at)
       SELECT 'session.project:' || s.id, 'session.project', json_object('sessionId', s.id),
         'session.project:' || s.id, unixepoch()
       FROM sessions s JOIN campaigns ON campaigns.id = s.campaign_id
       WHERE s.starts_at > unixepoch() AND s.state NOT IN ('CANCELLED', 'PLAYED') AND ${CHANGING}
       ON CONFLICT (id) DO UPDATE SET
         run_at = excluded.run_at, state = 'pending', attempts = 0, last_error = NULL`
    ),
    env.DB.prepare(
      `UPDATE jobs SET run_at = unixepoch() WHERE state = 'pending' AND last_error = ?
       AND EXISTS (SELECT 1 FROM campaigns WHERE off_at IS NOT NULL AND ${CHANGING})`
    ).bind(HELD),
    env.DB.prepare(
      `UPDATE campaigns SET off_at = CASE WHEN off_at IS NULL THEN unixepoch() END WHERE ${CHANGING}`
    )
  ]
}
