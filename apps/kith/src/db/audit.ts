/**
 * The names the audit trail is written under.
 *
 * Every one of these is spelled **once**. A reader that matches on a string
 * literal silently stops counting the day the writer's spelling changes, and
 * "silently stops counting" is the worst failure a statistic has: the number
 * stays plausible. `p7/12-inbound-change` writes `SESSION_MOVED` from the other
 * line of this phase, which is exactly the kind of second writer that makes a
 * shared constant worth having.
 *
 * These are the two kinds the schedule statistics read. The rest of the trail
 * still spells its own action inline — they are moved here as something wants
 * to read them, not ahead of it.
 */

/** A session is off, said before it was to be played. */
export const SESSION_CANCELLED = 'session.cancel'

/** Its GM said afterwards that it never happened (`cancelPlayed`). */
export const SESSION_CANCELLED_AFTER = 'session.cancel-after'

/** A game site saw the group play, with nothing on the calendar (`src/sites/played.ts`). */
export const SESSION_SEEN_PLAYED = 'session.seen-played'

/** Its GM wrote the party a note about it, changed it or took it off (`src/sessions/note.ts`). */
export const SESSION_NOTED = 'session.note'

/** A session's date changed. Written wherever a session moves, by anybody. */
export const SESSION_MOVED = 'session.move'

/**
 * A session reached its quorum and confirmed itself.
 *
 * Written by the clock rather than by a person, so its `actor_user_id` is null:
 * nobody decided this, the count did.
 */
export const SESSION_CONFIRMED = 'session.confirm'

/**
 * Somebody assigned to a session said they cannot make it, under a rule where
 * that is enough to move the evening.
 *
 * Its `actor_user_id` is the person who said so — unlike `SESSION_CONFIRMED`,
 * this *was* somebody's decision, and the trail should say whose. It is the row
 * that explains a JEOPARDY nothing counted its way into, which is otherwise the
 * one state change in this repo with no visible cause.
 */
export const SESSION_VETOED = 'session.veto'

/** The GM plays without whoever is out, and puts one they called off back on. */
export const SESSION_PLAY_WITHOUT = 'session.play-without'
export const SESSION_RESTORED = 'session.restore'
/** Its GM takes answers again after locking it. */
export const SESSION_UNLOCKED = 'session.unlock'
/**
 * Whoever a session on hold was put to picked "Find another date". Its actor
 * may settle the poll that opens (`wasAsked`), which is the end of that one ask.
 */
export const RESCHEDULE_CHOSEN = 'session.reschedule-chosen'
/** Its GM said there won't be a recap of it, so the Inbox stops asking (`recapWaived`). */
export const SESSION_NO_RECAP = 'session.no-recap'

/** Its GM doesn't want help finding a first date, so their Inbox stops offering it (`src/campaigns/ready-to-date.ts`). */
export const CAMPAIGN_NO_DATE = 'campaign.no-date'
/** They were asked about email and chose to keep word of sessions on Kith.town (`src/notify/email-choice.ts`). */
export const PERSON_NO_EMAIL = 'person.no-email'
