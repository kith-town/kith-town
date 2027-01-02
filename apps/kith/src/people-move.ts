import { MAX_AWAY } from './availability/fits.ts'
import type { Env } from './env.ts'
import type { DiscordId, PersonId } from './people.ts'
import { oneCharacter } from './campaigns/signup-character.ts'
import { mergedSeats } from './campaigns/merged-seats.ts'
import { SETTING_KEYS } from './db/settings.ts'

/**
 * Every column that names a person, by table. Where a table holds one row per
 * person and thing (a seat, an answer), moving a person onto one who already
 * has that row keeps theirs: the update skips it, and the leftover goes with
 * the old person. Keep this beside `privacy/delete.ts`: a new person-keyed
 * column joins both.
 */
export const PERSON_COLUMNS: readonly (readonly [table: string, column: string])[] = [
  ['attendance', 'user_id'],
  ['campaign_members', 'user_id'],
  ['signups', 'user_id'],
  ['session_logs', 'author'],
  ['server_requests', 'user_id'],
  ['server_requests', 'decided_by'],
  ['join_requests', 'user_id'],
  ['join_requests', 'decided_by'],
  ['funnel_events', 'user_id'],
  ['audit_log', 'actor_user_id'],
  ['date_polls', 'opened_by'],
  ['poll_responses', 'user_id'],
  ['wiki_pages', 'player_id'],
  ['wiki_pages', 'changed_by'],
  ['wiki_edits', 'person_id'],
  ['stop_signs', 'user_id'],
  ['stop_signs', 'gm_user_id'],
  ['suggestions', 'author_user_id'],
  ['circle_visits', 'user_id'],
  ['circles', 'owner_user_id'],
  ['surveys', 'created_by'],
  ['survey_answers', 'user_id'],
  ['survey_templates', 'user_id'],
  ['person_conduct', 'user_id'],
  ['person_availability', 'user_id'],
  ['blocks', 'user_id'],
  ['blocks', 'blocked_id'],
  ['site_backports', 'gm_user_id'],
  ['site_links', 'gm_user_id'],
  ['feedback', 'sender'],
  ['unread_news', 'user_id'],
  ['unread_recaps', 'user_id'],
  ['push_devices', 'user_id'],
  ['named_invites', 'user_id'],
  ['played_again', 'made_by'],
  ['feed_aliases', 'user_id'],
  ['person_ids', 'user_id']
]

/** In a merge, once the rows have moved: one of the two asked for notifications, and a device is there for them. */
const NOTIFIED = `(max(f.push_notices, users.push_notices) = 1
  AND EXISTS (SELECT 1 FROM push_devices WHERE user_id = ?1))`

/** Who somebody plays, on a roster row and a signup alike: moved as a set. */
const character = ['character_name', 'character_sheet_url', 'character_set_at', 'character_site']
const CHARACTER = character.join(', ')

/**
 * Makes two of Kith's people one, in one batch: somebody who signed up by
 * email attaching a Discord that Kith knows as somebody already. `to` is who
 * they stay, `from` whoever that Discord was: everything `from` had becomes
 * `to`'s, with the Discord itself and the name and picture it shows. Where
 * both had a seat or an answer, `to` keeps one of the two (`reconcile`), and
 * what is left of `from` goes. The caller asks them first. Should either be
 * gone by the time the batch runs, it fails and nothing changes.
 *
 * Foreign keys are checked when the batch commits, so the rows and what they
 * name move together. `first` runs in the same batch, ahead of the move: the
 * attachment that makes it theirs, so both land or neither.
 */
export async function mergePeople(
  env: Env,
  from: PersonId,
  to: PersonId,
  discordId: DiscordId,
  first: readonly D1PreparedStatement[] = []
): Promise<void> {
  if (from === to) return
  const statements = [
    env.DB.prepare('PRAGMA defer_foreign_keys = on'),
    ...first,
    // One at a time may have a Discord: it comes off the one, then goes on the other.
    env.DB.prepare(
      'UPDATE users SET discord_user_id = NULL WHERE person_id = ? AND discord_user_id = ?'
    ).bind(from, discordId),
    failUnlessChanged(env),
    env.DB.prepare(
      `UPDATE users SET discord_user_id = ?3, (username, global_name, avatar, dm_state, bot) =
         (SELECT username, coalesce(global_name, users.global_name), avatar, dm_state, bot
          FROM users f WHERE f.person_id = ?2)
       WHERE person_id = ?1`
    ).bind(to, from, discordId),
    failUnlessChanged(env),
    ...reconcile(env, from, to),
    ...renamePerson(env, from, to),
    // On a roster as one and signed up as the other.
    ...oneCharacter(env, to)
  ]
  // `from`'s calendar links keep answering, for the one person, until a
  // rotate on Account.
  statements.push(
    env.DB.prepare(
      'INSERT OR IGNORE INTO feed_aliases (token, user_id) SELECT feed_token, ? FROM users WHERE person_id = ?'
    ).bind(to, from),
    // A job or a posted button that names `from` still finds them (`currentPerson`).
    env.DB.prepare('INSERT OR REPLACE INTO person_ids (old_id, user_id) VALUES (?, ?)').bind(
      from,
      to
    ),
    // What either of them chose stays chosen: reminders by email turned on,
    // notifications asked for, the bot's DMs turned off or asked for, a time zone picked.
    env.DB.prepare(
      `UPDATE users SET (email_reminders, push_notices, bot_dms, timezone, email_timezone) =
         (SELECT CASE WHEN ${NOTIFIED} THEN 0 ELSE max(f.email_reminders, users.email_reminders) END,
                 CASE WHEN ${NOTIFIED} OR max(f.email_reminders, users.email_reminders) = 0
                   THEN max(f.push_notices, users.push_notices) ELSE 0 END,
                 CASE WHEN min(f.bot_dms, users.bot_dms) = 0 THEN 0 ELSE max(f.bot_dms, users.bot_dms) END,
                 coalesce(users.timezone, f.timezone), CASE WHEN coalesce(users.timezone, f.timezone) IS NULL THEN coalesce(users.email_timezone, f.email_timezone) END
          FROM users f WHERE f.person_id = ?2)
       WHERE person_id = ?1`
    ).bind(to, from)
  )
  // Both played the same one again: the second campaign still follows it, by nobody (`played_again`).
  statements.push(
    env.DB.prepare('UPDATE played_again SET made_by = NULL WHERE made_by = ?').bind(from)
  )
  // What could not move (a seat or answer `to` already had) goes with `from`'s own row.
  for (const [table, column] of PERSON_COLUMNS)
    statements.push(env.DB.prepare(`DELETE FROM ${table} WHERE ${column} = ?`).bind(from))
  statements.push(env.DB.prepare('DELETE FROM users WHERE person_id = ?').bind(from))
  await env.DB.batch(statements)
}

/**
 * Everything written down under one id written under another, but the `users`
 * row: every column naming a person, and the ids kept inside text (a circle's
 * admin, the publications ledger, the audit log). Where `to` has the same row
 * already, `from`'s stays as it was.
 */
export function renamePerson(env: Env, from: PersonId, to: PersonId): D1PreparedStatement[] {
  // In a ledger key or label the id is one part between colons, or the start
  // of one: a server invite's key is `<person>.<circle>` (`src/jobs/invite.ts`).
  const renamed = (column: string) => {
    const swapped = `replace(replace(':' || ${column} || ':', ':' || ?2 || ':', ':' || ?1 || ':'), ':' || ?2 || '.', ':' || ?1 || '.')`
    return `substr(${swapped}, 2, length(${swapped}) - 2)`
  }
  return [
    ...PERSON_COLUMNS.map(([table, column]) =>
      env.DB.prepare(`UPDATE OR IGNORE ${table} SET ${column} = ? WHERE ${column} = ?`).bind(
        to,
        from
      )
    ),
    env.DB.prepare('UPDATE circle_settings SET value = ? WHERE key = ? AND value = ?').bind(
      JSON.stringify(to),
      SETTING_KEYS.adminUserId,
      JSON.stringify(from)
    ),
    // What Kith has sent them, so nothing is sent twice and their export and
    // delete still find what was emailed.
    env.DB.prepare(
      `UPDATE OR IGNORE publications SET id = ${renamed('id')}, target_id = ${renamed('target_id')}
       WHERE instr(id, ':' || ?2) > 0`
    ).bind(to, from),
    env.DB.prepare(
      `DELETE FROM publications WHERE surface = 'email' AND substr(id, -length(?1) - 1) = ':' || ?1`
    ).bind(from),
    // Who was added, removed or let in: a table they were taken off still refuses them.
    env.DB.prepare('UPDATE audit_log SET target_id = ? WHERE target_id = ?').bind(to, from),
    env.DB.prepare(
      'UPDATE audit_log SET detail = replace(detail, ?2, ?1) WHERE instr(detail, ?2) > 0'
    ).bind(JSON.stringify(to), JSON.stringify(from))
  ]
}

/** Ends the batch with nothing changed when the statement before found no row: the key cannot be null. */
export const failUnlessChanged = (env: Env): D1PreparedStatement =>
  env.DB.prepare('INSERT INTO users (feed_token) SELECT NULL WHERE changes() = 0')

/**
 * Both of them on one table, session or signup, merging: the one person keeps
 * the livelier of the two. Whoever of them ran the table still does; a live
 * seat beats a ghost one and brings its character where the other had none;
 * the seat counts from when the first of them joined; an "in" beats any other
 * answer, and a place in the queue beats none. What is left of `from` then goes.
 */
function reconcile(env: Env, from: PersonId, to: PersonId): D1PreparedStatement[] {
  const fromSeat = (column: string) =>
    `(SELECT ${column} FROM campaign_members f WHERE f.campaign_id = campaign_members.campaign_id AND f.user_id = ?2)`
  // The character goes as a set, from the seat that stays live, or from the
  // other where theirs never had one, that it was taken off included.
  const hasOne = (seat: (column: string) => string) =>
    `(${seat('character_name')} IS NOT NULL OR ${seat('character_sheet_url')} IS NOT NULL)`
  const takeTheirs = `((${hasOne(fromSeat)} OR ${fromSeat('character_set_at')} IS NOT NULL) AND ghost = 1 AND ${fromSeat('ghost')} = 0
    OR NOT ${hasOne(column => column)} AND character_set_at IS NULL)`
  const fromSession = (column: string) =>
    `(SELECT ${column} FROM attendance f WHERE f.session_id = attendance.session_id AND f.user_id = ?2)`
  // An "in" from either stands; else an answer only one of them gave.
  const mergedIntent = `(CASE WHEN ${fromSession('intent')} = 'in' THEN 'in'
    ELSE coalesce(intent, ${fromSession('intent')}) END)`
  // The register: a GM's word stands over an assumed one; two of a kind
  // count present if either does (never a no-show that wasn't), except an
  // assumed pair where either of them said "out" and the merged answer is not
  // "in", which fails downwards, as assumptions do.
  const theirs = fromSession('attended')
  const either = (pick: 'max' | 'min') =>
    `coalesce(${pick}(attended, ${theirs}), attended, ${theirs})`
  const gm = (source: string) => `coalesce(${source}, '') = 'gm'`
  const theirSource = fromSession('attended_source')
  const register = {
    attended: `CASE WHEN ${gm('attended_source')} AND ${gm(theirSource)} THEN ${either('max')}
      WHEN ${gm('attended_source')} THEN attended
      WHEN ${gm(theirSource)} THEN ${theirs}
      WHEN ${mergedIntent} <> 'in' AND (intent = 'out' OR ${fromSession('intent')} = 'out')
        THEN ${either('min')}
      ELSE ${either('max')} END`,
    source: `CASE WHEN ${gm('attended_source')} OR ${gm(theirSource)} THEN 'gm'
      ELSE coalesce(attended_source, ${theirSource}) END`
  }
  return [
    env.DB.prepare(
      `UPDATE campaign_members SET
         role = CASE WHEN ${fromSeat('role')} = 'gm' THEN 'gm' ELSE role END,
         ghost = min(ghost, ${fromSeat('ghost')}),
         joined_at = min(joined_at, ${fromSeat('joined_at')}),
         ${character.map(column => `${column} = CASE WHEN ${takeTheirs} THEN ${fromSeat(column)} ELSE ${column} END`).join(',\n         ')}
       WHERE user_id = ?1 AND campaign_id IN (SELECT campaign_id FROM campaign_members WHERE user_id = ?2)`
    ).bind(to, from),
    // Signed up as both, theirs is the character of the one that holds a place, none if
    // it has none; of two alike, the only one there is.
    env.DB.prepare(
      `UPDATE signups SET (${CHARACTER}) = (SELECT ${CHARACTER} FROM signups f
         WHERE f.user_id = ?2 AND f.target_type = signups.target_type AND f.target_id = signups.target_id)
       WHERE user_id = ?1 AND EXISTS (SELECT 1 FROM signups f
         WHERE f.user_id = ?2
           AND f.target_type = signups.target_type AND f.target_id = signups.target_id
           AND CASE f.state IN ('in', 'waitlisted') - (signups.state IN ('in', 'waitlisted'))
             WHEN 1 THEN 1
             WHEN 0 THEN signups.character_name IS NULL AND signups.character_set_at IS NULL
             ELSE 0 END)`
    ).bind(to, from),
    // Each read by their own signup, so before those become one.
    ...mergedSeats(env, from, to),
    env.DB.prepare(
      `UPDATE signups SET state = 'in' WHERE user_id = ?1 AND state <> 'in'
       AND EXISTS (SELECT 1 FROM signups f WHERE f.user_id = ?2 AND f.state = 'in'
         AND f.target_type = signups.target_type AND f.target_id = signups.target_id)`
    ).bind(to, from),
    // Else a place in a queue, while there still is one, stands over no place at all.
    env.DB.prepare(
      `UPDATE signups SET (state, position) = (SELECT f.state, f.position FROM signups f
         WHERE f.user_id = ?2 AND f.target_type = signups.target_type AND f.target_id = signups.target_id)
       WHERE user_id = ?1 AND state NOT IN ('in', 'waitlisted')
         AND EXISTS (SELECT 1 FROM signups f WHERE f.user_id = ?2 AND f.state = 'waitlisted'
           AND f.target_type = signups.target_type AND f.target_id = signups.target_id)
         AND EXISTS (SELECT 1 FROM campaigns c WHERE c.id = signups.target_id AND c.state = 'FORMING')`
    ).bind(to, from),
    // The dates either of them is away, the soonest of them if that is more than fit, and the days of the week `to` said, or else `from`.
    env.DB.prepare(
      `UPDATE person_availability SET
         days = CASE WHEN person_availability.days = '[]' THEN f.days ELSE person_availability.days END,
         away = (SELECT json_group_array(json(value)) FROM (
           SELECT value FROM (SELECT value FROM json_each(person_availability.away)
             UNION SELECT value FROM json_each(f.away))
           WHERE value ->> 'until' >= date('now', '-1 day')
           ORDER BY value ->> 'from' LIMIT ${MAX_AWAY}))
       FROM (SELECT days, away FROM person_availability WHERE user_id = ?2) f
       WHERE user_id = ?1`
    ).bind(to, from),
    // The merged answer, and whatever was recorded on the other's row. An "out" the GM hasn't played without still holds.
    env.DB.prepare(
      `UPDATE attendance SET
         intent = ${mergedIntent},
         attended = ${register.attended},
         attended_source = ${register.source},
         excused = CASE WHEN (intent = 'out' AND excused = 0)
             OR (${fromSession('intent')} = 'out' AND ${fromSession('excused')} = 0)
           THEN 0 ELSE max(excused, ${fromSession('excused')}) END,
         note = coalesce(note, ${fromSession('note')}),
         tables_played = coalesce(tables_played, ${fromSession('tables_played')})
       WHERE user_id = ?1 AND session_id IN (SELECT session_id FROM attendance WHERE user_id = ?2)`
    ).bind(to, from)
  ]
}
