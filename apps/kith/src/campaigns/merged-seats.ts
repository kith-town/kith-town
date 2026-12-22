import { FIRST_CIRCLE_ID } from '../db/schema.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { CHECK_JOB } from './claims.ts'

/**
 * Where two people became one, `?1` staying and `?2` going: what the audit log
 * last says about their seat at a table (`seat-record.ts`), written while each
 * is still under their own name.
 */

const lastAbout = (person: '?1' | '?2') => `(SELECT a.rowid FROM audit_log a
  WHERE a.target_type = 'campaign' AND a.target_id = c.id AND a.created_at >= c.created_at
    AND a.action IN ('member.add', 'member.remove') AND json_extract(a.detail, '$.userId') = ${person}
  ORDER BY a.created_at DESC, a.rowid DESC LIMIT 1)`

const lastWas = (person: '?1' | '?2', what: string) =>
  `EXISTS (SELECT 1 FROM audit_log l WHERE l.rowid = ${lastAbout(person)} AND ${what})`

/** What was said to them at the door of the campaign's server: the one staying keeps their own. */
const atTheDoor = (person: '?1' | '?2', what = 'state') =>
  `(SELECT q.${what} FROM server_requests q WHERE q.user_id = ${person} AND q.circle_id = coalesce(c.circle_id, '${FIRST_CIRCLE_ID}'))`

/** Taken off by whoever runs it, which their own leaving is not. */
const keptOff = (person: '?1' | '?2') =>
  lastWas(
    person,
    `l.action = 'member.remove' AND coalesce(json_extract(l.detail, '$.self'), 0) <> 1
     AND coalesce(l.actor_user_id, '') <> ${person}`
  )

const KEPT_OFF = `(${keptOff('?1')} OR ${keptOff('?2')})`
const door = `coalesce(${atTheDoor('?1')}, ${atTheDoor('?2')}, '')`
const DECLINED = `(${door} = 'declined')`
/** Signup `s` holds no place yet: waiting at the door, or refused there and not signed up again since (`hasPlace`). */
const UNSURE = `(${door} = 'pending' OR (${DECLINED} AND (s.updated_at <=
  coalesce(${atTheDoor('?1', 'decided_at')}, ${atTheDoor('?2', 'decided_at')}, s.updated_at)
  OR EXISTS (SELECT 1 FROM jobs j WHERE j.kind = '${CHECK_JOB}' AND j.state <> 'done'
    AND json_extract(j.payload, '$.userId') = s.user_id
    AND json_extract(j.payload, '$.circleId') = coalesce(c.circle_id, '${FIRST_CIRCLE_ID}')))))`

/**
 * On the roster; or signed up while it forms; or signed up for one that has
 * started and held at the server's door since (`settlePlace` seats them). A
 * signup only waiting at that door, or refused there, undoes no GM's removal.
 */
const isOnIt = (person: '?1' | '?2') => `(
  EXISTS (SELECT 1 FROM campaign_members m WHERE m.campaign_id = c.id AND m.user_id = ${person})
  OR EXISTS (SELECT 1 FROM signups s WHERE s.target_type = 'campaign_forming' AND s.target_id = c.id
    AND s.user_id = ${person} AND CASE WHEN c.state = 'FORMING'
      THEN s.state IN ('in', 'waitlisted') AND NOT (${UNSURE} AND ${KEPT_OFF})
      ELSE s.state = 'in' AND NOT ${lastWas(person, "l.action = 'member.remove'")}
        AND NOT ${DECLINED} AND NOT ${KEPT_OFF} END))`

export function mergedSeats(env: Env, from: PersonId, to: PersonId): D1PreparedStatement[] {
  return [
    // On a table as either of them, the one person has come off it as neither.
    env.DB.prepare(
      `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
       SELECT lower(hex(randomblob(16))), ?1, 'member.add', 'campaign', c.id,
         json_object('userId', ?1, 'before', NULL, 'after', json_object('merged', json('true')))
       FROM campaigns c
       WHERE (${lastWas('?1', "l.action = 'member.remove'")} OR ${lastWas('?2', "l.action = 'member.remove'")})
         AND (${isOnIt('?1')} OR ${isOnIt('?2')})`
    ).bind(to, from),
    // On it as neither, a GM's removal of one stands over what the other did last: of
    // two, the one no game site's invite undoes (`via`), else the later.
    env.DB.prepare(
      `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail, created_at)
       SELECT lower(hex(randomblob(16))), r.actor_user_id, r.action, r.target_type, r.target_id,
         json_set(r.detail, '$.userId', ?1),
         (SELECT max(b.created_at) FROM audit_log b WHERE b.rowid IN (${lastAbout('?1')}, ${lastAbout('?2')}))
       FROM campaigns c JOIN audit_log r
         ON r.rowid = (SELECT k.rowid FROM audit_log k
           WHERE (k.rowid = ${lastAbout('?1')} AND ${keptOff('?1')})
             OR (k.rowid = ${lastAbout('?2')} AND ${keptOff('?2')})
           ORDER BY json_extract(k.detail, '$.via') IS NULL DESC, k.created_at DESC, k.rowid DESC LIMIT 1)
       WHERE ${lastAbout('?1')} IS NOT NULL AND ${lastAbout('?2')} IS NOT NULL
         AND NOT ${isOnIt('?1')} AND NOT ${isOnIt('?2')}`
    ).bind(to, from)
  ]
}
