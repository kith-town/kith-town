import { and, eq, isNull } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { FIRST_CIRCLE_ID } from '../circles/index.ts'
import { ORIGIN } from '../origins.ts'
import { fingerprint } from './fingerprint.ts'

/**
 * What a projector needs to know: the session and its campaign. Loaded from D1 every time a queue message is handled — never carried in
 * the message, which holds nothing but an id. The database is the source of
 * truth, so a message that has been sitting in the queue for a minute must not
 * project what was true when it was produced.
 *
 * Kith runs campaigns only (a one-shot is a campaign of one session). A
 * session left over from the retired game days has no campaign, and
 * `loadProjectionTarget` answers nothing for it, so nothing loaded here ever
 * has a null campaign. The type stays nullable for the rows callers build
 * themselves (`campaignTarget`).
 */
export interface ProjectionTarget {
  session: typeof schema.sessions.$inferSelect
  campaign: typeof schema.campaigns.$inferSelect | null
}

export async function loadProjectionTarget(
  env: Env,
  sessionId: string,
  /** A campaign switched off as well: to take down what it had up. */
  { evenOff = false }: { evenOff?: boolean } = {}
): Promise<ProjectionTarget | undefined> {
  const row = await db(env)
    .select({ session: schema.sessions, campaign: schema.campaigns })
    .from(schema.sessions)
    .leftJoin(
      schema.campaigns,
      and(
        eq(schema.sessions.campaignId, schema.campaigns.id),
        evenOff ? undefined : isNull(schema.campaigns.offAt)
      )
    )
    .where(eq(schema.sessions.id, sessionId))
    .get()

  // A session with no campaign is a retired game day's: nothing posts,
  // reminds or projects for it any more. Nor for a campaign switched off.
  return row?.campaign ? { session: row.session, campaign: row.campaign } : undefined
}

/**
 * A target for a row already known to be a campaign session.
 */
export function campaignTarget(
  session: ProjectionTarget['session'],
  campaign: ProjectionTarget['campaign']
): ProjectionTarget {
  return { session, campaign }
}

/** Which of its campaign's sessions it is: `Session 12`, or its own title. */
export function sessionName(target: ProjectionTarget): string {
  const { number, title } = target.session
  return number == null ? (title ?? 'This session') : `Session ${number}`
}

/** `Age of Umbra — Session 12`, or `Age of Umbra — Session 0` for an unnumbered one that was named. */
export function sessionTitle(target: ProjectionTarget): string {
  const { session, campaign } = target
  if (campaign) {
    const which = session.number == null ? session.title : `Session ${session.number}`
    return which ? `${campaign.name} — ${which}` : campaign.name
  }
  // A session with no campaign: a title is not worth throwing over.
  return session.location ? `Session — ${session.location}` : 'Session'
}

/**
 * Where it is: the session's own location. Both fingerprints read this, so
 * moving it moves the Discord event and the Google event together.
 */
export function locationOf({ session }: ProjectionTarget): string | null {
  return session.location ?? null
}

/**
 * Whether it meets in a voice channel, and which: the session's own when its
 * GM picked a place for it, or its campaign's.
 */
export function placeOf({ session, campaign }: ProjectionTarget) {
  return {
    locationType: session.locationType ?? campaign?.locationType ?? ('external' as const),
    voiceChannelId: session.discordVoiceChannelId ?? campaign?.discordVoiceChannelId ?? null
  }
}

/**
 * A fingerprint per surface, over exactly what that surface renders — because
 * the whole point of a fingerprint is to skip a write that would change
 * nothing. A shared one made moving the voice channel rewrite the *Google*
 * event, moving its `updated` for a field Google never showed, which is the
 * one thing phase 7's return path must not have to explain.
 */
export function discordProjectedContent(target: ProjectionTarget) {
  const { session } = target
  return {
    ...googleProjectedContent(target),
    /**
     * The event's description carries `orrey:session:<id>`, which is how an
     * event Kith already made is recognised when every record of its id has
     * been lost (#73). It is in the fingerprint because it is in the body: the
     * fingerprint covers exactly what the remote object shows, and leaving it
     * out would mean every event that predates the marker keeps a matching
     * fingerprint, never gets rewritten, and stays unrecognisable forever.
     *
     * Constant per session, so this moves each live event's fingerprint exactly
     * once — one PATCH each, on the first upsert after this lands.
     */
    sessionId: session.id,
    // The link back to the game, which the description also carries.
    link: sessionLink(target),
    // Decides EXTERNAL vs VOICE, and which of the two fields the event carries.
    ...placeOf(target)
  }
}

/**
 * Where on the site a session's people go to see who is coming: the game's home
 * base. The Discord event links here, so the event is the way in and Kith stays
 * the place things are decided.
 */
export function sessionLink({ campaign }: ProjectionTarget): string | null {
  return campaign ? `${SITE}/games/${encodeURIComponent(campaign.id)}` : null
}

/** The site people use. Not PUBLIC_ORIGIN, which is where Google pushes to. */
const SITE = ORIGIN

export function googleProjectedContent(target: ProjectionTarget) {
  const { session } = target
  return {
    title: sessionTitle(target),
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    location: locationOf(target),
    state: session.state
  }
}

export function discordFingerprint(target: ProjectionTarget): Promise<string> {
  return fingerprint(discordProjectedContent(target))
}

export function googleFingerprint(target: ProjectionTarget): Promise<string> {
  return fingerprint(googleProjectedContent(target))
}

/** The states of a campaign whose sessions go out to calendars (`isProjectable`). */
export const PUBLISHED: (typeof schema.campaigns.$inferSelect)['state'][] = ['FORMING', 'RUNNING']

/**
 * Whether Kith should be publishing this outward at all.
 *
 * A paused or concluded campaign has nothing to publish: a concluded
 * campaign's old sessions must not reappear on a calendar because a queue
 * message was redelivered. One still forming has only what its GM added by
 * hand, a Session 0 (`src/sessions/add.ts`), and that is published.
 *
 * A session with no campaign (one left from the retired game days) publishes
 * nothing.
 */
export function isProjectable({ campaign }: Pick<ProjectionTarget, 'campaign'>): boolean {
  return campaign !== null && PUBLISHED.includes(campaign.state) && campaign.offAt === null
}

/**
 * Whether the session's campaign has stopped, for now or for good. Its sessions
 * still on the books are neither reminded nor kept on a calendar.
 */
export function isResting({ campaign }: Pick<ProjectionTarget, 'campaign'>): boolean {
  return campaign?.state === 'HIATUS' || campaign?.state === 'CONCLUDED'
}

/**
 * The circle a session belongs to: its campaign's. Its channels, clock and
 * server are that circle's settings.
 */
export function targetCircle(target: Pick<ProjectionTarget, 'campaign'>): string {
  return target.campaign?.circleId ?? FIRST_CIRCLE_ID
}
