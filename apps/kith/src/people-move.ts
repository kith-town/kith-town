import type { Env } from './env.ts'
import type { DiscordId, PersonId } from './people.ts'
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
  ['interest_claims', 'confirmed_by'],
  ['funnel_events', 'user_id'],
  ['audit_log', 'actor_user_id'],
  ['game_days', 'host_user_id'],
  ['date_polls', 'opened_by'],
  ['poll_responses', 'user_id'],
  ['pages', 'updated_by'],
  ['stop_signs', 'user_id'],
  ['suggestions', 'author_user_id'],
  ['api_tokens', 'user_id'],
  ['discord_tokens', 'user_id'],
  ['circle_visits', 'user_id'],
  ['circle_organisers', 'user_id'],
  ['circle_organisers', 'added_by'],
  ['circles', 'owner_user_id'],
  ['surveys', 'created_by'],
  ['survey_answers', 'user_id'],
  ['site_backports', 'gm_user_id'],
  ['feedback', 'sender'],
  ['feed_aliases', 'user_id']
]

/**
 * Moves everything Kith holds for one person onto another, in one batch:
 * somebody who signed up by email (`account:<id>`) attaching their Discord.
 * Not merging, `to` is nobody yet and `from`'s row becomes theirs. Merging,
 * `to` is somebody already (they also signed in with Discord before) and the
 * two become one: `to` keeps their own row and, where both had one, their own
 * seat or answer. The caller says which, as the person agreed to it: should
 * Kith know better by the time the batch runs, it fails rather than turn one
 * into the other (the row clashes on its key, or a merged-away row is left
 * named by nobody).
 *
 * Foreign keys are checked when the batch commits, so the person's row and
 * every row naming them move together. `first` runs in the same batch, ahead
 * of the move: the attachment that makes it theirs, so both land or neither.
 */
export async function movePerson(
  env: Env,
  from: PersonId,
  to: PersonId,
  /** The Discord they have from now on. */
  discordId: DiscordId,
  merge: boolean,
  first: readonly D1PreparedStatement[] = []
): Promise<void> {
  if (from === to) return
  const statements = [env.DB.prepare('PRAGMA defer_foreign_keys = on'), ...first]
  if (!merge)
    // Somebody to DM now: the stand-in's row said nobody (`welcomeStandIn`).
    statements.push(
      env.DB.prepare(
        "UPDATE users SET discord_id = ?, discord_user_id = ?, dm_state = 'unknown' WHERE discord_id = ?"
      ).bind(to, discordId, from)
    )
  if (merge) statements.push(...reconcile(env, from, to))
  for (const [table, column] of PERSON_COLUMNS)
    statements.push(
      env.DB.prepare(`UPDATE OR IGNORE ${table} SET ${column} = ? WHERE ${column} = ?`).bind(
        to,
        from
      )
    )
  // A circle that named them its admin.
  statements.push(
    env.DB.prepare('UPDATE circle_settings SET value = ? WHERE key = ? AND value = ?').bind(
      JSON.stringify(to),
      SETTING_KEYS.adminUserId,
      JSON.stringify(from)
    )
  )
  // The reminders Kith emailed them, by the label's person suffix
  // (`src/notify/email-reminders.ts`), so their export and delete still find
  // them; one both already had goes.
  statements.push(
    env.DB.prepare(
      `UPDATE OR IGNORE publications SET id = substr(id, 1, length(id) - length(?2)) || ?1
       WHERE surface = 'email' AND substr(id, -length(?2) - 1) = ':' || ?2`
    ).bind(to, from),
    env.DB.prepare(
      `DELETE FROM publications WHERE surface = 'email' AND substr(id, -length(?1) - 1) = ':' || ?1`
    ).bind(from)
  )
  // Merged: the stand-in's calendar links keep answering, for the one person,
  // until a rotate on Account. (A new password that later takes the Discord
  // off again leaves them; rotating is how to stop an old link.)
  if (merge)
    statements.push(
      env.DB.prepare(
        'INSERT OR IGNORE INTO feed_aliases (token, user_id) SELECT feed_token, ? FROM users WHERE discord_id = ?'
      ).bind(to, from)
    )
  // Merged: what could not move (a seat or answer `to` already had) goes
  // with `from`'s own row.
  if (merge) {
    // A choice either of them made to hear more stays made.
    statements.push(
      env.DB.prepare(
        `UPDATE users SET email_reminders = max(email_reminders,
           coalesce((SELECT email_reminders FROM users WHERE discord_id = ?2), 0))
         WHERE discord_id = ?1`
      ).bind(to, from)
    )
    // Still somebody: else the batch fails here (the key cannot be null).
    statements.push(
      env.DB.prepare(
        'INSERT INTO users (discord_id) SELECT NULL WHERE NOT EXISTS (SELECT 1 FROM users WHERE discord_id = ?)'
      ).bind(to)
    )
    for (const [table, column] of PERSON_COLUMNS)
      statements.push(env.DB.prepare(`DELETE FROM ${table} WHERE ${column} = ?`).bind(from))
    statements.push(env.DB.prepare('DELETE FROM users WHERE discord_id = ?').bind(from))
  }
  await env.DB.batch(statements)
}

/**
 * Both of them on one table, session or signup, merging: the one person keeps
 * the livelier of the two. Whoever of them ran the table still does; a live
 * seat beats a ghost one and brings its character where the other had none;
 * an "in" beats any other answer. What is left of `from` then goes.
 */
function reconcile(env: Env, from: PersonId, to: PersonId): D1PreparedStatement[] {
  const fromSeat = (column: string) =>
    `(SELECT ${column} FROM campaign_members f WHERE f.campaign_id = campaign_members.campaign_id AND f.user_id = ?2)`
  const character = [
    'character_name',
    'character_sheet_url',
    'character_description',
    'character_set_at'
  ]
  // The character goes as a set, from the seat that stays live, or from the
  // only one of the two that has one.
  const hasOne = (seat: (column: string) => string) =>
    `(${seat('character_name')} IS NOT NULL OR ${seat('character_sheet_url')} IS NOT NULL OR ${seat('character_description')} IS NOT NULL)`
  const takeTheirs = `(${hasOne(fromSeat)} AND ((ghost = 1 AND ${fromSeat('ghost')} = 0)
    OR NOT ${hasOne(column => column)}))`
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
         ${character.map(column => `${column} = CASE WHEN ${takeTheirs} THEN ${fromSeat(column)} ELSE ${column} END`).join(',\n         ')}
       WHERE user_id = ?1 AND campaign_id IN (SELECT campaign_id FROM campaign_members WHERE user_id = ?2)`
    ).bind(to, from),
    env.DB.prepare(
      `UPDATE signups SET state = 'in' WHERE user_id = ?1 AND state <> 'in'
       AND EXISTS (SELECT 1 FROM signups f WHERE f.user_id = ?2 AND f.state = 'in'
         AND f.target_type = signups.target_type AND f.target_id = signups.target_id)`
    ).bind(to, from),
    // The merged answer, and whatever was recorded on the other's row.
    env.DB.prepare(
      `UPDATE attendance SET
         intent = ${mergedIntent},
         attended = ${register.attended},
         attended_source = ${register.source},
         note = coalesce(note, ${fromSession('note')}),
         tables_played = coalesce(tables_played, ${fromSession('tables_played')})
       WHERE user_id = ?1 AND session_id IN (SELECT session_id FROM attendance WHERE user_id = ?2)`
    ).bind(to, from)
  ]
}
