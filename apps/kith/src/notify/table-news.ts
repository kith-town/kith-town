import { and, eq, sql } from 'drizzle-orm'
import { pollAccess } from '../api/v1/polls.ts'
import { quorumOf } from '../attendance/quorum.ts'
import { attendanceRows } from '../attendance/rows.ts'
import { gmOf, sessionRosterOf } from '../campaigns/roster.ts'
import { circleOf } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import { askedForCircle } from '../discord/admin-dm.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import { isClosedToAnswers } from '../polls/respond.ts'
import { pickRefused } from '../polls/settle.ts'
import { gmAnswered } from '../sessions/gm-answered.ts'
import { ownChannel, type RegularMove } from '../sessions/changed-news.ts'
import { gmAsked } from '../sessions/gm-call.ts'
import { NotYet } from '../jobs/not-yet.ts'
import { publicationId } from '../projection/publications.ts'
import {
  isResting,
  loadProjectionTarget,
  sessionTitle,
  targetCircle,
  type ProjectionTarget
} from '../projection/target.ts'
import {
  type EmailAbout,
  SITE,
  clockOf,
  sendClaimed,
  onHoldLabel,
  timesFor
} from './email-reminders.ts'
import { heard } from './heard.ts'
import type { ClockOf } from '../campaigns/clock.ts'
import { NEWS_DM, dmNews } from './news-dm.ts'
import { emailInvited } from './invited-news.ts'
import { emailAsk, emailPlace } from './join-news.ts'
import { type News, newsJobId } from './news-job.ts'
import { recapReaders } from '../logs/unread-recap.ts'
import { withoutLinks } from '../wiki-words.ts'

/**
 * A campaign's news by email: a date poll is open, a session moved, one is off,
 * one is on hold for its GM. Discord says all of it in the campaign's channel,
 * which a campaign needs no more than it needs a Discord (Jrvs, Dec 22), so
 * whoever turned email on hears it there. The same switch, address and ledger
 * as the reminders (`sendClaimed`), so each goes once and only to them.
 *
 * Each has a job to itself and throws what that job should try again: the
 * ledger keeps whoever was told from being told twice.
 */
const about = (target: ProjectionTarget): EmailAbout => ({
  targetId: target.session.id,
  circleId: targetCircle(target)
})

/** Whether any of it is still to come: news of an evening that has gone is noise. */
const ahead = (seconds: number) => seconds * 1000 > Date.now()

/** Discord shows it in each reader's own zone. */
const discordTime = (seconds: number) => `<t:${seconds}:F>`

/** The same news to each of them, and an error if anybody has yet to be tried. */
async function tellAll(
  env: Env,
  again: boolean,
  subject: EmailAbout,
  people: readonly PersonId[],
  label: string,
  title: string,
  clock: ClockOf,
  /** Its words, given how to say a time as that reader's own clock has it. */
  words: (at: (seconds: number) => string) => readonly string[],
  /** Whom a DM may tell too, where they asked for that: nobody for what the bot already DMs some other way. */
  dms: readonly PersonId[] = []
): Promise<void> {
  let missed = 0
  for (const person of people) {
    const at = await timesFor(env, person, clock)
    if ((await sendClaimed(env, subject, person, label, title, words(at), again)) === 'missed')
      missed++
  }
  for (const person of dms)
    if ((await dmNews(env, subject, person, label, words(discordTime), again)) === 'missed')
      missed++
  if (missed > 0) throw new Error(`${label}: ${missed} not told about ${subject.targetId} yet`)
}

/** How often a send that errored is tried: an address that always refuses must not keep a job failing. */
const SEND_TRIES = 4

/** `tried` is how often its job has failed already. */
export function emailNews(env: Env, news: News, tried = 0): Promise<void> {
  const again = tried + 1 < SEND_TRIES
  switch (news.what) {
    case 'called-off':
      return emailCalledOff(env, news, again)
    case 'on-hold':
      return emailOnHold(env, news.sessionId, again)
    case 'goes-ahead':
    case 'back-on':
      return emailIsOn(env, news, again)
    case 'poll':
      return emailPollOpen(env, news.pollId, again)
    case 'ask':
      return emailAsk(env, news.askId, again)
    case 'place':
      return emailPlace(env, news, again)
    case 'invited':
      return emailInvited(env, news, again)
    case 'new-days':
      return emailNewDays(env, news, again)
    case 'moved':
      return emailMoved(env, news, again)
    case 'recap':
      return emailRecap(env, news.logId, again)
  }
}

/**
 * A session has another date, closing time or place. To everybody it is for,
 * whatever they had said, once per `move` and date. It has a job to itself, so
 * unlike the rest it throws what the job should try again.
 */
async function emailMoved(
  env: Env,
  { sessionId, from, move, told, dated = 1, was, cleared }: Extract<News, { what: 'moved' }>,
  again: boolean
): Promise<void> {
  if (!env.EMAIL) return
  const target = await loadProjectionTarget(env, sessionId)
  if (!target || target.campaign?.state === 'CONCLUDED' || !ahead(target.session.startsAt)) return
  // Off for now, or its campaign is on a break. Back on, it still has this to say.
  if (target.session.state === 'CANCELLED' || isResting(target))
    throw new NotYet(600, `${sessionId} is called off or resting`)
  const { startsAt, endsAt, location, state } = target.session
  // In a voice channel of its own, its location is only that channel's name.
  const channel = ownChannel(target.session)
  const back = from === startsAt
  // Some may have been sent the date it was on in between.
  const recant = back && !!told && dated === 1
  const closes = back && !!was && was.endsAt !== endsAt
  const resized = !!was && was.endsAt - from !== endsAt - startsAt
  const placed =
    !!was && (was.channel !== channel || (channel === null && was.location !== location))
  // Back where it was before anybody heard: nothing to say, but to whoever was out of it.
  if (back && !told && !closes && !placed && !cleared) return
  const only = back && !told && !closes && !placed
  // Nobody hears more of it until its GM has picked, but for a day they may have wrong.
  if (back && !recant && state === 'JEOPARDY') throw new NotYet(120, `${sessionId} is on hold`)
  const title = sessionTitle(target)
  const place = location ?? (channel ? 'its own voice channel' : 'its usual place')
  const people = await heard(env, target, true)
  await tellAll(
    env,
    again,
    about(target),
    people,
    `moved:${move}:${startsAt}`,
    `${title} ${!back || recant ? 'has moved' : closes ? 'has a new closing time' : placed ? 'has a new place' : 'is still on'}`,
    clockOf(target),
    at => [
      !back
        ? `${title} has moved to ${at(startsAt)}. It was ${at(from)}.`
        : recant
          ? `${title} is on ${at(startsAt)}.`
          : only
            ? `${title} is on ${at(startsAt)}, as before. It was moved and put back.`
            : `${title} still starts ${at(startsAt)}.`,
      ...(closes || resized || (back && told) ? [`It ends ${at(endsAt)}.`] : []),
      ...(placed ? [`It’s now at ${place}.`] : told && location ? [`It’s at ${place}.`] : []),
      '',
      back && cleared
        ? `If you were out, say so again on your Kith.town agenda if you still are: ${SITE}/agenda`
        : // Locked, nobody can say they're out of it any more.
          state === 'LOCKED'
          ? `Your Kith.town agenda: ${SITE}/agenda`
          : `Can’t make ${back ? 'it' : 'the new date'}? Say so on your Kith.town agenda: ${SITE}/agenda`
    ],
    people
  )
}

/** Its campaign plays on another day from now on: one email, however many sessions went. */
async function emailNewDays(
  env: Env,
  { campaignId, change, moves }: Extract<News, { what: 'new-days' }>,
  again: boolean
): Promise<void> {
  if (!env.EMAIL) return
  const told: { move: RegularMove; target: ProjectionTarget }[] = []
  for (const move of moves) {
    const target = await loadProjectionTarget(env, move.sessionId)
    if (!target || target.campaign?.state === 'CONCLUDED') continue
    if (isResting(target)) throw new NotYet(600, `${campaignId} is resting`)
    const { state, startsAt } = target.session
    // Called off, or changed again since: that has an email of its own.
    if (state === 'CANCELLED' || state === 'PLAYED' || startsAt !== move.startsAt) continue
    // Put back before anybody heard, with nobody's answer lost on the way.
    if (move.was === startsAt && !move.cleared && !move.unsure && !move.whole) continue
    if (ahead(startsAt)) told.push({ move, target })
  }
  const [first] = told
  if (!first?.target.campaign) return
  const people = new Set<PersonId>()
  for (const { target } of told) for (const who of await heard(env, target, true)) people.add(who)
  const { name } = first.target.campaign
  await tellAll(
    env,
    again,
    { ...about(first.target), targetId: campaignId },
    [...people],
    `new-days:${change}`,
    told.length === 1 ? `${name} has a new day` : `${name} has new days`,
    clockOf(first.target),
    at => [
      ...told.map(({ move, target: { session } }) => {
        const place = session.location ?? (ownChannel(session) ? 'its own voice channel' : null)
        const now =
          move.was === session.startsAt
            ? `Session ${session.number} is on ${at(session.startsAt)}, as before.`
            : `Session ${session.number} is now ${at(session.startsAt)}. It was ${at(move.was)}.`
        return move.whole
          ? `${now} It ends ${at(session.endsAt)}, at ${place ?? 'its usual place'}.`
          : now
      }),
      '',
      `If you were out of one of these, say so again on your Kith.town agenda: ${SITE}/agenda`
    ],
    [...people]
  )
}

/** A session is off. Nothing about one that isn't, or that somebody put back. */
async function emailCalledOff(
  env: Env,
  { sessionId, label, told }: Extract<News, { what: 'called-off' }>,
  again: boolean
): Promise<void> {
  const target = await loadProjectionTarget(env, sessionId, { evenOff: true })
  if (!env.EMAIL || target?.session.state !== 'CANCELLED') return
  const { startsAt } = target.session
  if (!ahead(startsAt)) return
  const title = sessionTitle(target)
  const people = await heard(env, target)
  await tellAll(
    env,
    again,
    about(target),
    people,
    label,
    `${title} is off`,
    clockOf(target),
    at => [
      told === undefined || told === startsAt
        ? `${title}, ${at(startsAt)}, has been called off.`
        : `${title} has been called off. It was ${at(told)}, and had just moved to ${at(startsAt)}.`,
      '',
      `What’s next: ${SITE}/agenda`
    ],
    people
  )
}

/**
 * It is on after all: its GM plays without whoever is out, to everybody it is
 * for; or it was put back on, to whoever an email told it was off.
 */
async function emailIsOn(
  env: Env,
  {
    what,
    sessionId,
    startsAt: was,
    at: decided,
    cleared
  }: Extract<News, { what: 'goes-ahead' | 'back-on' }>,
  again: boolean
): Promise<void> {
  const target = await loadProjectionTarget(env, sessionId)
  if (!env.EMAIL || !target || isResting(target)) return
  const { state, startsAt } = target.session
  if (state === 'CANCELLED' || state === 'PLAYED' || !ahead(startsAt)) return
  const back = what === 'back-on'
  // Moved since, which has an email of its own. Whoever heard it was off still needs this one.
  const moved = startsAt !== was
  if (moved && !back) return
  // On hold again since: said once that clears.
  if (state === 'JEOPARDY') throw new NotYet(120, `${sessionId} is on hold`)
  // Still being told it's off: those have to hear this too.
  if (back && (await tellingOff(env, sessionId))) throw new NotYet(60, `${sessionId} is being told`)
  const title = sessionTitle(target)
  const everybody = back ? [] : await heard(env, target)
  const told = back ? await toldOff(env, sessionId) : { email: everybody, dm: everybody }
  await tellAll(
    env,
    again,
    about(target),
    told.email,
    `${what}:${decided}`,
    back ? `${title} is back on` : `${title} is on`,
    clockOf(target),
    at => [
      back
        ? `${title} is happening after all: ${at(startsAt)}.${moved ? '' : cleared ? ' If you were out, say so again if you still are.' : ' What you said about it still stands.'}`
        : `${title} goes ahead as planned: ${at(startsAt)}.`,
      '',
      `Your Kith.town agenda: ${SITE}/agenda`
    ],
    told.dm
  )
}

/** Whether the emails saying it is off are going out right now. */
async function tellingOff(env: Env, sessionId: string): Promise<boolean> {
  const { jobs } = schema
  const off = await db(env)
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.id, newsJobId('called-off', sessionId)), eq(jobs.state, 'claimed')))
    .get()
  return off !== undefined
}

/**
 * Whom each way of telling still owes that this session is back on: whoever it told it is off
 * and not since that it is on (the other may have failed alone), and whoever heard it is off
 * either way and nothing since, who may have changed how they hear.
 */
async function toldOff(
  env: Env,
  sessionId: string
): Promise<{ email: PersonId[]; dm: PersonId[] }> {
  const { publications } = schema
  const rows = await db(env)
    .select({
      id: publications.id,
      at: publications.claimedAt,
      // Claimed by a run that died before it sent anything, it told nobody.
      tried: sql<number>`${publications.remoteId} IS NOT NULL OR ${publications.lastError} IS NOT NULL`
    })
    .from(publications)
    .where(eq(publications.targetId, sessionId))
    .all()
  const message = { kind: 'message', targetId: sessionId } as const
  // The channel's own posts of it start with neither.
  const starts = {
    email: `${publicationId({ ...message, surface: 'email' })}:`,
    dm: `${publicationId({ ...message, surface: 'discord', label: NEWS_DM })}:`
  }
  /** When each person last heard it is off, and on. */
  const heardBy = (...ways: (keyof typeof starts)[]) => {
    const last = { off: new Map<string, number>(), on: new Map<string, number>() }
    for (const { id, at, tried } of rows) {
      const way = ways.find(one => id.startsWith(starts[one]))
      if (!way) continue
      // `cancelled:<person>`, `cancelled:<n>:<person>` or `back-on:<at>:<person>`.
      const label = id.slice(starts[way].length)
      const said = label.startsWith('cancelled:')
        ? 'off'
        : label.startsWith('back-on:')
          ? 'on'
          : null
      if (!said || (said === 'on' && !tried)) continue
      const person = label.replace(/^(cancelled(:\d{1,4}(?=:))?|back-on:\d+):/, '')
      last[said].set(person, Math.max(at, last[said].get(person) ?? 0))
    }
    return [...last.off]
      .filter(([who, at]) => at > (last.on.get(who) ?? 0))
      .map(([who]) => who as PersonId)
  }
  const either = heardBy('email', 'dm')
  return {
    email: [...new Set([...heardBy('email'), ...either])],
    dm: [...new Set([...heardBy('dm'), ...either])]
  }
}

/** Somebody can't make a session, and its GM has to say what happens. Not once they have, or needn't. */
async function emailOnHold(env: Env, sessionId: string, again: boolean): Promise<void> {
  const target = await loadProjectionTarget(env, sessionId)
  if (!env.EMAIL || !target?.campaign) return
  const { startsAt } = target.session
  if (!ahead(startsAt) || !(await gmAsked(env, sessionId, startsAt))) return
  // The objection may have been taken back since it was asked.
  if (quorumOf(target, await attendanceRows(env, sessionId)).vetoes.length === 0) return
  if (await gmAnswered(env, sessionId)) return
  // Whoever `askTheGm` asked: its GM, or who runs its circle.
  const gm =
    (await gmOf(env, target.campaign.id)) ?? (await askedForCircle(env, targetCircle(target)))
  if (!gm) return
  const title = sessionTitle(target)
  await tellAll(
    env,
    again,
    about(target),
    [gm],
    onHoldLabel(startsAt),
    `${title} is on hold`,
    clockOf(target),
    at => [
      `Somebody can’t make ${title}, ${at(startsAt)}. Play without them, find another date, or call it off?`,
      'It’s on hold until you pick.',
      '',
      `${SITE}/inbox`
    ]
  )
}

/** A date poll is open: to everybody it asks. */
async function emailPollOpen(env: Env, pollId: string, again: boolean): Promise<void> {
  if (!env.EMAIL) return
  const row = await db(env)
    .select({ poll: schema.datePolls, campaign: schema.campaigns })
    .from(schema.datePolls)
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.datePolls.campaignId))
    .where(eq(schema.datePolls.id, pollId))
    .get()
  // It can wait past the deadline, as for a campaign that was switched off.
  if (!row || isClosedToAnswers(row.poll, new Date())) return
  const { poll, campaign } = row
  // Nor one no date can win any more, which their Inbox doesn't ask of them.
  if (await pickRefused(env, poll)) return
  const session = poll.targetSessionId
    ? await loadProjectionTarget(env, poll.targetSessionId)
    : undefined
  const circleId = circleOf(campaign)
  const ask = session
    ? `${sessionTitle(session)} needs a new date.`
    : `${campaign.name} is looking for its first day.`
  // Whoever the Inbox asks, and nobody else.
  const people: PersonId[] = []
  for (const { userId } of await sessionRosterOf(env, campaign.id))
    if ((await pollAccess(env, pollId, userId))?.answers) people.push(userId)
  await tellAll(
    env,
    again,
    { targetId: pollId, circleId },
    people,
    'poll-open',
    `When can you play ${campaign.name}?`,
    campaign,
    at => [
      ask,
      `Pick every date you can make${poll.closesAt ? ` by ${at(poll.closesAt)}` : ''}, in your Kith.town inbox:`,
      `${SITE}/inbox`
    ]
  )
}

/** A GM's recap, whole, to the campaign's players. Discord has its own ways of it (`postRecap`, `dmRecap`). */
async function emailRecap(env: Env, logId: number, again: boolean): Promise<void> {
  if (!env.EMAIL) return
  const log = await db(env)
    .select()
    .from(schema.sessionLogs)
    .where(eq(schema.sessionLogs.id, logId))
    .get()
  const target = log && (await loadProjectionTarget(env, log.sessionId))
  // Hidden with its GM's account, nobody is sent to it.
  if (!log || !target?.campaign || target.campaign.offAt !== null) return
  const { id } = target.campaign
  const title = sessionTitle(target)
  await tellAll(
    env,
    again,
    about(target),
    await recapReaders(env, id, log.author as PersonId),
    `recap:${logId}`,
    `Recap: ${title}`,
    clockOf(target),
    () => [withoutLinks(log.body), '', `The campaign: ${SITE}/campaigns/${encodeURIComponent(id)}`]
  )
}
