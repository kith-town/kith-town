import type { PersonId } from '../people.ts'
import { ORIGIN } from '../origins.ts'
import { and, desc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm'
import { type StopSignNaming, stopSignContent } from '@kithtown/bot/stop-sign'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { FIRST_CIRCLE_ID, circleOf } from '../circles/index.ts'
import { throughGovernor } from '../discord/governor.ts'
import { asDiscordFailure, postMessage } from '../discord/rest.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { dmOnce } from '../discord/admin-dm.ts'
import { localTime } from '../notify/email-reminders.ts'
import {
  addressFor,
  clockOfGame,
  emailOnce,
  emailStandIn,
  presserOf,
  whoHears
} from './stop-sign-gm.ts'
import { alertsSpent, visitorPress, visitorUp } from './stop-sign-visitor.ts'
import { alertPlace } from './alert-place.ts'
import { catalog } from './catalog.ts'
import { listingFor } from './listings.ts'
import { ALERTED, gmsOf, namingOf, oweSites, resumedLater } from './stop-now.ts'
import type { Viewer } from './visibility.ts'

/**
 * Two things every game has for the people in it: a stop sign (here, and
 * `./stop-now.ts` while it is up) and a suggestion box (`./suggestions.ts`).
 *
 * Both belong to one game, named the way the home base names it (a campaign by
 * its id, a board game by the game's id), and both are open to anybody signed
 * in who can see that game. Who may see a game is never decided here: it is
 * `listingFor` and `catalog`, as for the home base itself.
 */
export type GameKind = (typeof schema.GAME_KINDS)[number]

export interface GameRef {
  kind: GameKind
  id: string
  name: string
  staging: boolean
  /** The game's own Discord channel, when it has one. */
  channelId: string | null
  /** The circle the game belongs to: whose channels, clock and admin it uses. */
  circleId: string
  /** The campaign's own time zone, when it picked one. */
  timezone?: string | null
}

/** The game behind a home base slug, if the viewer may see it. A campaign wins, as on the home base. */
export async function gameFor(
  env: Env,
  slug: string,
  viewer: Viewer
): Promise<GameRef | undefined> {
  const listing = await listingFor(env, 'campaign', slug, viewer)
  if (listing) {
    const row = await db(env)
      .select({
        channelId: schema.campaigns.discordChannelId,
        staging: schema.campaigns.staging,
        circleId: schema.campaigns.circleId
      })
      .from(schema.campaigns)
      .where(eq(schema.campaigns.id, slug))
      .get()
    if (!row) return undefined
    return {
      kind: 'campaign',
      id: slug,
      name: listing.name,
      staging: row.staging === 1,
      channelId: row.channelId,
      circleId: circleOf(row)
    }
  }
  const game = (await catalog(env, viewer)).find(g => g.id === slug && g.category === 'board')
  if (!game) return undefined
  const row = await db(env)
    .select({ staging: schema.games.staging, circleId: schema.games.circleId })
    .from(schema.games)
    .where(eq(schema.games.id, slug))
    .get()
  return {
    kind: 'board',
    id: slug,
    name: game.name,
    staging: row?.staging === 1,
    channelId: null,
    circleId: row ? circleOf(row) : FIRST_CIRCLE_ID
  }
}

// ---------------------------------------------------------------------------
// The stop sign
// ---------------------------------------------------------------------------

export const STOP_SIGN_JOB = 'stop-sign.deliver'
/** Presses this close together, of one pause, share one alert in Discord. */
const SAME_PRESS_SECONDS = 120
/** One person's taps this close are one press: longer than their page waits for an answer. */
const TAP_SECONDS = 30
/**
 * Links in the email point at the site people use. Not PUBLIC_ORIGIN, which is
 * where Google pushes to and is still the workers.dev hostname.
 */
const SITE = ORIGIN
/**
 * How long a press is still worth delivering. An alert that turns up in the
 * channel after the evening is over helps nobody and alarms everybody, so the
 * Discord post gives up after half an hour; the GM still wants to know the next
 * day, so word to them keeps trying for one.
 */
const POST_WITHIN_SECONDS = 30 * 60
const EMAIL_WITHIN_SECONDS = 24 * 3600

export interface StopSignOutcome {
  id: string
  /** Whether the game has a Discord channel for the alert. Without one it goes to the GM alone. */
  channel: boolean
  /** Whether the alert is up in that channel. */
  posted: boolean
  /** Sent, but Discord never said so: it may be up. Never sent twice. */
  unconfirmed: boolean
  /** The GM was emailed, at the address they sign in with. */
  emailed: boolean
  /** The GM has word of it beyond their Inbox: that email, or a DM. */
  gmReached: boolean
  /** Whether the campaign had a GM to tell who pressed it. */
  toldGm: boolean
  /** Too old to deliver now, so Kith has stopped trying: the post after half an hour, the email after a day. */
  postGaveUp: boolean
  emailGaveUp: boolean
}

/** What the job needs besides: word to the GM failed in a way another try may mend. */
type Delivery = StopSignOutcome & { gmOwed: boolean }

/**
 * Somebody pressed the stop sign. The row is written first, so the press is on
 * record whatever Discord and the mail say; then both go out straight away,
 * and a job sends again whatever didn't.
 */
export async function pressStopSign(
  env: Env,
  game: GameRef,
  userId: PersonId,
  {
    id: pressId,
    visitor = false,
    up = async () => {}
  }: {
    /** The press's id, where a game site made it. */
    id?: string | undefined
    /** They can see the campaign and aren't in it: one press up at a time, and only so many alerts. */
    visitor?: boolean
    /** Told once it is up, before anything is sent. */
    up?: () => Promise<void>
  } = {}
): Promise<StopSignOutcome> {
  const d = db(env)
  const now = Math.floor(Date.now() / 1000)
  // One up at a time for a visitor, and only so many alerts: any more are quiet.
  const visit = visitor ? await visitorPress(env, game.id, userId, now, pressId) : undefined
  if (visit && 'same' in visit) return outcomeOf(await deliverStopSign(env, visit.same))
  const recent = await d
    .select()
    .from(schema.stopSigns)
    .where(
      and(
        eq(schema.stopSigns.gameKind, game.kind),
        eq(schema.stopSigns.gameId, game.id),
        eq(schema.stopSigns.userId, userId),
        // Taken down since, another press is a new one.
        isNull(schema.stopSigns.liftedAt)
      )
    )
    .orderBy(desc(schema.stopSigns.createdAt))
    .get()
  // Tapped twice, or sent again by its site: the same press. Any other is a new
  // one, for a site may have taken the last one down with Kith.town yet to hear.
  if (
    !visit &&
    recent &&
    (pressId === undefined ? recent.createdAt > now - TAP_SECONDS : pressId === recent.id)
  )
    return outcomeOf(await deliverStopSign(env, recent.id))

  const known =
    pressId !== undefined &&
    (await d.select().from(schema.stopSigns).where(eq(schema.stopSigns.id, pressId)).get())
  if (!visit && known && known.userId === userId && known.gameId === game.id) {
    if (known.liftedAt === null) return outcomeOf(await deliverStopSign(env, known.id))
    // Over here, but its site still shows it: pressed anew, once however often it is
    // sent. A pause too many is better than one nobody sees.
    if (recent) return outcomeOf(await deliverStopSign(env, recent.id))
  }
  const id = known ? crypto.randomUUID() : (pressId ?? crypto.randomUUID())
  // Whoever is GM now is who the presser was promised would know, and nobody made GM later.
  const gm = (await gmsOf(env, game)).find(id => id !== userId) ?? null
  const spent = alertsSpent(userId, now)
  try {
    await d.batch([
      // The one it takes the place of, so the pause has no gap.
      d
        .update(schema.stopSigns)
        .set({ liftedAt: now })
        .where(eq(schema.stopSigns.id, visit?.replaces ?? '')),
      // Quiet ones that are over are of no use to anybody: they don't pile up.
      d
        .delete(schema.stopSigns)
        .where(
          and(
            eq(schema.stopSigns.userId, userId),
            eq(schema.stopSigns.quiet, true),
            isNotNull(schema.stopSigns.liftedAt)
          )
        ),
      d.insert(schema.stopSigns).values({
        id,
        gameKind: game.kind,
        gameId: game.id,
        userId,
        gmUserId: visitor ? sql`CASE WHEN ${spent} THEN NULL ELSE ${gm} END` : gm,
        visitor,
        quiet: visitor ? spent : false,
        createdAt: now
      }),
      // The safety net, a minute out so the send below has the first go.
      rearmStatement(d, [
        {
          id: `${STOP_SIGN_JOB}:${id}`,
          kind: STOP_SIGN_JOB,
          payload: { stopSignId: id },
          runAt: now + 60
        }
      ]),
      ...oweSites(env, game)
    ])
  } catch (error) {
    // Two of a visitor's at once: the other is up, and is this one too.
    const other = visitor && (await visitorUp(env, game.id, userId))
    if (!other || other.id === visit?.replaces) throw error
    return outcomeOf(await deliverStopSign(env, other.id))
  }
  const [sent] = await Promise.all([deliverStopSign(env, id), up()])
  return outcomeOf(sent)
}

/** A press that went out to nobody: pages alone show it. */
const NOBODY_TOLD = {
  channel: false,
  posted: false,
  unconfirmed: false,
  emailed: false,
  gmReached: false,
  toldGm: false,
  postGaveUp: true,
  emailGaveUp: true
} satisfies Omit<StopSignOutcome, 'id'>

const outcomeOf = ({ gmOwed: _, ...outcome }: Delivery): StopSignOutcome => outcome

/**
 * Send whatever of one press hasn't gone yet. Never throws for a delivery that
 * failed: the failure goes on the row, and the outcome says what is still
 * missing so the job can try again.
 *
 * Only the campaign's GM at the time is ever told who pressed it (`whoHears`).
 */
export async function deliverStopSign(env: Env, id: string): Promise<Delivery> {
  const d = db(env)
  const press = () => d.select().from(schema.stopSigns).where(eq(schema.stopSigns.id, id)).get()
  const found = await press()
  const [game, naming] = await Promise.all([
    found && gameNamed(env, found.gameKind, found.gameId),
    found && nameFor(env, found)
  ])
  // Read again: the site's answer can take a moment, and the press may be over or shared by then.
  const row = found && (await press())
  if (!row || !game || !naming) return { ...NOBODY_TOLD, id, gmOwed: false }
  if (row.quiet) return { ...NOBODY_TOLD, id, channel: game.channelId !== null, gmOwed: false }
  const now = Math.floor(Date.now() / 1000)
  const age = now - row.createdAt
  let gaveUpPost = false
  let gaveUpEmail = false
  const errors: string[] = []

  // A lookup that fails is noted and asked again by the job, like any other
  // step: it must not cost whoever pressed it their answer.
  let placeUnknown = false
  const place = await alertPlace(env, game).catch((error: unknown) => {
    placeUnknown = true
    errors.push(`Discord: ${String(error)}`)
    return undefined
  })
  const alert =
    row.channelId === null && place ? await alertJustUp(env, row, now - SAME_PRESS_SECONDS) : null
  let posted = row.discordMessageId !== null || alert !== null
  // A channel recorded with no message is an attempt whose outcome is unknown
  // (Discord timed out, the isolate died). It may be up, and a second alert is
  // louder than a missing one is quiet, so it is never sent again; the console
  // shows it as unconfirmed.
  let unconfirmed = !posted && row.channelId !== null
  if (!place) {
    // No Discord is no failure (Jrvs, Dec 22: a campaign doesn't need one). The GM is told below.
    gaveUpPost = !placeUnknown
  } else if (!posted && !unconfirmed && row.liftedAt !== null) {
    // Nothing to say of a pause that is over.
    gaveUpPost = true
  } else if (!posted && !unconfirmed && age > POST_WITHIN_SECONDS) {
    gaveUpPost = true
    errors.push('Discord: too late to post the alert now, so Kith.town stopped trying')
  } else if (!posted && !unconfirmed) {
    const { channelId, guildId } = place
    try {
      // Claimed before the call, the way every post is.
      const claimed = await d
        .update(schema.stopSigns)
        .set({ channelId, xCard: naming.xCard ?? false })
        .where(and(eq(schema.stopSigns.id, id), isNull(schema.stopSigns.channelId)))
        .returning({ id: schema.stopSigns.id })
      if (claimed.length === 0) {
        unconfirmed = true
      } else {
        try {
          const message = await throughGovernor(env, guildId, () =>
            postMessage(env, channelId, alertPayload(game.name, naming))
          )
          const [now] = await d
            .update(schema.stopSigns)
            .set({ discordMessageId: message.id })
            .where(eq(schema.stopSigns.id, id))
            .returning({ liftedAt: schema.stopSigns.liftedAt, ...ALERTED })
          // Taken down while this was on its way.
          if (now?.liftedAt)
            await Promise.all(resumedLater(env, { kind: row.gameKind, id: row.gameId }, [now]))
          posted = true
        } catch (error) {
          // A 4xx is Discord refusing, so nothing went up and the retry may send.
          // Anything else may have posted, and holding the claim is the safe half.
          const failure = asDiscordFailure(error)
          if (failure && failure.status >= 400 && failure.status < 500) {
            await d
              .update(schema.stopSigns)
              .set({ channelId: null })
              .where(eq(schema.stopSigns.id, id))
          } else {
            unconfirmed = true
          }
          throw error
        }
      }
    } catch (error) {
      errors.push(`Discord: ${String(error)}`)
    }
  }

  // The GM hears it too, by DM and by email. Never about their own press.
  let gmOwed = false
  const missedGm = (error: unknown) => {
    gmOwed = true
    errors.push(`GM: ${String(error)}`)
    return undefined
  }
  const hears = await whoHears(env, row, game.circleId).catch(missedGm)
  const gm = hears?.to
  // Unread, they are told without it: the name is in their Inbox too.
  const who = (hears?.named ? await presserOf(env, row).catch(missedGm) : undefined) ?? 'Someone'
  const called = naming.xCard ? 'X Card' : 'Stop sign'
  const askNothing = hears?.named
    ? ' Don’t ask why: if you’re not sure what to change, call a break and check in with them in private.'
    : ''
  const channelLine = posted
    ? 'The alert is up in the game’s Discord channel, without their name.'
    : unconfirmed
      ? 'Kith.town tried to post the alert in the game’s Discord channel but couldn’t confirm it went up. Check the channel.'
      : !place && !placeUnknown
        ? 'It has no Discord channel, so the alert is on the site alone.'
        : gaveUpPost
          ? 'Kith.town couldn’t post the alert in the game’s Discord channel.'
          : 'Kith.town couldn’t post the alert in the game’s Discord channel yet. It will keep trying for half an hour.'
  const link = `${SITE}/games/${encodeURIComponent(row.gameId)}`

  let dmed = false
  if (gm && age <= EMAIL_WITHIN_SECONDS) {
    try {
      const dm = await dmOnce(env, {
        to: gm,
        circleId: game.circleId,
        targetId: `stop-sign:${id}`,
        label: 'dm',
        payload: {
          content: [
            `🛑 **${called}, ${escapeMarkdown(game.name)}.** ${escapeMarkdown(who)} pressed it.${askNothing}`,
            channelLine,
            '',
            `-# ${link}`
          ].join('\n'),
          components: [],
          allowed_mentions: { parse: [], roles: [] }
        }
      })
      dmed = dm.outcome === 'sent' || (dm.outcome === 'already' && dm.sent)
      if (dm.outcome === 'already' && !dm.sent) throw new Error('not confirmed yet')
    } catch (error) {
      gmOwed = true
      errors.push(`DM: ${String(error)}`)
    }
  }

  // Their own confirmed address, email reminders on or off: this one is safety, not a reminder.
  const address = gm ? ((await addressFor(env, gm).catch(missedGm)) ?? null) : null
  let emailed = row.emailedAt !== null
  if (address && !emailed && age > EMAIL_WITHIN_SECONDS) {
    gaveUpEmail = true
    errors.push('Email: too late to send now, so Kith.town stopped trying')
  } else if (address && !emailed) {
    try {
      const at = await localTime(env, row.createdAt, gm as PersonId, clockOfGame(game))
      await emailOnce(env, id, 'gm', {
        to: address,
        subject: `${called} pressed: ${game.name}`,
        text: [
          `${who} pressed the ${naming.xCard ? 'X Card' : 'stop sign'} for ${game.name} at ${at}.${askNothing}`,
          '',
          channelLine,
          '',
          `The game: ${link}`
        ].join('\n')
      })
      // Only once it has gone: this is what says the GM was told.
      await d.update(schema.stopSigns).set({ emailedAt: now }).where(eq(schema.stopSigns.id, id))
      emailed = true
    } catch (error) {
      errors.push(`Email: ${String(error)}`)
    }
  }

  // Nothing reaches the GM (their DMs are closed, and Kith has no address for
  // them), or half an hour of trying got nowhere: tell whoever else runs the
  // circle. Beside the GM, whose own keep being tried for their day.
  const unreachable = !address && !gmOwed
  if (gm && !dmed && !emailed && age <= EMAIL_WITHIN_SECONDS)
    if (unreachable || age > POST_WITHIN_SECONDS)
      await emailStandIn(env, {
        id,
        game,
        naming,
        not: [gm, row.userId],
        lines: [channelLine, '', `The game: ${link}`],
        at: row.createdAt
      }).catch(missedGm)

  await d
    .update(schema.stopSigns)
    .set({ lastError: errors.length ? errors.join('\n') : null })
    .where(eq(schema.stopSigns.id, id))
  return {
    id,
    // Gone since the alert went up, it had one all the same.
    channel: place !== undefined || placeUnknown || posted || unconfirmed,
    posted,
    unconfirmed,
    emailed,
    gmReached: emailed || dmed,
    toldGm: row.gmUserId !== null,
    postGaveUp: gaveUpPost,
    // With no address of the GM's there is no email to wait for.
    emailGaveUp: gaveUpEmail || address === null,
    // An email that went is word enough: the DM isn't chased behind it.
    gmOwed: gmOwed && !emailed
  }
}

/** What to call it: as the alert already up does, else as the campaign's site does. */
async function nameFor(
  env: Env,
  row: typeof schema.stopSigns.$inferSelect
): Promise<StopSignNaming> {
  if (row.xCard !== null) return { xCard: row.xCard }
  return await namingOf(env, { kind: row.gameKind, id: row.gameId })
}

/**
 * The alert already up for this pause, pressed by somebody else a moment ago:
 * this press shares it, rather than the channel hearing the same thing twice.
 */
async function alertJustUp(
  env: Env,
  row: typeof schema.stopSigns.$inferSelect,
  since: number
): Promise<string | null> {
  if (row.liftedAt !== null) return null
  const d = db(env)
  const other = await d
    .select({
      channelId: schema.stopSigns.channelId,
      discordMessageId: schema.stopSigns.discordMessageId,
      xCard: schema.stopSigns.xCard
    })
    .from(schema.stopSigns)
    .where(
      and(
        eq(schema.stopSigns.gameKind, row.gameKind),
        eq(schema.stopSigns.gameId, row.gameId),
        isNull(schema.stopSigns.liftedAt),
        isNotNull(schema.stopSigns.discordMessageId),
        gt(schema.stopSigns.createdAt, since)
      )
    )
    .get()
  if (!other) return null
  await d.update(schema.stopSigns).set(other).where(eq(schema.stopSigns.id, row.id))
  return other.discordMessageId
}

/**
 * The alert itself: the family's stop-sign words (`@kithtown/bot`), naming the
 * game and nothing about who or why. The table never learns who pressed it
 * (Jrvs, 2026-12-15); only the campaign's GM does, in the DM and their Inbox.
 */
export function alertPayload(game: string, naming?: StopSignNaming) {
  return {
    content: stopSignContent(game, naming),
    allowed_mentions: { parse: [], roles: [] }
  }
}

/**
 * The job: try again, and stay on the books while anything is still missing
 * and still worth sending.
 */
export async function retryStopSign(env: Env, id: string): Promise<void> {
  const outcome = await deliverStopSign(env, id)
  const postSettled =
    !outcome.channel || outcome.posted || outcome.unconfirmed || outcome.postGaveUp
  const emailSettled = outcome.emailed || outcome.emailGaveUp
  if (!postSettled || !emailSettled || outcome.gmOwed) {
    const row = await db(env)
      .select({ lastError: schema.stopSigns.lastError })
      .from(schema.stopSigns)
      .where(eq(schema.stopSigns.id, id))
      .get()
    throw new Error(row?.lastError ?? 'stop sign not delivered yet')
  }
}

/** A game by kind and id, whatever the viewer: the sender is Kith, not a person looking. */
export async function gameNamed(
  env: Env,
  kind: GameKind,
  id: string
): Promise<Omit<GameRef, 'id'>> {
  const d = db(env)
  if (kind === 'campaign') {
    const row = await d.select().from(schema.campaigns).where(eq(schema.campaigns.id, id)).get()
    return {
      kind,
      name: row?.name ?? id,
      staging: row?.staging === 1,
      channelId: row?.discordChannelId ?? null,
      timezone: row?.timezone ?? null,
      circleId: row ? circleOf(row) : FIRST_CIRCLE_ID
    }
  }
  const row = await d.select().from(schema.games).where(eq(schema.games.id, id)).get()
  return {
    kind,
    name: row?.name ?? id,
    staging: row?.staging === 1,
    channelId: null,
    circleId: row ? circleOf(row) : FIRST_CIRCLE_ID
  }
}
