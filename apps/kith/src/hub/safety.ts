import type { PersonId } from '../people.ts'
import { ORIGIN } from '../origins.ts'
import { and, desc, eq, gt, isNotNull, isNull } from 'drizzle-orm'
import { type StopSignNaming, stopSignContent } from '@kithtown/bot/stop-sign'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { FIRST_CIRCLE_ID, circleOf } from '../circles/index.ts'
import { circleZone } from '../campaigns/clock.ts'
import { requireGuildId } from '../db/settings.ts'
import { throughGovernor } from '../discord/governor.ts'
import { asDiscordFailure, postMessage } from '../discord/rest.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import { schedulingChannel } from '../projection/staging.ts'
import { rearmStatement } from '../jobs/arm.ts'
import { adminUser, dmOnce } from '../discord/admin-dm.ts'
import { catalog } from './catalog.ts'
import { listingFor } from './listings.ts'
import { personFrom } from './people.ts'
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
/** The address the email comes from. Its domain has to be set up for Cloudflare Email. */
const DEFAULT_FROM = 'kith@kith.town'
/**
 * Links in the email point at the site people use. Not PUBLIC_ORIGIN, which is
 * where Google pushes to and is still the workers.dev hostname.
 */
const SITE = ORIGIN
/**
 * How long a press is still worth delivering. An alert that turns up in the
 * channel after the evening is over helps nobody and alarms everybody, so the
 * Discord post gives up after half an hour; the organiser still wants to know
 * the next day, so the email keeps trying for one.
 */
const POST_WITHIN_SECONDS = 30 * 60
const EMAIL_WITHIN_SECONDS = 24 * 3600

export interface StopSignOutcome {
  id: string
  /** The game has a Discord channel of its own, which is where the alert goes. */
  channel: boolean
  /** Whether the alert is up in Discord, and whether the email went. */
  posted: boolean
  /** Sent, but Discord never said so: it may be up. Never sent twice. */
  unconfirmed: boolean
  emailed: boolean
  /** Whether the campaign had a GM to tell who pressed it. */
  toldGm: boolean
  /** Too old to deliver now, so Kith has stopped trying: the post after half an hour, the email after a day. */
  postGaveUp: boolean
  emailGaveUp: boolean
}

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
    up = async () => {}
  }: {
    /** The press's id, where a game site made it. */
    id?: string | undefined
    /** Told once it is up, before anything is sent. */
    up?: () => Promise<void>
  } = {}
): Promise<StopSignOutcome> {
  const d = db(env)
  const now = Math.floor(Date.now() / 1000)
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
    recent &&
    (pressId === undefined ? recent.createdAt > now - TAP_SECONDS : pressId === recent.id)
  )
    return deliverStopSign(env, recent.id)

  const known =
    pressId !== undefined &&
    (await d.select().from(schema.stopSigns).where(eq(schema.stopSigns.id, pressId)).get())
  if (known && known.userId === userId && known.gameId === game.id) {
    if (known.liftedAt === null) return deliverStopSign(env, known.id)
    // Over here, but its site still shows it: pressed anew, once however often it is
    // sent. A pause too many is better than one nobody sees.
    if (recent) return deliverStopSign(env, recent.id)
  }
  const id = known ? crypto.randomUUID() : (pressId ?? crypto.randomUUID())
  // Whoever is GM now is who the presser was promised would know, and nobody made GM later.
  const gmUserId = (await gmsOf(env, game)).find(id => id !== userId)
  await d.batch([
    d
      .insert(schema.stopSigns)
      .values({ id, gameKind: game.kind, gameId: game.id, userId, gmUserId, createdAt: now }),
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
  const [sent] = await Promise.all([deliverStopSign(env, id), up()])
  return sent
}

/**
 * Send whatever of one press hasn't gone yet. Never throws for a delivery that
 * failed: the failure goes on the row, and the outcome says what is still
 * missing so the job can try again.
 *
 * Only the campaign's GM at the time is ever told who pressed it (Jrvs, 2026-12-22): by
 * the DM here and in their Inbox. The channel, the email to Kith.town's own
 * address, and a circle's admin standing in for a missing GM get no name.
 */
export async function deliverStopSign(env: Env, id: string): Promise<StopSignOutcome> {
  const d = db(env)
  const press = () => d.select().from(schema.stopSigns).where(eq(schema.stopSigns.id, id)).get()
  const found = await press()
  const [game, naming] = await Promise.all([
    found && gameNamed(env, found.gameKind, found.gameId),
    found && nameFor(env, found)
  ])
  // Read again: the site's answer can take a moment, and the press may be over or shared by then.
  const row = found && (await press())
  if (!row || !game || !naming)
    return {
      id,
      channel: false,
      posted: false,
      unconfirmed: false,
      emailed: false,
      toldGm: false,
      postGaveUp: true,
      emailGaveUp: true
    }
  const now = Math.floor(Date.now() / 1000)
  const age = now - row.createdAt
  let gaveUpPost = false
  let gaveUpEmail = false
  const errors: string[] = []

  // A campaign with no channel of its own hears it on the site alone (Jrvs, Dec 22).
  const quiet = row.gameKind === 'campaign' && !game.staging && game.channelId === null
  const alert =
    row.channelId === null && !quiet ? await alertJustUp(env, row, now - SAME_PRESS_SECONDS) : null
  let posted = row.discordMessageId !== null || alert !== null
  // A channel recorded with no message is an attempt whose outcome is unknown
  // (Discord timed out, the isolate died). It may be up, and a second alert is
  // louder than a missing one is quiet, so it is never sent again; the console
  // shows it as unconfirmed.
  let unconfirmed = !posted && row.channelId !== null
  // Nothing to say of a pause that is over, or in a campaign with nowhere to say it.
  if (!posted && !unconfirmed && (quiet || row.liftedAt !== null)) {
    gaveUpPost = true
  } else if (!posted && !unconfirmed && age > POST_WITHIN_SECONDS) {
    gaveUpPost = true
    errors.push('Discord: too late to post the alert now, so Kith.town stopped trying')
  } else if (!posted && !unconfirmed) {
    try {
      const channelId =
        game.channelId ?? (await schedulingChannel(env, game.staging, game.circleId))
      if (!channelId)
        throw new Error('this game has no Discord channel, and no scheduling channel is set')
      const guildId = await requireGuildId(env, game.circleId)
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

  let emailed = row.emailedAt !== null
  if (!emailed && age > EMAIL_WITHIN_SECONDS) {
    gaveUpEmail = true
    errors.push('Email: too late to send now, so Kith.town stopped trying')
  } else if (!emailed) {
    try {
      const to = env.STOP_SIGN_EMAIL_TO
      if (!env.EMAIL || !to)
        throw new Error('email isn’t set up yet (the EMAIL binding and STOP_SIGN_EMAIL_TO)')
      const at = await localTime(env, row.createdAt, game.circleId)
      // Claimed before the send, like the post, so two deliveries at once send one email.
      const claimed = await d
        .update(schema.stopSigns)
        .set({ emailedAt: now })
        .where(and(eq(schema.stopSigns.id, id), isNull(schema.stopSigns.emailedAt)))
        .returning({ id: schema.stopSigns.id })
      if (claimed.length > 0) {
        try {
          await env.EMAIL.send({
            from: { name: 'Kith.town', email: env.EMAIL_FROM ?? DEFAULT_FROM },
            to,
            subject: `Stop sign pressed: ${game.name}`,
            text: [
              `Someone pressed the stop sign for ${game.name} at ${at}.`,
              '',
              posted
                ? 'Kith.town posted the alert in the game’s Discord channel, without a name.'
                : unconfirmed
                  ? 'Kith.town tried to post the alert in Discord but couldn’t confirm it went up. Check the channel.'
                  : quiet
                    ? 'The campaign has no Discord channel, so the alert is on the site alone.'
                    : 'Kith.town couldn’t post the alert in Discord yet. It will keep trying for half an hour.',
              '',
              `The game: ${SITE}/games/${encodeURIComponent(row.gameId)}`
            ].join('\n')
          })
        } catch (error) {
          await d
            .update(schema.stopSigns)
            .set({ emailedAt: null })
            .where(eq(schema.stopSigns.id, id))
          throw error
        }
      }
      emailed = true
    } catch (error) {
      errors.push(`Email: ${String(error)}`)
    }
  }

  // And the GM hears it by DM, straight away, with who it was; the circle's
  // admin hears it without, where there is no GM. Best effort and once: the
  // Inbox says the same, so a failure here is noted on the row but never holds
  // the press up.
  if (age <= EMAIL_WITHIN_SECONDS) {
    try {
      const gms = await gmsOf(env, { kind: row.gameKind, id: row.gameId })
      const gm = gms.find(id => id === row.gmUserId)
      // The admin only where there is no GM at all: a DM sent because the only
      // GM pressed it would say who did.
      const to =
        gm ??
        gms.find(id => id !== row.userId) ??
        (gms.length === 0 ? await adminUser(env, game.circleId) : undefined)
      if (to && to !== row.userId) {
        const who = gm ? await presserName(env, row.userId) : 'Someone'
        await dmOnce(env, {
          to,
          circleId: game.circleId,
          targetId: `stop-sign:${id}`,
          label: 'dm',
          payload: {
            content: [
              `🛑 **${naming.xCard ? 'X Card' : 'Stop sign'}, ${escapeMarkdown(game.name)}.** ${escapeMarkdown(who)} pressed it.${gm ? ' Don’t ask why: if you’re not sure what to change, call a break and check in with them in private.' : ''}`,
              posted || unconfirmed
                ? 'The alert is up in the game’s channel.'
                : quiet
                  ? 'The campaign has no Discord channel, so the alert is on the site alone.'
                  : 'Kith.town is still trying to post the alert in the game’s channel.',
              '',
              `-# ${SITE}/games/${encodeURIComponent(row.gameId)}`
            ].join('\n'),
            components: [],
            allowed_mentions: { parse: [], roles: [] }
          }
        })
      }
    } catch (error) {
      errors.push(`DM: ${String(error)}`)
    }
  }

  await d
    .update(schema.stopSigns)
    .set({ lastError: errors.length ? errors.join('\n') : null })
    .where(eq(schema.stopSigns.id, id))
  return {
    id,
    channel: game.channelId !== null,
    posted,
    unconfirmed,
    emailed,
    toldGm: row.gmUserId !== null,
    postGaveUp: gaveUpPost,
    emailGaveUp: gaveUpEmail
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

/** Who pressed it, as the GM reads it: "Ada (@ada)". */
async function presserName(env: Env, userId: PersonId): Promise<string> {
  const user = await db(env).select().from(schema.users).where(eq(schema.users.id, userId)).get()
  if (!user) return 'Someone'
  return `${personFrom(user).name}${user.username ? ` (@${user.username})` : ''}`
}

/**
 * The job: try again, and stay on the books while anything is still missing
 * and still worth sending.
 */
export async function retryStopSign(env: Env, id: string): Promise<void> {
  const outcome = await deliverStopSign(env, id)
  const postSettled = outcome.posted || outcome.unconfirmed || outcome.postGaveUp
  const emailSettled = outcome.emailed || outcome.emailGaveUp
  if (!postSettled || !emailSettled) {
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
): Promise<Omit<GameRef, 'kind' | 'id'>> {
  const d = db(env)
  if (kind === 'campaign') {
    const row = await d.select().from(schema.campaigns).where(eq(schema.campaigns.id, id)).get()
    return {
      name: row?.name ?? id,
      staging: row?.staging === 1,
      channelId: row?.discordChannelId ?? null,
      circleId: row ? circleOf(row) : FIRST_CIRCLE_ID
    }
  }
  const row = await d.select().from(schema.games).where(eq(schema.games.id, id)).get()
  return {
    name: row?.name ?? id,
    staging: row?.staging === 1,
    channelId: null,
    circleId: row ? circleOf(row) : FIRST_CIRCLE_ID
  }
}

async function localTime(env: Env, seconds: number, circleId: string): Promise<string> {
  const timeZone = await circleZone(env, circleId)
  return new Date(seconds * 1000).toLocaleString('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short'
  })
}
