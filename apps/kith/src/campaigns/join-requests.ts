import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import { circleOf } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import { adminUser, askedForCircle } from '../discord/admin-dm.ts'
import type { Env } from '../env.ts'
import { type Person, personFrom } from '../hub/people.ts'
import { canAct } from '../hub/visibility.ts'
import { rearm, rearmStatement } from '../jobs/arm.ts'
import { armNews, newsStatement } from '../notify/news-job.ts'
import { campaignTarget, track } from '../obs/funnel.ts'
import type { PersonId } from '../people.ts'
import { isAtTable } from './claims.ts'
import { INVITE_REFUSALS, takeSeat } from './invites.ts'
import { inviteUsed } from './joined-anyway.ts'
import { gmOf } from './roster.ts'

/**
 * Asking to join a campaign (Jrvs, 2026-12-22: "people ask to join or are invited,
 * and admins approve (invites don't need approval)").
 *
 * "Ask to join" writes an ask, which holds no seat and shows nobody anything new.
 * Whoever runs the campaign hears of it in their Inbox, on its Party tab, by email
 * if they turned that on and by DM, and answers it in any of them: `answerAsk`, the one
 * way in. "Let them in" is the same join an invite link makes (`takeSeat`), so a
 * full campaign that is still forming puts them on its waitlist, and what follows from
 * a place (the Discord invite, the linked game sites) follows from this one too.
 * "Not this time" is told to them, and stands: they can't ask again, but an invite link still seats them.
 */
export const ASK_JOB = 'campaign.ask'
/** The answer, by DM, for whoever has the bot's DMs on. */
export const ANSWER_JOB = 'campaign.ask-answered'

export type Ask = typeof schema.joinRequests.$inferSelect
type Place = 'in' | 'waitlisted'
/** What somebody is told of their ask: the place they have, or that they have none, as when it starts without its waitlist. */
export type Answered = Place | 'declined' | 'left-out'

const now = () => Math.floor(Date.now() / 1000)

const askOf = (campaignId: string, userId: PersonId) =>
  and(eq(schema.joinRequests.campaignId, campaignId), eq(schema.joinRequests.userId, userId))

const queuedAt = (campaignId: string, userId: PersonId) =>
  and(
    eq(schema.signups.targetType, 'campaign_forming'),
    eq(schema.signups.targetId, campaignId),
    eq(schema.signups.userId, userId),
    eq(schema.signups.state, 'waitlisted')
  )

/** Where somebody's ask stands: `declined`, `pending`, or an answer that let them in. */
async function askState(
  env: Env,
  campaignId: string,
  userId: PersonId
): Promise<Ask['state'] | undefined> {
  const row = await db(env)
    .select({ state: schema.joinRequests.state })
    .from(schema.joinRequests)
    .where(askOf(campaignId, userId))
    .get()
  return row?.state
}

/** Every ask somebody has made, by campaign: where it stands and when they made it. */
export async function asksOf(
  env: Env,
  userId: PersonId
): Promise<Map<string, Pick<Ask, 'state' | 'askedAt'>>> {
  const { joinRequests } = schema
  const rows = await db(env)
    .select({
      campaignId: joinRequests.campaignId,
      state: joinRequests.state,
      askedAt: joinRequests.askedAt
    })
    .from(joinRequests)
    .where(eq(joinRequests.userId, userId))
    .all()
  return new Map(rows.map(({ campaignId, ...ask }) => [campaignId, ask]))
}

/**
 * The same all day for an ask taken back and made again, since what tells the GM is sent
 * once for an id: it is in their Inbox, and the DM they have already answers it. One with a
 * message is not the one without, so words added on a second try still reach them. Once
 * anything came of it (let in, seated, taken off), the next is an ask of its own.
 */
async function nextAskId(
  env: Env,
  campaignId: string,
  userId: PersonId,
  said: boolean
): Promise<string> {
  if ((await askState(env, campaignId, userId)) === 'approved') return crypto.randomUUID()
  const { auditLog } = schema
  const row = await db(env)
    .select({ n: sql<number>`count(*)` })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.targetType, 'campaign'),
        eq(auditLog.targetId, campaignId),
        sql`json_extract(${auditLog.detail}, '$.userId') = ${userId}`
      )
    )
    .get()
  const day = new Date().toISOString().slice(0, 10)
  const named = new TextEncoder().encode(
    [campaignId, userId, day, row?.n ?? 0, ...(said ? ['said'] : [])].join(':')
  )
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', named))
  return [...hash.slice(0, 16)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Ask to join. The caller has checked that the campaign is theirs to see and is accepting sign-ups. */
export async function askToJoin(
  env: Env,
  campaignId: string,
  userId: PersonId,
  message?: string
): Promise<'asked' | 'unchanged' | 'declined'> {
  const d = db(env)
  const { joinRequests } = schema
  const says = message || null
  const id = await nextAskId(env, campaignId, userId, says !== null)
  const [asked] = await d
    .insert(joinRequests)
    .values({ id, campaignId, userId, message: says })
    .onConflictDoUpdate({
      target: [joinRequests.campaignId, joinRequests.userId],
      // In it before and out since: a new ask, so its GM is asked again.
      set: {
        id,
        state: 'pending',
        message: says,
        askedAt: now(),
        decidedAt: null,
        decidedBy: null,
        place: null
      },
      setWhere: eq(joinRequests.state, 'approved')
    })
    .returning({ id: joinRequests.id })
  if (!asked)
    return (await askState(env, campaignId, userId)) === 'declined' ? 'declined' : 'unchanged'
  await rearm(d, [{ id: `${ASK_JOB}:${id}`, kind: ASK_JOB, payload: { askId: id }, runAt: now() }])
  await armNews(env, { what: 'ask', askId: id })
  track('signup.asked', { userId, target: campaignTarget(campaignId) })
  return 'asked'
}

/** They changed their mind before anybody answered. */
export async function withdrawAsk(
  env: Env,
  campaignId: string,
  userId: PersonId
): Promise<boolean> {
  const gone = await db(env)
    .delete(schema.joinRequests)
    .where(and(askOf(campaignId, userId), eq(schema.joinRequests.state, 'pending')))
    .returning({ id: schema.joinRequests.id })
  return gone.length > 0
}

export interface AskFacts {
  ask: Ask
  person: Person
  handle: string | null
  campaign: Pick<typeof schema.campaigns.$inferSelect, 'id' | 'name' | 'state' | 'circleId'>
}

async function readAsks(env: Env, by: { id: string } | { pendingAt?: string[] }) {
  const { campaigns, joinRequests, users } = schema
  const rows = await db(env)
    .select({
      ask: joinRequests,
      user: users,
      campaign: {
        id: campaigns.id,
        name: campaigns.name,
        state: campaigns.state,
        circleId: campaigns.circleId
      }
    })
    .from(joinRequests)
    .innerJoin(users, eq(users.id, joinRequests.userId))
    .innerJoin(campaigns, eq(campaigns.id, joinRequests.campaignId))
    .where(
      'id' in by
        ? eq(joinRequests.id, by.id)
        : and(
            eq(joinRequests.state, 'pending'),
            isNull(campaigns.offAt),
            sql`${campaigns.state} <> 'CONCLUDED'`,
            by.pendingAt ? inArray(joinRequests.campaignId, by.pendingAt) : undefined
          )
    )
    .orderBy(asc(joinRequests.askedAt), asc(joinRequests.id))
    .all()
  return rows.map(({ ask, user, campaign }) => ({
    ask,
    person: personFrom(user),
    handle: user.username,
    campaign
  }))
}

export const askById = async (env: Env, id: string): Promise<AskFacts | undefined> =>
  (await readAsks(env, { id }))[0]

/** Every ask waiting for an answer, at one campaign or anywhere. */
export const waitingAsks = (env: Env, campaignId?: string): Promise<AskFacts[]> =>
  readAsks(env, campaignId === undefined ? {} : { pendingAt: [campaignId] })

export type AskAnswer =
  | { outcome: 'let-in'; place: Place }
  | { outcome: 'declined' }
  /** Answered before, here or elsewhere: `state` is how. */
  | { outcome: 'already'; state: 'approved' | 'declined' }
  /** Let in, but there is no way: it is full, or over. It still waits. */
  | { outcome: 'refused'; message: string }
  | { outcome: 'gone' }
  | { outcome: 'not-yours' }

/** Whoever may act on its campaign, and whoever is told of it: its circle's admin may be neither its GM nor its owner. */
export async function mayAnswer(
  env: Env,
  { ask, campaign }: Pick<AskFacts, 'ask' | 'campaign'>,
  userId: PersonId,
  acts = (circleId: string, campaignId: string) => canAct(env, userId, { circleId, campaignId })
): Promise<boolean> {
  const circleId = circleOf(campaign)
  if (userId === ask.userId) return false
  return (await acts(circleId, campaign.id)) || (await adminUser(env, circleId)) === userId
}

const NO_WAY_IN: Partial<Record<keyof typeof INVITE_REFUSALS, string>> = {
  full: 'That campaign is full. Raise its number of seats on Settings, or take somebody off, and let them in then.',
  ended: 'That campaign has ended.',
  blocked: 'They can’t join this campaign.',
  closed: 'They can’t join this campaign.',
  removed: 'They were taken off that campaign. Add them back on its Party tab.'
}

/** Answer an ask, for whoever may (`mayAnswer`). */
export async function answerAsk(
  env: Env,
  askId: string,
  answer: 'let-in' | 'decline',
  actor: PersonId
): Promise<AskAnswer> {
  const facts = await askById(env, askId)
  if (!facts) return { outcome: 'gone' }
  const { ask, campaign } = facts
  if (!(await mayAnswer(env, facts, actor))) return { outcome: 'not-yours' }
  if (ask.state !== 'pending') return { outcome: 'already', state: ask.state }

  const d = db(env)
  const { joinRequests } = schema
  const settle = (state: 'approved' | 'declined', place: Place | null) =>
    d.batch([
      d
        .update(joinRequests)
        .set({ state, decidedAt: now(), decidedBy: actor, place, seenAt: null })
        .where(
          and(
            eq(joinRequests.id, askId),
            state === 'declined' ? eq(joinRequests.state, 'pending') : undefined
          )
        )
        .returning({ id: joinRequests.id }),
      d.insert(schema.auditLog).values({
        id: crypto.randomUUID(),
        actorUserId: actor,
        action: state === 'approved' ? 'ask.let-in' : 'ask.decline',
        targetType: 'campaign',
        targetId: campaign.id,
        detail: { userId: ask.userId }
      }),
      // A second answer that changed nothing is no news: what goes out is checked against the ask.
      ...told(env, askId, place ?? 'declined')
    ])

  if (answer === 'decline') {
    const [declined] = await settle('declined', null)
    if (declined.length > 0) {
      return { outcome: 'declined' }
    }
    const state = (await askById(env, askId))?.ask.state
    return state === undefined || state === 'pending'
      ? { outcome: 'gone' }
      : { outcome: 'already', state }
  }
  if (campaign.state === 'CONCLUDED') return { outcome: 'refused', message: NO_WAY_IN.ended! }
  // Cut off after this, the ask still waits: `placeSettled` answers it, and tells them.
  const joined = await takeSeat(env, { campaignId: campaign.id, state: campaign.state }, ask.userId)
  if (!joined.ok)
    return { outcome: 'refused', message: NO_WAY_IN[joined.why] ?? INVITE_REFUSALS[joined.why] }
  const place = joined.outcome === 'waitlisted' ? 'waitlisted' : 'in'
  await settle('approved', place)
  return { outcome: 'let-in', place }
}

/** The answer, or a seat off the waitlist, is news to them: by DM and by email, each if they have it on. Their Inbox shows it either way. */
function told(env: Env, askId: string, place: Answered) {
  const d = db(env)
  const job = {
    id: `${ANSWER_JOB}:${askId}:${place}`,
    kind: ANSWER_JOB,
    payload: { askId, place },
    runAt: now()
  }
  return [
    rearmStatement(d, [job]),
    ...(env.EMAIL ? [newsStatement(d, { what: 'place', askId, place })] : [])
  ] as const
}

/**
 * Somebody's place at a campaign changed (`settlePlace`). An ask still waiting is
 * answered by a seat its GM gave them by hand; a seat off the waitlist is news,
 * whoever had put them on it; and out of the campaign, there is nothing left to tell.
 */
export async function placeSettled(env: Env, campaignId: string, userId: PersonId): Promise<void> {
  const d = db(env)
  const { campaigns, joinRequests, signups } = schema
  const claim = await d
    .select({ campaign: campaigns.state, waiting: signups.userId })
    .from(campaigns)
    .leftJoin(signups, queuedAt(campaignId, userId))
    .where(eq(campaigns.id, campaignId))
    .get()
  const forming = claim?.campaign === 'FORMING'
  const waiting = claim !== undefined && claim.waiting !== null
  const place: Place | null = (await isAtTable(env, campaignId, userId))
    ? 'in'
    : waiting && forming
      ? 'waitlisted'
      : null
  if (place !== null) await inviteUsed(env, campaignId, userId)
  const find = () => d.select().from(joinRequests).where(askOf(campaignId, userId)).get()
  let row = await find()
  if (!row && waiting && place !== 'in') {
    // Queued by an invite: kept, so a seat that comes up is told to them.
    await d
      .insert(joinRequests)
      .values({
        id: crypto.randomUUID(),
        campaignId,
        userId,
        state: 'approved',
        decidedAt: now(),
        place: 'waitlisted',
        seenAt: now()
      })
      .onConflictDoNothing()
    row = await find()
  }
  if (!row) return
  const became = (to: Answered & NonNullable<Ask['place']>, news: boolean) => {
    const saved = d
      .update(joinRequests)
      .set({ state: 'approved', decidedAt: now(), place: to, seenAt: news ? null : now() })
      .where(eq(joinRequests.id, row.id))
    return d.batch([saved, ...(news ? told(env, row.id, to) : [])])
  }
  if (place === null) {
    if (row.state !== 'approved' || row.place === 'left-out') return
    // It started without its waitlist, who were to hear of a seat. Whoever left took their row with them (`forgetPlace`).
    if (row.place === 'waitlisted' && !forming) {
      if (waiting) await d.update(signups).set({ state: 'out' }).where(queuedAt(campaignId, userId))
      await became('left-out', true)
    } else await d.delete(joinRequests).where(eq(joinRequests.id, row.id))
    return
  }
  const news =
    row.state === 'pending' || (row.state === 'approved' && row.place !== 'in' && place === 'in')
  if (!news && row.state === 'approved') return
  await became(place, news)
}

/** What there is to tell of an ask as it stands. A queue ends when its campaign starts, and what came of it follows (`placeSettled`). */
export function standsAt(
  ask: Pick<Ask, 'state' | 'place'>,
  campaign: AskFacts['campaign']['state']
): Answered | null {
  if (ask.state !== 'approved') return ask.state === 'declined' ? 'declined' : null
  return ask.place === 'waitlisted' && campaign !== 'FORMING' ? null : ask.place
}

/** Answers somebody was given and hasn't said "Got it" to, for their Inbox. */
export async function newPlaces(env: Env, userId: PersonId) {
  const { campaigns, joinRequests } = schema
  const rows = await db(env)
    .select({
      askId: joinRequests.id,
      state: joinRequests.state,
      campaign: campaigns.state,
      at: joinRequests.decidedAt,
      place: joinRequests.place,
      campaignId: campaigns.id,
      name: campaigns.name,
      circleId: campaigns.circleId
    })
    .from(joinRequests)
    .innerJoin(campaigns, eq(campaigns.id, joinRequests.campaignId))
    .where(
      and(
        eq(joinRequests.userId, userId),
        isNull(joinRequests.seenAt),
        sql`(${joinRequests.state} = 'declined'
          OR (${joinRequests.state} = 'approved' AND ${joinRequests.place} IS NOT NULL))`,
        sql`${campaigns.state} <> 'CONCLUDED'`,
        isNull(campaigns.offAt)
      )
    )
    .all()
  return rows.flatMap(({ state, campaign, place, ...row }) => {
    const stands = standsAt({ state, place }, campaign)
    return stands ? [{ ...row, place: stands }] : []
  })
}

/** "Got it", from their Inbox. */
export async function seePlace(env: Env, askId: string, userId: PersonId): Promise<boolean> {
  const seen = await db(env)
    .update(schema.joinRequests)
    .set({ seenAt: now() })
    .where(
      and(
        eq(schema.joinRequests.id, askId),
        eq(schema.joinRequests.userId, userId),
        ne(schema.joinRequests.state, 'pending')
      )
    )
    .returning({ id: schema.joinRequests.id })
  return seen.length > 0
}

/**
 * Who is told of an ask: the campaign's GM, and its circle's admin when Settings
 * names one (Jrvs, 2026-12-09), or whoever runs the circle when it has neither.
 */
export async function askedOf(env: Env, { ask, campaign }: AskFacts): Promise<PersonId[]> {
  const circleId = circleOf(campaign)
  const [gm, admin] = [await gmOf(env, campaign.id), await adminUser(env, circleId)]
  const told = gm || admin ? [gm, admin] : [await askedForCircle(env, circleId)]
  return [...new Set(told)].filter(
    (who): who is PersonId => who !== undefined && who !== ask.userId
  )
}
