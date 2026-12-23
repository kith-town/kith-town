/**
 * The stop sign as it stands: up from the first press until it is taken down,
 * by the campaign's GM or the one person who pressed it. What a press sends
 * (Discord, the GM's message) is `./safety.ts`.
 *
 * Kith.town keeps it for every site. Each game site the campaign is linked to is
 * told whenever it goes up or comes down (`KithSite.stopped`), at once and then
 * every minute until it answers, and answers with whatever was taken down there.
 */
import { stopResumedContent } from '@kithtown/bot/stop-sign'
import { and, asc, desc, eq, gt, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { circleOf } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import { requireGuildId } from '../db/settings.ts'
import { throughGovernor } from '../discord/governor.ts'
import { asDiscordFailure, postMessage } from '../discord/rest.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import {
  claimOrRetry,
  onceNonce,
  record,
  recordFailure,
  release
} from '../projection/publications.ts'
import { siteNamesOf } from '../site-names.ts'
import { lacksMethod, KITH_ID, SITE_IDS, SITES, type Site, withTimeout } from '../sites.ts'
import { isPlayingIn } from './membership.ts'
import { personFrom } from './people.ts'
import type { GameRef } from './safety.ts'
import { canAct } from './visibility.ts'

type Game = Pick<GameRef, 'kind' | 'id'>

/** The sign while it is up, as one person sees it. `by` is the GM's alone to read. */
export interface StopNow {
  at: number
  mine: boolean
  mayLift: boolean
  presses: string[]
  by?: string
}

const upFor = (game: Game) =>
  and(
    eq(schema.stopSigns.gameKind, game.kind),
    eq(schema.stopSigns.gameId, game.id),
    isNull(schema.stopSigns.liftedAt)
  )

const pressesUp = (env: Env, game: Game) =>
  db(env)
    .select({ sign: schema.stopSigns, user: schema.users })
    .from(schema.stopSigns)
    .innerJoin(schema.users, eq(schema.users.id, schema.stopSigns.userId))
    .where(upFor(game))
    .orderBy(asc(schema.stopSigns.createdAt))
    .all()

/** Whoever pressed, as the campaign's GM reads it here and on its game site. */
const nameForGm = ({ sign, user }: Awaited<ReturnType<typeof pressesUp>>[number]): string =>
  `${personFrom(user).name}${sign.visitor ? ' (not on the roster)' : ''}`

/** A campaign's GMs who can be told: accounts on, no bots, first to join first. A board game has none. */
export async function gmsOf(env: Env, game: Game): Promise<PersonId[]> {
  if (game.kind !== 'campaign') return []
  const rows = await db(env)
    .select({ userId: schema.campaignMembers.userId, bot: schema.users.bot })
    .from(schema.campaignMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.campaignMembers.userId))
    .where(
      and(
        eq(schema.campaignMembers.campaignId, game.id),
        eq(schema.campaignMembers.role, 'gm'),
        isNull(schema.users.offAt)
      )
    )
    .orderBy(asc(schema.campaignMembers.joinedAt))
    .all()
  return rows.filter(row => row.bot !== 1).map(row => row.userId)
}

/** Whether somebody is in the campaign, or runs its circle. Anybody else who can see it presses as a visitor. */
export const isIn = async (
  env: Env,
  game: Pick<GameRef, 'id' | 'circleId'>,
  viewer: PersonId
): Promise<boolean> =>
  (await isPlayingIn(env, 'campaign', game.id, viewer)) ||
  canAct(env, viewer, { circleId: game.circleId, campaignId: game.id })

/**
 * The presses up that are `viewer`'s to know of. For a visitor their own and no
 * others, so nothing here says that a game they aren't in is paused.
 */
const pressesFor = async (env: Env, game: Game, viewer: PersonId, visitor: boolean) =>
  (await pressesUp(env, game)).filter(({ sign }) => !visitor || sign.userId === viewer)

/** The sign as `viewer` sees it, or null while it is down. */
export async function stopNow(
  env: Env,
  game: GameRef,
  viewer: PersonId,
  { visitor = false } = {}
): Promise<StopNow | null> {
  const up = await pressesFor(env, game, viewer, visitor)
  const first = up[0]
  if (first === undefined) return null
  // The GM's to read, of presses made while they were.
  const isGm = (await gmsOf(env, game)).includes(viewer)
  const told = up.filter(({ sign }) => isGm && sign.gmUserId === viewer)
  const by = [...new Set(told.map(nameForGm))].join(' and ')
  return {
    at: first.sign.createdAt,
    mine: up.some(({ sign }) => sign.userId === viewer),
    mayLift: await mayLift(env, game, viewer, up),
    presses: up.map(({ sign }) => sign.id),
    ...(by === '' ? {} : { by })
  }
}

/**
 * Whoever runs it, its circle's owner included, so no pause is stuck where the
 * GM is gone; and whoever pressed it, until somebody else has too. A visitor's
 * press counts as much as anybody's here: a guest at the table who pressed is
 * not to be overruled by a player.
 */
const mayLift = async (
  env: Env,
  game: GameRef,
  viewer: PersonId,
  up: Awaited<ReturnType<typeof pressesUp>>
): Promise<boolean> =>
  up.every(({ sign }) => sign.userId === viewer) ||
  canAct(env, viewer, { circleId: game.circleId, campaignId: game.id })

/**
 * Take it down: every press that is up, or only `ids` of them. False when it isn't
 * theirs to. A visitor takes down their own, and hears nothing of any other.
 */
export async function liftStopSign(
  env: Env,
  game: GameRef,
  viewer: PersonId,
  ids?: readonly string[],
  { visitor = false } = {}
): Promise<boolean> {
  const up = await pressesFor(env, game, viewer, visitor)
  if (up.length === 0) return true
  if (!(await mayLift(env, game, viewer, up))) return false
  const known = up.map(({ sign }) => sign.id)
  await takeDown(env, game, visitor && ids ? ids.filter(id => known.includes(id)) : (ids ?? known))
  return true
}

/** How long after a pause ends its last word in Discord is still worth posting. */
const SAY_WITHIN_SECONDS = 30 * 60
/** A press this soon after another came down goes on with its pause: the word that it was over may not have gone. */
const SAME_PAUSE_SECONDS = 5 * 60
export const STOP_RESUMED_JOB = 'stop-sign.resumed'

async function takeDown(env: Env, game: Game, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return
  const d = db(env)
  // As one list: D1 takes a hundred values a query.
  const theirs = and(
    upFor(game),
    sql`${schema.stopSigns.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`
  )
  const over = await d
    .select({ ...ALERTED, at: schema.stopSigns.createdAt })
    .from(schema.stopSigns)
    .where(theirs)
    .all()
  // One with no alert of its own may be the last of a pause that had one, whose
  // word that play is on was held back while this was up. It is said once at most.
  const since = Math.min(...over.map(({ at }) => at))
  const resumed = resumedLater(env, game, [
    ...over,
    ...(over.length > 0 ? await alertedLately(env, game, since) : [])
  ])
  const [down] = await d.batch([
    d
      .update(schema.stopSigns)
      .set({ liftedAt: Math.floor(Date.now() / 1000) })
      .where(theirs)
      .returning(ALERTED),
    ...oweSites(env, game),
    ...resumed
  ])
  // The alert went up between the two.
  const late = down.filter(row => !over.some(known => known.messageId === row.messageId))
  await Promise.all(resumedLater(env, game, late))
}

/** The game's latest press with an alert that was of the same pause as one made at `since`. */
export const alertedLately = (env: Env, { kind, id }: Game, since: number): Promise<Alerted[]> =>
  db(env)
    .select(ALERTED)
    .from(schema.stopSigns)
    .where(
      and(
        eq(schema.stopSigns.gameKind, kind),
        eq(schema.stopSigns.gameId, id),
        isNotNull(schema.stopSigns.discordMessageId),
        or(
          isNull(schema.stopSigns.liftedAt),
          gt(schema.stopSigns.liftedAt, since - SAME_PAUSE_SECONDS)
        )
      )
    )
    .orderBy(desc(schema.stopSigns.createdAt))
    .limit(1)
    .all()

/** What of a press the channel that heard its alert is told by once it is over. */
export const ALERTED = {
  channelId: schema.stopSigns.channelId,
  messageId: schema.stopSigns.discordMessageId,
  xCard: schema.stopSigns.xCard
}
interface Alerted {
  channelId: string | null
  messageId: string | null
  /** The name the alert went up under, so its end is said of the same thing. */
  xCard: boolean | null
}

/**
 * Told it was paused, the channel hears that it no longer is ({@link sayResumed}).
 * One job a game, and with all it needs: the presses may be gone by then.
 */
export function resumedLater(env: Env, game: Game, down: readonly Alerted[]) {
  const said = down.find(row => row.channelId !== null && row.messageId !== null)
  if (!said) return []
  const now = Math.floor(Date.now() / 1000)
  const id = `${STOP_RESUMED_JOB}:${game.kind}:${game.id}`
  const next = {
    payload: { ...said, kind: game.kind, id: game.id, at: now },
    runAt: now,
    state: 'pending' as const,
    attempts: 0,
    lastError: null
  }
  return [
    db(env)
      .insert(schema.jobs)
      .values({ id, kind: STOP_RESUMED_JOB, idempotencyKey: id, ...next })
      .onConflictDoUpdate({ target: schema.jobs.id, set: next })
  ]
}

/** How long an alert waits to hear what the campaign's site calls it. */
const NAMING_MS = 2_000

/**
 * What the campaign's Discord calls the sign: on Duality.town it is the X Card
 * (Jrvs, 2026-12-22), so a campaign played there reads that name in its channel.
 */
export async function namingOf(env: Env, { kind, id }: Game): Promise<{ xCard: boolean }> {
  const binding = SITES['duality-town'].binding(env)
  if (kind !== 'campaign' || binding === undefined || !KITH_ID.test(id)) return { xCard: false }
  const xCard = await withTimeout(binding.linked({ kithCampaignId: id }), NAMING_MS).catch(
    () => false
  )
  return { xCard: xCard === true }
}

/** The job: say in the channel that heard the alert that play is on again, once, and only while it is. */
export async function sayResumed(env: Env, payload: unknown): Promise<void> {
  const { channelId, messageId, xCard, kind, id, at } = payload as Alerted & Game & { at: number }
  if (!channelId || !messageId) throw new Error(`${STOP_RESUMED_JOB} job has no alert`)
  const game: Game = { kind, id }
  if (Date.now() / 1000 - at > SAY_WITHIN_SECONDS) return
  if ((await pressesUp(env, game)).length > 0) return
  const { name, circleId } = await named(env, game)
  const guildId = await requireGuildId(env, circleId)
  const ref = {
    surface: 'discord',
    kind: 'message',
    targetId: `stop-sign:${messageId}`,
    label: 'resumed'
  } as const
  const once = await onceNonce(ref)
  if (!(await claimOrRetry(env, ref, channelId)).mine) return
  try {
    const message = await throughGovernor(env, guildId, () =>
      postMessage(env, channelId, {
        content: stopResumedContent(name, { xCard: xCard === true }),
        allowed_mentions: { parse: [], roles: [] },
        ...once
      })
    )
    await record(env, ref, message.id)
  } catch (error) {
    // Refused, nothing went up. Anything else may have posted, and is sent again as the same message.
    const failure = asDiscordFailure(error)
    if (failure && failure.status >= 400 && failure.status < 500) await release(env, ref)
    else await recordFailure(env, ref, String(error))
    throw error
  }
}

async function named(env: Env, { kind, id }: Game): Promise<{ name: string; circleId: string }> {
  const table = kind === 'campaign' ? schema.campaigns : schema.games
  const row = await db(env)
    .select({ name: table.name, circleId: table.circleId })
    .from(table)
    .where(eq(table.id, id))
    .get()
  return { name: row?.name ?? id, circleId: circleOf({ circleId: row?.circleId ?? null }) }
}

// ---------------------------------------------------------------------------
// The game sites
// ---------------------------------------------------------------------------

/** How long before a site that didn't answer is asked again: it is a pause, so soon. */
const RETRY_SECONDS = 50
const BATCH = 20
/** How often the sites are told again of a sign that is up, in minutes. */
const RECHECK_MINUTES = 2
/** How long a pause is still told to a site that has no such campaign. */
const UNLINKED_SECONDS = 3600

/** The campaign's sign changed: every game site is told now, and by the cron until it answers. */
export async function tellSites(env: Env, game: Game): Promise<void> {
  await Promise.all(sitesOf(env, game).map(site => tellStop(env, site, game.id))).catch(
    (error: unknown) => console.error('stop sign: sites not told', game.id, error)
  )
}

const sitesOf = (env: Env, { kind, id }: Game): Site[] =>
  kind === 'campaign' && KITH_ID.test(id)
    ? SITE_IDS.filter(site => SITES[site].binding(env) !== undefined)
    : []

/** The change owed to each site, in the same batch as the change: whatever happens next, the cron tells them. */
export function oweSites(env: Env, game: Game) {
  const triedAt = Math.floor(Date.now() / 1000)
  return sitesOf(env, game).map(site =>
    db(env)
      .insert(schema.siteStops)
      .values({ campaignId: game.id, site, triedAt, asks: 1 })
      .onConflictDoUpdate({
        target: [schema.siteStops.campaignId, schema.siteStops.site],
        set: { triedAt, asks: sql`${schema.siteStops.asks} + 1` }
      })
  )
}

/** Each site to be told at the next turn; one already owed keeps its place. */
const recheckSites = (env: Env, game: Game, triedAt: number) =>
  sitesOf(env, game).map(site =>
    db(env)
      .insert(schema.siteStops)
      .values({ campaignId: game.id, site, triedAt, asks: 1 })
      .onConflictDoNothing()
  )

/** Each site still to be told of a sign, asked again. */
export async function tellStops(env: Env, now: Date): Promise<void> {
  const seconds = Math.floor(now.getTime() / 1000)
  // Whatever was missed between the two (a lift that never arrived, a press
  // answered late) is put right by telling them again: while a sign is up, and just after.
  if (Math.floor(seconds / 60) % RECHECK_MINUTES === 0) {
    const live = await db(env)
      .selectDistinct({ kind: schema.stopSigns.gameKind, id: schema.stopSigns.gameId })
      .from(schema.stopSigns)
      .where(
        or(
          and(isNull(schema.stopSigns.liftedAt), gt(schema.stopSigns.createdAt, seconds - 86_400)),
          gt(schema.stopSigns.liftedAt, seconds - 600)
        )
      )
      .all()
    const [first, ...rest] = live.flatMap(game => recheckSites(env, game, seconds - RETRY_SECONDS))
    if (first) await db(env).batch([first, ...rest])
  }
  const { results } = await env.DB.prepare(
    `UPDATE site_stops SET tried_at = ?1 WHERE rowid IN (
       SELECT rowid FROM site_stops WHERE tried_at <= ?2 ORDER BY tried_at LIMIT ?3)
     RETURNING campaign_id, site`
  )
    .bind(seconds, seconds - RETRY_SECONDS, BATCH)
    .all<{ campaign_id: string; site: Site }>()
  await Promise.all(results.map(row => tellStop(env, row.site, row.campaign_id)))
}

/** A site whose Worker is from before it had a stop sign of Kith's to show: there is nothing to tell it. */
const takesNoStops = lacksMethod

async function tellStop(env: Env, site: Site, id: string): Promise<void> {
  const binding = SITES[site].binding(env)
  if (binding === undefined) return
  // How many times it was asked for when this was read: changed since, it is still to be told.
  const asks = await env.DB.prepare(
    'SELECT asks FROM site_stops WHERE campaign_id = ? AND site = ?'
  )
    .bind(id, site)
    .first<number>('asks')
  const rev = Date.now()
  const game: Game = { kind: 'campaign', id }
  try {
    const signs = await pressesUp(env, game)
    // Who pressed is for a site the campaign is linked to, and no other.
    if (signs.length > 0 && !(await withTimeout(binding.linked({ kithCampaignId: id })))) {
      // Asked again while the pause is young, so a link made meanwhile shows it.
      const youngest = Math.max(...signs.map(({ sign }) => sign.createdAt))
      if (rev / 1000 - youngest >= UNLINKED_SECONDS) await told(env, site, id, asks)
      return
    }
    // Each name is for the GM it was pressed under, while they still are one.
    const gms = await gmsOf(env, game)
    const up = await Promise.all(
      signs.map(async ({ sign, user }) => {
        const gm = gms.find(id => id === sign.gmUserId)
        return {
          id: sign.id,
          person: await siteNamesOf(env, sign.userId),
          ...(gm === undefined
            ? { name: '', gm: null }
            : { name: nameForGm({ sign, user }), gm: await siteNamesOf(env, gm) })
        }
      })
    )
    const answer = await withTimeout(binding.stopped({ kithCampaignId: id, rev, up }))
    if (answer?.ok !== true) throw new Error('not taken')
    // Taken down there, by somebody the site knows may: down here, and so on the others.
    const lifted = up.map(press => press.id).filter(press => answer.lifted?.includes(press))
    if (lifted.length > 0) {
      await takeDown(env, game, lifted)
      await tellSites(env, game)
      return
    }
    await told(env, site, id, asks)
  } catch (error) {
    if (takesNoStops(error)) await told(env, site, id, asks)
    else console.error(`${site} not told of a stop sign`, id, error)
  }
}

/** Nothing owed to this site any more, unless the sign changed since it was read. */
const told = (env: Env, site: Site, id: string, asks: number | null) =>
  env.DB.prepare('DELETE FROM site_stops WHERE campaign_id = ? AND site = ? AND asks = ?')
    .bind(id, site, asks)
    .run()
