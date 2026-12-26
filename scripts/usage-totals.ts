/**
 * How much each site is used, counted in the night's copies of their databases
 * (scripts/copy-databases.ts) and posted to Discord once a week
 * (apps/kith/src/obs/weekly-usage.ts). Totals only: nothing here reads out a
 * name, an id or anything somebody wrote.
 */
import type { Database } from 'bun:sqlite'

/** One database's totals. */
export type Usage = Record<string, number>

const DAY = 86_400_000
/** How long a sign-in lasts: `SESSION_MS` in packages/worker/src/auth/store.ts. */
const SESSION = 30 * DAY
/**
 * SalvageUnion.io's accounts from its move to account ids: rows written on December 22, 2026
 * for people who were there before.
 */
const MOVED = 'created_at BETWEEN 1797941544000 AND 1797941558000'

/**
 * Accounts with a sign-in made or renewed a week or more after they joined, and not yet run out:
 * so in the last 30 days. A sign-in renews in its second half, so a visit can take two weeks to show.
 */
const cameBack = (accounts: string, sessions: string, joined = 'a.created_at'): string =>
  `(SELECT count(*) FROM ${accounts} a WHERE EXISTS (SELECT 1 FROM ${sessions} s
      WHERE s.account_id = a.account_id AND s.expires_at > $now
        AND s.expires_at - ${SESSION} >= ${joined} + ${7 * DAY}))`

/**
 * Sessions that ended in the seven days before today, UTC, so each is in one week however late
 * the copy runs, of the campaigns `which` picks. Kept in seconds. One
 * that couldn't go ahead ends as PLAYED too, with nobody there.
 */
const played = (which = ''): string =>
  `(SELECT count(*) FROM sessions s WHERE s.state = 'PLAYED'
      AND s.ends_at * 1000 >= $today - ${7 * DAY} AND s.ends_at * 1000 < $today
      AND EXISTS (SELECT 1 FROM attendance t WHERE t.session_id = s.id AND t.attended = 1) ${which})`

const linkedTo = (site: string): string =>
  `AND EXISTS (SELECT 1 FROM site_links l WHERE l.campaign_id = s.campaign_id AND l.site = '${site}')`

const TOTALS: Readonly<Record<string, string>> = {
  // Kith.town keeps every site's sessions. Somebody signed up In counts while a campaign forms.
  orrey: `SELECT
    ${cameBack('sign_in_accounts', 'sign_in_sessions')} AS cameBack,
    (SELECT count(*) FROM campaigns c WHERE c.state != 'CONCLUDED' AND c.off_at IS NULL AND 2 <= (
      SELECT count(*) FROM (
        SELECT user_id FROM campaign_members WHERE campaign_id = c.id AND ghost = 0
        UNION
        SELECT user_id FROM signups WHERE target_type = 'campaign_forming' AND target_id = c.id
          AND state = 'in' AND c.state = 'FORMING'))) AS campaigns,
    ${played()} AS played,
    ${played(linkedTo('salvageunion'))} AS playedSalvageUnion,
    ${played(linkedTo('duality-town'))} AS playedDualityTown`,
  // A Pilot is saved once its wizard is finished.
  'su-shared': `SELECT
    (SELECT coalesce(sum(pilots), 0) FROM account_totals)
      + (SELECT coalesce(sum(pilots), 0) FROM games) AS characters,
    ${cameBack('accounts', 'sessions', `iif(a.${MOVED}, 0, a.created_at)`)} AS cameBack,
    (SELECT count(*) FROM (SELECT 1 FROM memberships GROUP BY game_id HAVING count(*) >= 2)) AS campaigns`,
  // Its builder saves as you go: finished is every required step but the domain cards, which need
  // the rules to count. A campaign's GM has no seat.
  'dh-shared': `SELECT
    (SELECT count(*) FROM characters WHERE deleted_at IS NULL AND json_valid(body)
      AND body ->> '$.class' IS NOT NULL AND body ->> '$.subclass' IS NOT NULL
      AND body ->> '$.ancestry' IS NOT NULL AND body ->> '$.community' IS NOT NULL
      AND body ->> '$.primary' IS NOT NULL AND body ->> '$.armor' IS NOT NULL
      AND body ->> '$.potion' IS NOT NULL AND body ->> '$.classItem' IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM json_each(body, '$.traits') WHERE value IS NULL)
      AND NOT EXISTS (SELECT 1 FROM json_each(body, '$.experiences') WHERE trim(value) = '')
    ) AS characters,
    ${cameBack('accounts', 'sessions')} AS cameBack,
    (SELECT count(DISTINCT table_id) FROM table_seats) AS campaigns`
}

/** The totals of the database called `name`, as they were at `at`. */
export function usageIn(name: string, db: Database, at: Date): Usage {
  const sql = TOTALS[name]
  if (sql === undefined) throw new Error('no totals for this database')
  const now = at.getTime()
  const today = now - (now % DAY)
  return db
    .query(sql.replaceAll('$now', String(now)).replaceAll('$today', String(today)))
    .get() as Usage
}
