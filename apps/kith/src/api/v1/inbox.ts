import type { PersonId } from '../../people.ts'
import { and, desc, eq, gte, inArray, isNull, not, lte, max, or } from 'drizzle-orm'
import { dayOfClock } from '../../attendance/day-of.ts'
import type { z } from '@hono/zod-openapi'
import type { Env } from '../../env.ts'
import { db, schema } from '../../db/index.ts'
import { circleOf } from '../../circles/index.ts'
import { askedForCircle, circlesAskedOf } from '../../discord/admin-dm.ts'
import { recapWaived } from '../../logs/no-recap.ts'
import { invitesOf } from '../../campaigns/again.ts'
import { isFull } from '../../campaigns/forming-signup.ts'
import { mayAnswer, newPlaces, waitingAsks } from '../../campaigns/join-requests.ts'
import { gmOf, isGm } from '../../campaigns/roster.ts'
import { tellsDiscord } from '../../attendance/thread.ts'
import { attendanceRows } from '../../attendance/rows.ts'
import { outKey } from '../../attendance/out-key.ts'
import { quorumOf } from '../../attendance/quorum.ts'
import { gmAnswered } from '../../sessions/gm-answered.ts'
import { isResting, sessionTitle, type ProjectionTarget } from '../../projection/target.ts'
import { waitingInvites } from '../../hub/server-invite.ts'
import { AFTER_DAYS, dateless, dateUrl } from '../../hub/after.ts'
import { alertPlace } from '../../hub/alert-place.ts'
import { isLineNote } from '../../hub/line-note.ts'
import { hasLines } from '../../hub/lines.ts'
import { gmsOf } from '../../hub/stop-now.ts'
import { markSuggestion } from '../../hub/suggestions.ts'
import { canAct } from '../../hub/visibility.ts'
import { personFrom } from '../../hub/people.ts'
import { goneFromSites } from '../../sites/gone.ts'
import { surveysWaitingOn } from '../../surveys/index.ts'
import type { Inbox, InboxItem } from './inbox-schemas.ts'
import { accountsOff } from './inbox-account-off.ts'
import { datesToFind } from './inbox-dates.ts'
import { type Note, noteItems } from './inbox-notes.ts'
import { pollsWaiting } from './inbox-polls.ts'
import { sessionNews } from './inbox-news.ts'
import { gmName } from '../../notify/invited-news.ts'
import { recapsToRead } from '../../logs/unread-recap.ts'

type Item = z.infer<typeof InboxItem>

/** How far back a played session still asks for its recap, and a stop sign stays in view. */
export const RECAP_DAYS = AFTER_DAYS
export const STOP_SIGN_DAYS = 14

/**
 * Everything waiting on one person, newest first: the dashboard's home.
 *
 * Each kind is asked of the same people the bot asks by DM (AGENTS.md, "admin
 * goes by DM"), so the inbox and the DMs never disagree about whose it is:
 *
 * - **On hold**: a rostered session somebody can't make, for its GM and the
 *   circle's admin, the two `decide` (src/sessions/gm-call.ts) lets answer.
 * - **Asks to join**: for whoever may answer one (`mayAnswer`): the campaign's
 *   GMs, whoever runs its circle, and the circle's admin.
 * - **Answered**: they were let in or told not this time, or a seat came up on a
 *   waitlist, until they say "Got it"; and the invite to its Discord server, until they use it.
 * - **Invited**: a GM invited them by name to play again (`src/campaigns/again.ts`), until they
 *   join or say not this time.
 * - **Recap**: a session played in the last fortnight that its GM hasn't written
 *   up, for them (`mayRecap`), until they say there won't be one.
 * - **Survey**: an open survey of a table somebody plays at, until they answer
 *   it (`src/surveys/`). The DM about it went to them too.
 * - **Date poll**: an open one, for the people it asks until it stops taking
 *   answers, and for whoever runs its campaign once there is a date to pick
 *   (`./inbox-polls.ts`). A campaign with no Discord has it only here.
 * - **Find a date**: players have joined a campaign of theirs and it has no date
 *   (`src/campaigns/ready-to-date.ts`), until they open a poll or say not now.
 * - **News**: a session still ahead that moved or is off, until they say Got it
 *   (`./inbox-news.ts`). A campaign with no Discord says it only here.
 * - **New recap**: a GM wrote up a session they play in, until they say Got it, for a fortnight.
 * - **Site gone**: a campaign deleted on its game site, for whoever runs it
 *   (`src/sites/gone.ts`), until they conclude or keep it.
 * - **Account off**: a player of theirs deleted their account (`./inbox-account-off.ts`).
 * - **Stop sign** and **suggestion**: for whoever may act on that game
 *   (`canAct`). A suggestion leaves once it is marked read; a stop sign after
 *   a fortnight.
 *
 * Read-only. Acting goes through the same functions the buttons call.
 */
export async function inboxOf(
  env: Env,
  userId: PersonId,
  now: Date
): Promise<z.infer<typeof Inbox>> {
  const seconds = Math.floor(now.getTime() / 1000)
  const acts = actsMemo(env, userId)
  const items = (
    await Promise.all([
      onHold(env, userId, seconds),
      asks(env, userId, acts),
      places(env, userId),
      invited(env, userId),
      serverInvites(env, userId),
      recapsDue(env, userId, seconds),
      unanswered(env, userId, seconds),
      safety(env, userId, seconds, acts),
      surveys(env, userId),
      goneFromSites(env, userId),
      accountsOff(env, userId, seconds),
      pollsWaiting(env, userId, now, acts),
      datesToFind(env, userId),
      sessionNews(env, userId, seconds),
      newRecaps(env, userId, seconds)
    ])
  ).flat()
  items.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id))
  return { asOf: seconds, items }
}

async function newRecaps(env: Env, userId: PersonId, seconds: number): Promise<Item[]> {
  const waiting = await recapsToRead(env, userId, seconds - RECAP_DAYS * 86_400)
  return waiting.map(({ log, session, campaign }) => ({
    kind: 'new-recap' as const,
    id: `new-recap:${log.id}`,
    at: log.createdAt,
    circleId: circleOf(campaign),
    table: { id: campaign.id, name: campaign.name },
    session: {
      id: session.id,
      title: sessionTitle({ session, campaign }),
      startsAt: session.startsAt
    },
    recapId: log.id
  }))
}

async function surveys(env: Env, userId: PersonId): Promise<Item[]> {
  return (await surveysWaitingOn(env, userId)).map(({ survey, table }) => ({
    kind: 'survey' as const,
    id: `survey:${survey.id}`,
    at: survey.createdAt,
    circleId: survey.circleId,
    table: { id: survey.campaignId, name: table },
    surveyId: survey.id,
    title: survey.title
  }))
}

/** `canAct`, asked once per circle and table in one read of the inbox: it may ask Discord. */
function actsMemo(env: Env, userId: PersonId) {
  const memo = new Map<string, Promise<boolean>>()
  return (circleId: string, campaignId?: string | null) => {
    const key = `${circleId}:${campaignId ?? ''}`
    let answer = memo.get(key)
    if (!answer) {
      answer = canAct(env, userId, campaignId ? { circleId, campaignId } : { circleId })
      // Logged once per circle and table, however many items wait on it.
      answer.catch((error: unknown) =>
        console.warn('inbox: canAct failed', circleId, campaignId ?? '', error)
      )
      memo.set(key, answer)
    }
    return answer
  }
}

/**
 * Whether a stop sign or suggestion about this game is this person's: whoever
 * may act on it, and the circle's admin when the game has no GM who can
 * be told, as the stop sign's DM goes (`gmsOf` in src/hub/stop-now.ts).
 */
async function hearsAbout(
  env: Env,
  userId: PersonId,
  game: { circleId: string; campaignId: string | null },
  acts: ReturnType<typeof actsMemo>
): Promise<boolean> {
  // `canAct` reads only Kith's own rows (the circle's GM, the table's GMs); a failure stands.
  if (await acts(game.circleId, game.campaignId)) return true
  const gms = game.campaignId ? await gmsOf(env, { kind: 'campaign', id: game.campaignId }) : []
  return gms.length === 0 && (await askedForCircle(env, game.circleId)) === userId
}

async function onHold(env: Env, userId: PersonId, seconds: number): Promise<Item[]> {
  const d = db(env)
  // Only the tables this person could answer for: ones they GM, and every
  // table in a circle they answer for (`askedForCircle`). `decide` narrows the GMs
  // to the first (`gmOf`) below, as it does for the DM.
  const [seats, { admin: adminOf, owner: ownerOf }] = await Promise.all([
    d
      .select({ campaignId: schema.campaignMembers.campaignId })
      .from(schema.campaignMembers)
      .where(and(eq(schema.campaignMembers.userId, userId), eq(schema.campaignMembers.role, 'gm')))
      .all(),
    circlesAskedOf(env, userId)
  ])
  const gmOfIds = seats.map(r => r.campaignId)
  if (gmOfIds.length === 0 && adminOf.size === 0 && ownerOf.size === 0) return []

  const rows = await d
    .select({ session: schema.sessions, campaign: schema.campaigns })
    .from(schema.sessions)
    .innerJoin(schema.campaigns, eq(schema.sessions.campaignId, schema.campaigns.id))
    .where(
      and(
        eq(schema.sessions.state, 'JEOPARDY'),
        gte(schema.sessions.endsAt, seconds),
        isNull(schema.campaigns.offAt)
      )
    )
    .all()
  const out: Item[] = []
  for (const target of rows as ProjectionTarget[]) {
    const campaign = target.campaign!
    const admin = adminOf.has(circleOf(campaign))
    if (!admin) {
      const owner = ownerOf.has(circleOf(campaign))
      if (!owner && !gmOfIds.includes(campaign.id)) continue
      const gm = await gmOf(env, campaign.id)
      if (gm !== userId && !(owner && gm === undefined)) continue
    }

    if (await gmAnswered(env, target.session.id)) continue

    const attendance = await attendanceRows(env, target.session.id)
    const verdict = quorumOf(target, attendance)
    const session = {
      id: target.session.id,
      title: sessionTitle(target),
      startsAt: target.session.startsAt
    }
    // Short of its number: shown exactly when `jeopardyNotice` goes to the channel
    // of a campaign that has one. Most sessions under this rule are never checked
    // (`materialise.ts`: a day out, nobody has been asked), in Discord or here.
    // Nobody is asked to decide it, only to know.
    // Nor of a campaign on a break or over, whose evenings don't go ahead.
    const short = verdict.rule === 'quorum' && !verdict.met && !isResting(target)
    if (short && verdict.required !== null) {
      out.push({
        kind: 'short',
        id: `short:${session.id}`,
        at: target.session.updatedAt,
        circleId: circleOf(campaign),
        table: { id: campaign.id, name: campaign.name },
        session,
        silent: attendance.filter(row => row.intent === null).map(row => row.name),
        saidIn: verdict.saidIn,
        required: verdict.required
      })
    }
    // On hold under the unanimous rule only.
    if (verdict.rule !== 'unanimous' || verdict.vetoes.length === 0) continue
    const names = attendance.filter(row => verdict.vetoes.includes(row.userId)).map(row => row.name)
    // When it started waiting: the latest "out" that holds it, not the
    // session row's own clock, which any edit moves.
    const since = await d
      .select({ at: max(schema.attendance.updatedAt) })
      .from(schema.attendance)
      .where(
        and(
          eq(schema.attendance.sessionId, target.session.id),
          inArray(schema.attendance.userId, verdict.vetoes)
        )
      )
      .get()
    out.push({
      kind: 'on-hold',
      id: `on-hold:${target.session.id}`,
      at: since?.at ?? target.session.updatedAt,
      circleId: circleOf(campaign),
      table: { id: campaign.id, name: campaign.name },
      session,
      out: names,
      outKey: outKey(verdict.vetoes),
      saidIn: verdict.saidIn,
      roster: verdict.roster,
      tellsDiscord: await tellsDiscord(env, target)
    })
  }
  return out
}

async function asks(
  env: Env,
  userId: PersonId,
  acts: ReturnType<typeof actsMemo>
): Promise<Item[]> {
  // Everybody's asks, so whose each is gets asked at once rather than one after another.
  const items = await Promise.all(
    (await waitingAsks(env)).map(async ({ ask, person, campaign }): Promise<Item[]> => {
      if (!(await mayAnswer(env, { ask, campaign }, userId, acts))) return []
      return [
        {
          kind: 'ask',
          id: `ask:${ask.id}`,
          at: ask.askedAt,
          circleId: circleOf(campaign),
          table: { id: campaign.id, name: campaign.name },
          askId: ask.id,
          person,
          message: ask.message,
          full: await isFull(env, campaign.id)
        }
      ]
    })
  )
  return items.flat()
}

async function places(env: Env, userId: PersonId): Promise<Item[]> {
  return (await newPlaces(env, userId)).map(row => ({
    kind: 'place' as const,
    id: `place:${row.askId}:${row.place}`,
    at: row.at ?? 0,
    circleId: circleOf(row),
    table: { id: row.campaignId, name: row.name },
    askId: row.askId,
    place: row.place
  }))
}

async function invited(env: Env, userId: PersonId): Promise<Item[]> {
  return Promise.all(
    (await invitesOf(env, userId)).map(async ({ campaignId, name, circleId, invitedAt }) => ({
      kind: 'invited' as const,
      id: `invited:${campaignId}`,
      at: invitedAt,
      circleId,
      table: { id: campaignId, name },
      gm: await gmName(env, campaignId)
    }))
  )
}

async function serverInvites(env: Env, userId: PersonId): Promise<Item[]> {
  return (await waitingInvites(env, userId)).map(({ circleId, circle, at, url }) => ({
    kind: 'server-invite' as const,
    id: `server-invite:${circleId}`,
    at: at ?? 0,
    circleId,
    table: null,
    circle,
    url
  }))
}

/**
 * A running table's reminder, kept here: from the moment its day-of reminder
 * goes (`dayOfClock`: the table's hour on the day, or an hour before an earlier
 * start) until it starts, for everybody it is for (`attendanceRows`: the
 * roster, a forming table's claimants, anybody who left a maybe) who hasn't
 * said they can't make it; a yes still sees it, to back out on the day. Somebody without Discord, or its DMs, still sees it.
 * Worded by the rule: under the veto rule silence is in, so the item says so
 * and offers only Can't make it.
 */
async function unanswered(env: Env, userId: PersonId, seconds: number): Promise<Item[]> {
  const d = db(env)
  const horizon = seconds + DAY_OF_HORIZON_SECONDS
  const soon = and(
    // Not while it is on hold: its GM is deciding, and "you're in" would be wrong.
    inArray(schema.sessions.state, ['SCHEDULED', 'CONFIRMED']),
    gte(schema.sessions.startsAt, seconds),
    lte(schema.sessions.startsAt, horizon)
  )
  const [seats, claims, answers] = await Promise.all([
    d
      .select({ id: schema.campaignMembers.campaignId })
      .from(schema.campaignMembers)
      .where(and(eq(schema.campaignMembers.userId, userId), eq(schema.campaignMembers.ghost, 0)))
      .all(),
    d
      .select({ id: schema.signups.targetId })
      .from(schema.signups)
      .where(
        and(
          eq(schema.signups.userId, userId),
          eq(schema.signups.targetType, 'campaign_forming'),
          eq(schema.signups.state, 'in')
        )
      )
      .all(),
    // Only this week's: a long-time player's every answer would not fit one query.
    d
      .select({ id: schema.attendance.sessionId })
      .from(schema.attendance)
      .innerJoin(schema.sessions, eq(schema.sessions.id, schema.attendance.sessionId))
      .where(and(eq(schema.attendance.userId, userId), soon))
      .all()
  ])
  const campaignIds = [...new Set([...seats, ...claims].map(row => row.id))].slice(0, 80)
  const sessionIds = answers.map(row => row.id).slice(0, 10)
  if (campaignIds.length === 0 && sessionIds.length === 0) return []
  const nights = await d
    .select({ session: schema.sessions, campaign: schema.campaigns })
    .from(schema.sessions)
    .innerJoin(schema.campaigns, eq(schema.sessions.campaignId, schema.campaigns.id))
    .where(
      and(
        soon,
        isNull(schema.campaigns.offAt),
        or(
          campaignIds.length ? inArray(schema.sessions.campaignId, campaignIds) : undefined,
          sessionIds.length ? inArray(schema.sessions.id, sessionIds) : undefined
        )
      )
    )
    .all()

  const items: Item[] = []
  for (const night of nights) {
    const target = night as ProjectionTarget
    const circleId = circleOf(night.campaign)
    const clock = await dayOfClock(env, night.campaign)
    const from = clock(night.session.startsAt)
    if (seconds < from) continue
    const rows = await attendanceRows(env, night.session.id)
    const mine = rows.find(row => row.userId === userId)
    // Somebody who said in still sees it, to back out on the day.
    if (!mine || mine.intent === 'out') continue
    const countedIn =
      mine.intent === 'in' || (mine.onRoster && quorumOf(target, rows).rule === 'unanimous')
    items.push({
      kind: 'answer' as const,
      id: `answer:${night.session.id}`,
      at: from,
      circleId,
      table: { id: night.campaign.id, name: night.campaign.name },
      session: {
        id: night.session.id,
        title: sessionTitle(target),
        startsAt: night.session.startsAt
      },
      intent: mine.intent,
      countedIn
    })
  }
  return items
}

/** The day-of reminder goes on the session's own day: nothing further out is asked. */
const DAY_OF_HORIZON_SECONDS = 2 * 86_400

async function recapsDue(env: Env, userId: PersonId, seconds: number): Promise<Item[]> {
  const d = db(env)
  const since = seconds - RECAP_DAYS * 86_400
  const rows = await d
    .select({
      session: schema.sessions,
      campaign: schema.campaigns,
      dateless: dateless(seconds)
    })
    .from(schema.sessions)
    .innerJoin(schema.campaigns, eq(schema.sessions.campaignId, schema.campaigns.id))
    .innerJoin(
      schema.campaignMembers,
      and(
        eq(schema.campaignMembers.campaignId, schema.campaigns.id),
        eq(schema.campaignMembers.userId, userId)
      )
    )
    .leftJoin(
      schema.sessionLogs,
      and(eq(schema.sessionLogs.sessionId, schema.sessions.id), eq(schema.sessionLogs.byPlayer, 0))
    )
    .where(
      and(
        eq(schema.sessions.state, 'PLAYED'),
        eq(schema.campaignMembers.role, 'gm'),
        gte(schema.sessions.endsAt, since),
        lte(schema.sessions.startsAt, seconds),
        isNull(schema.sessionLogs.id),
        not(recapWaived())
      )
    )
    .orderBy(desc(schema.sessions.startsAt))
    .all()
  // A campaign with two GMs has one who writes it up.
  const ids = [...new Set(rows.map(row => row.campaign.id))]
  const may = await Promise.all(ids.map(id => isGm(env, id, userId)))
  const theirs = rows.filter(row => may[ids.indexOf(row.campaign.id)])
  return theirs.map((target, i) => ({
    kind: 'recap' as const,
    id: `recap:${target.session.id}`,
    at: target.session.endsAt,
    circleId: circleOf(target.campaign),
    table: { id: target.campaign.id, name: target.campaign.name },
    session: {
      id: target.session.id,
      title: sessionTitle(target as ProjectionTarget),
      startsAt: target.session.startsAt
    },
    // With the newest alone: a campaign has one next date.
    dateUrl:
      target.dateless && theirs.findIndex(one => one.campaign.id === target.campaign.id) === i
        ? dateUrl(`/campaigns/${encodeURIComponent(target.campaign.id)}`, target.campaign.state)
        : null
  }))
}

/** Which circle and table a stop sign or suggestion belongs to, by its game. */
async function gamesOf(env: Env, refs: { gameId: string }[]) {
  const ids = [...new Set(refs.map(ref => ref.gameId))]
  if (ids.length === 0) return new Map()
  const rows = await db(env)
    .select({
      id: schema.campaigns.id,
      name: schema.campaigns.name,
      circleId: schema.campaigns.circleId,
      channelId: schema.campaigns.discordChannelId
    })
    .from(schema.campaigns)
    .where(inArray(schema.campaigns.id, ids))
    .all()
  return new Map(rows.map(row => [row.id, { ...row, circleId: circleOf(row), campaignId: row.id }]))
}

async function safety(
  env: Env,
  userId: PersonId,
  seconds: number,
  acts: ReturnType<typeof actsMemo>
): Promise<Item[]> {
  const d = db(env)
  const [signs, notes, seats] = await Promise.all([
    d
      .select({ sign: schema.stopSigns, user: schema.users })
      .from(schema.stopSigns)
      .leftJoin(schema.users, eq(schema.stopSigns.userId, schema.users.id))
      .where(gte(schema.stopSigns.createdAt, seconds - STOP_SIGN_DAYS * 86_400))
      .all(),
    d
      .select({ note: schema.suggestions, user: schema.users })
      .from(schema.suggestions)
      .leftJoin(schema.users, eq(schema.suggestions.authorUserId, schema.users.id))
      .where(isNull(schema.suggestions.readAt))
      .all(),
    d
      .select({ campaignId: schema.campaignMembers.campaignId })
      .from(schema.campaignMembers)
      .where(and(eq(schema.campaignMembers.userId, userId), eq(schema.campaignMembers.role, 'gm')))
      .all()
  ])
  const gmOfIds = new Set(seats.map(r => r.campaignId))
  const games = await gamesOf(env, [...signs.map(r => r.sign), ...notes.map(r => r.note)])
  const out: Item[] = []
  for (const { sign, user } of signs) {
    // Whoever pressed it is never alerted to their own stop sign.
    if (sign.userId === userId) continue
    const game = games.get(sign.gameId)
    if (!game || !(await hearsAbout(env, userId, game, acts))) continue
    out.push({
      kind: 'stop-sign',
      id: `stop-sign:${sign.id}`,
      at: sign.createdAt,
      circleId: game.circleId,
      table: { id: game.campaignId, name: game.name },
      game: game.name,
      // Only the campaign's GM learns who, and only of presses made while they
      // were: never the circle's GM, its admin, or somebody made GM since.
      person:
        user && sign.gmUserId === userId && gmOfIds.has(sign.gameId) ? personFrom(user) : null,
      delivery: {
        channel: (await alertPlace(env, game)) !== undefined,
        posted: sign.discordMessageId !== null,
        unconfirmed: sign.discordMessageId === null && sign.channelId !== null,
        emailed: sign.emailedAt !== null,
        lastError: sign.lastError
      }
    })
  }
  const read: Note[] = []
  for (const { note, user } of notes) {
    const game = games.get(note.gameId)
    if (!game || !(await hearsAbout(env, userId, game, acts))) continue
    // The list is for the people in the campaign: nobody else can open it, nor clears its news.
    if (
      isLineNote(note) &&
      !(await hasLines(env, { id: note.gameId, circleId: game.circleId }, userId))
    )
      continue
    read.push({ note, user, game })
  }
  return [...out, ...noteItems(read)]
}

/** Mark a suggestion read or new again, for somebody who may act on its game. False when it isn't theirs or doesn't exist. */
export async function markSuggestionFor(
  env: Env,
  id: string,
  read: boolean,
  userId: PersonId
): Promise<boolean> {
  const row = await db(env)
    .select({ gameId: schema.suggestions.gameId })
    .from(schema.suggestions)
    .where(eq(schema.suggestions.id, id))
    .get()
  if (!row) return false
  const game = (await gamesOf(env, [row])).get(row.gameId)
  if (!game || !(await hearsAbout(env, userId, game, actsMemo(env, userId)))) return false
  return markSuggestion(env, id, read, userId)
}
