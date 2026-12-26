import type { PersonId } from '../people.ts'
import { and, asc, eq, gt, gte, inArray, lt } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { chunks } from '../db/chunks.ts'
import { db, schema } from '../db/index.ts'
import { SETTING_DEFAULTS, SETTING_KEYS } from '../db/settings.ts'
import { quorumOf, type Quorum } from '../attendance/quorum.ts'
import type { AttendanceRow } from '../attendance/render.ts'
import { isProjectable, sessionTitle, type ProjectionTarget } from '../projection/target.ts'
import { placesAt } from '../campaigns/claims.ts'

/**
 * One query behind two agendas.
 *
 * The console's agenda, the month grid and `/upcoming` all ask the same question
 * — what is on, between these two moments, and does it run — and #43 calls the
 * console page "the counterpart to `/upcoming`". A counterpart that computes the
 * same numbers a second way is a counterpart that will disagree with the first
 * one by phase 7, so there is one of these and everything reads it.
 *
 * **The window is an argument**, half-open, so that a month grid can ask for a
 * month that has already been and gone. So is the clock: this is a function of
 * rows and an `asOf`, the way `renderAttendancePost` is, which is what makes
 * what a page renders the same thing a test can render.
 */
export interface AgendaTally {
  in: number
  out: number
  maybe: number
  /** On the roster and has not said. Not the same as "out", and never counted as it. */
  noReply: number
}

export interface AgendaRow {
  sessionId: string
  title: string
  startsAt: number
  /**
   * The calendar day this falls on **in the guild's zone**, as `YYYY-MM-DD`, and
   * the heading a page puts above it.
   *
   * Grouped here rather than in the browser, and that is not only about being
   * testable in a repo with no DOM harness. Two people in two zones must not see
   * a session fall on different days: a Friday-evening session is a Friday
   * session for the table, whatever the reader's laptop says.
   */
  day: string
  dayLabel: string
  endsAt: number
  state: string
  location: string | null
  /** Its GM's word to the party. */
  note: string | null
  campaignId: string | null
  campaignName: string | null
  /** How many people the roster holds, so a tally reads against something. */
  rosterSize: number
  tally: AgendaTally
  /** The same shape `/upcoming` and the attendance post already render. */
  quorum: Quorum
  /**
   * Whether the clock has raised it. Read off `sessions.state` and **never**
   * recomputed here: the jeopardy check is what decides, and a page that decided
   * it again would disagree with the notice that went out.
   */
  inJeopardy: boolean
  /** A date poll is open to move it. */
  moving: boolean
  /** Who on its roster said they can't make it: the people `tally.out` counts. */
  out: PersonId[]
}

/** The envelope every page of the console reuses. */
export interface Agenda {
  /**
   * The console carries the same as-of line the Discord posts do, for the same
   * reason: what it shows is a reading, and the reader should know when of.
   */
  asOf: number
  rows: AgendaRow[]
}

/** One campaign's sessions rather than everybody's, and those begun but not over with them. */
export interface AgendaOf {
  campaignId?: string
  underway?: boolean
}

export async function agendaBetween(
  env: Env,
  from: number,
  to: number,
  asOf: Date,
  timeZone: string = SETTING_DEFAULTS[SETTING_KEYS.timezone],
  of: AgendaOf = {}
): Promise<Agenda> {
  const { rows } = await agendaRead(env, from, to, asOf, timeZone, of)
  return { asOf: unix(asOf), rows }
}

/** The same, with what it read on the way: each session's answers, and each campaign's own row. */
export async function agendaRead(
  env: Env,
  from: number,
  to: number,
  asOf: Date,
  /** May still be on its way: it only names the days. */
  zone: string | Promise<string>,
  { campaignId, underway = false }: AgendaOf = {}
): Promise<{
  asOf: number
  rows: AgendaRow[]
  answers: ReadonlyMap<string, Said[]>
  campaigns: ReadonlyMap<string, typeof schema.campaigns.$inferSelect>
}> {
  // Half-open. A session starting exactly at `to` belongs to the next window,
  // or a month grid would show the first of next month twice.
  const read = db(env)
    .select({ session: schema.sessions, campaign: schema.campaigns })
    .from(schema.sessions)
    .leftJoin(schema.campaigns, eq(schema.sessions.campaignId, schema.campaigns.id))
    .where(
      and(
        campaignId === undefined ? undefined : eq(schema.sessions.campaignId, campaignId),
        underway ? gt(schema.sessions.endsAt, from) : gte(schema.sessions.startsAt, from),
        lt(schema.sessions.startsAt, to)
      )
    )
    .orderBy(asc(schema.sessions.startsAt), asc(schema.sessions.id))
    .all()
  const [rows, timeZone] = await Promise.all([read, zone])

  // A campaign on hiatus contributes nothing, for the same reason
  // `isProjectable` refuses to publish it: a console listing a session Kith is
  // not putting on anybody's calendar shows the organiser a plan Discord does
  // not have. One rule, asked once, rather than a second answer that drifts.
  const live = rows
    .map(row => ({ ...row, target: row as ProjectionTarget }))
    .filter(({ target }) => isProjectable(target))

  if (live.length === 0)
    return { asOf: unix(asOf), rows: [], answers: new Map(), campaigns: new Map() }

  const sessionIds = live.map(({ session }) => session.id)
  const [answers, rosters, moving] = await Promise.all([
    answersFor(env, sessionIds),
    rosterMembers(
      env,
      live
        .map(({ campaign }) => campaign?.id)
        .filter((id): id is string => id !== undefined && id !== null)
    ),
    beingMoved(env, sessionIds)
  ])

  return {
    asOf: unix(asOf),
    answers,
    campaigns: new Map(
      live.flatMap(({ campaign }) => (campaign ? [[campaign.id, campaign] as const] : []))
    ),
    rows: live.map(row => {
      const { on: assigned, ghosts } = rosters.get(row.campaign?.id ?? '') ?? NOBODY
      // A ghost's old answer brings nobody and holds nothing up.
      const said = (answers.get(row.session.id) ?? []).filter(one => !ghosts.has(one.userId))
      const rosterSize = assigned.length

      const tally = tallyOf(said, assigned)

      return {
        sessionId: row.session.id,
        title: sessionTitle(row.target),
        startsAt: row.session.startsAt,
        endsAt: row.session.endsAt,
        day: dayOf(row.session.startsAt, timeZone),
        dayLabel: dayLabelOf(row.session.startsAt, timeZone),
        state: row.session.state,
        location: row.session.location ?? null,
        note: row.session.note,
        campaignId: row.session.campaignId,
        campaignName: row.campaign?.name ?? null,
        rosterSize,
        tally,
        // `quorumOf` is the same function the attendance post and `/upcoming`
        // render from, given the same rows. Nothing here re-derives it — and
        // "the same rows" now has to include the silence, because the veto rule
        // reads who is assigned and not only who answered. A page given the
        // answers alone would see a roster of however many people had clicked.
        quorum: quorumOf(row.target, rowsFor(said, assigned)),
        inJeopardy: row.session.state === 'JEOPARDY',
        moving: moving.has(row.session.id),
        out: outOf(said, assigned)
      }
    })
  }
}

/**
 * What a page is looking at when it asks for "what's next".
 *
 * A window rather than a count, because the agenda is a calendar and not a list
 * of ten — `/upcoming` is the one that cuts to ten, and it does it afterwards.
 */
export function windowAround(asOf: Date, days: number): { from: number; to: number } {
  const from = unix(asOf)
  return { from, to: from + days * 86_400 }
}

export interface Said {
  userId: PersonId
  intent: 'in' | 'out' | 'maybe' | null
  note: string | null
  excused: boolean
}

/**
 * The answers and the silence, in the shape `quorumOf` reads — the same set
 * `attendanceRows` builds for the post, assembled from a batched query instead of
 * one per session.
 *
 * The display name is the id, and nobody has a Discord: nothing on this path renders a name, and the rail
 * that does asks `session-detail` for it. A name fetched here would be a join per
 * row for a string thrown away.
 */
function rowsFor(said: Said[], assigned: string[]): AttendanceRow[] {
  const onRoster = new Set(assigned)
  const answered = said.map(row => ({
    userId: row.userId,
    discordId: null,
    name: row.userId,
    intent: row.intent,
    note: row.note,
    onRoster: onRoster.has(row.userId),
    excused: row.excused
  }))

  const heard = new Set(said.map(row => row.userId))
  const silent = assigned
    .filter(userId => !heard.has(userId))
    .map(userId => ({
      userId,
      discordId: null,
      name: userId,
      intent: null,
      note: null,
      onRoster: true
    }))

  return [...answered, ...silent]
}

/** Only its own people: somebody who left is out of nothing, as `quorumOf` says. */
const outOf = (said: Said[], assigned: string[]): PersonId[] =>
  said.filter(row => row.intent === 'out' && assigned.includes(row.userId)).map(row => row.userId)

function tallyOf(said: Said[], assigned: string[]): AgendaTally {
  const onRoster = new Set(assigned)
  const counted = (intent: Said['intent']) => said.filter(row => row.intent === intent).length
  const heard = said.filter(row => row.intent !== null && onRoster.has(row.userId)).length

  return {
    in: counted('in'),
    out: outOf(said, assigned).length,
    maybe: counted('maybe'),
    noReply: assigned.length - heard
  }
}

/** Which of these have a date poll open to move them. */
async function beingMoved(env: Env, sessionIds: string[]): Promise<Set<string | null>> {
  const { datePolls } = schema
  const polls: { sessionId: string | null }[] = []
  for (const ids of chunks(sessionIds)) {
    polls.push(
      ...(await db(env)
        .select({ sessionId: datePolls.targetSessionId })
        .from(datePolls)
        .where(and(eq(datePolls.status, 'open'), inArray(datePolls.targetSessionId, ids)))
        .all())
    )
  }
  return new Set(polls.map(poll => poll.sessionId))
}

/** Every answer for every session on the list, ninety sessions a query rather than one each. */
async function answersFor(env: Env, sessionIds: string[]): Promise<Map<string, Said[]>> {
  const said = new Map<string, Said[]>()
  for (const ids of chunks(sessionIds)) {
    const rows = await db(env)
      .select({
        sessionId: schema.attendance.sessionId,
        userId: schema.attendance.userId,
        intent: schema.attendance.intent,
        note: schema.attendance.note,
        excused: schema.attendance.excused
      })
      .from(schema.attendance)
      .where(inArray(schema.attendance.sessionId, ids))
      .all()
    for (const row of rows) {
      const list = said.get(row.sessionId) ?? []
      list.push({
        userId: row.userId,
        intent: row.intent,
        note: row.note,
        excused: row.excused === 1
      })
      said.set(row.sessionId, list)
    }
  }
  return said
}

/**
 * Who each roster holds.
 *
 * A campaign's is `campaign_members`; a game day's is its **seated** signups,
 * which is the same answer `attendanceRows` gives. Two grouped queries rather
 * than one per row.
 *
 * The ids and not a count, since `p8/1`: the veto rule has to know *which* people
 * are assigned to tell an objection from a seat that has been given up, and
 * `rosterSize` is `.length` of the same answer. One query cannot be wrong about
 * two things; two queries counting the same rows two ways eventually are.
 */
interface Seated {
  on: string[]
  /** Who keeps a seat but no longer plays. */
  ghosts: Set<string>
}

const NOBODY: Seated = { on: [], ghosts: new Set() }

async function rosterMembers(env: Env, campaignIds: string[]): Promise<Map<string, Seated>> {
  const campaigns = new Map<string, Seated>()
  const at = (campaignId: string) => {
    const seated = campaigns.get(campaignId) ?? { on: [], ghosts: new Set<string>() }
    campaigns.set(campaignId, seated)
    return seated
  }
  // A campaign is on the list once for each of its sessions.
  const [rosters, places] = await Promise.all([
    Promise.all(
      chunks([...new Set(campaignIds)]).map(ids =>
        db(env)
          .select({
            campaignId: schema.campaignMembers.campaignId,
            userId: schema.campaignMembers.userId,
            ghost: schema.campaignMembers.ghost
          })
          .from(schema.campaignMembers)
          .where(inArray(schema.campaignMembers.campaignId, ids))
          .all()
      )
    ),
    placesAt(env, campaignIds)
  ])
  for (const row of rosters.flat()) {
    if (row.ghost === 1) at(row.campaignId).ghosts.add(row.userId)
    else at(row.campaignId).on.push(row.userId)
  }
  // Before a table starts, everybody with a place is on it too.
  for (const place of places) at(place.campaignId).on.push(place.userId)
  return campaigns
}

/** `YYYY-MM-DD` in the guild's zone. `en-CA` is the locale that formats that way. */
export function dayOf(startsAt: number, timeZone: string): string {
  return new Date(startsAt * 1000).toLocaleDateString('en-CA', { timeZone })
}

/** `Saturday, 7 November` — what a day header says. */
export function dayLabelOf(startsAt: number, timeZone: string): string {
  return new Date(startsAt * 1000).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone
  })
}

function unix(date: Date): number {
  return Math.floor(date.getTime() / 1000)
}
