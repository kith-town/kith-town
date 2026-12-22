import type { PersonId } from '../people.ts'
import { ORIGIN } from '../origins.ts'
import { and, asc, desc, eq, gt, isNull } from 'drizzle-orm'
import { stopSignContent } from '@kithtown/bot/stop-sign'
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
import { adminUser, dmOnce, runnerOf } from '../discord/admin-dm.ts'
import { catalog } from './catalog.ts'
import { listingFor } from './listings.ts'
import { personFrom } from './people.ts'
import type { Viewer } from './visibility.ts'

/**
 * Two things every game's home base has for the people on it: a stop sign and
 * a suggestion box.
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
/** Two presses this close together are one press: a double tap, or a second try while the first was sending. */
const SAME_PRESS_SECONDS = 120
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
  userId: PersonId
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
        gt(schema.stopSigns.createdAt, now - SAME_PRESS_SECONDS)
      )
    )
    .orderBy(desc(schema.stopSigns.createdAt))
    .get()
  if (recent) return deliverStopSign(env, recent.id)

  const id = crypto.randomUUID()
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
    ])
  ])
  return deliverStopSign(env, id)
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
  const row = await d.select().from(schema.stopSigns).where(eq(schema.stopSigns.id, id)).get()
  if (!row)
    return {
      id,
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
  const game = await gameNamed(env, row.gameKind, row.gameId)
  const errors: string[] = []

  let posted = row.discordMessageId !== null
  // A channel recorded with no message is an attempt whose outcome is unknown
  // (Discord timed out, the isolate died). It may be up, and a second alert is
  // louder than a missing one is quiet, so it is never sent again; the console
  // shows it as unconfirmed.
  let unconfirmed = !posted && row.channelId !== null
  if (!posted && !unconfirmed && age > POST_WITHIN_SECONDS) {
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
        .set({ channelId })
        .where(and(eq(schema.stopSigns.id, id), isNull(schema.stopSigns.channelId)))
        .returning({ id: schema.stopSigns.id })
      if (claimed.length === 0) {
        unconfirmed = true
      } else {
        try {
          const message = await throughGovernor(env, guildId, () =>
            postMessage(env, channelId, alertPayload(game.name))
          )
          await d
            .update(schema.stopSigns)
            .set({ discordMessageId: message.id })
            .where(eq(schema.stopSigns.id, id))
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
              `🛑 **Stop sign, ${escapeMarkdown(game.name)}.** ${escapeMarkdown(who)} pressed it.`,
              posted || unconfirmed
                ? 'The alert is up in the game’s channel.'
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
    posted,
    unconfirmed,
    emailed,
    toldGm: row.gmUserId !== null,
    postGaveUp: gaveUpPost,
    emailGaveUp: gaveUpEmail
  }
}

/**
 * The alert itself: the family's stop-sign words (`@kithtown/bot`), naming the
 * game and nothing about who or why. The table never learns who pressed it
 * (Jrvs, 2026-12-15); only the campaign's GM does, in the DM and their Inbox.
 */
export function alertPayload(game: string) {
  return {
    content: stopSignContent(game),
    allowed_mentions: { parse: [], roles: [] }
  }
}

/** A campaign's GMs who can be told: accounts on, no bots, first to join first. A board game has none. */
export async function gmsOf(env: Env, game: Pick<GameRef, 'kind' | 'id'>): Promise<PersonId[]> {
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
async function gameNamed(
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

// ---------------------------------------------------------------------------
// The suggestion box
// ---------------------------------------------------------------------------

export const SUGGESTION_MAX = 2000

/**
 * Leave a suggestion. Anonymous means the row has no author and keeps only the
 * day, and nothing else written here or anywhere names them.
 */
export async function leaveSuggestion(
  env: Env,
  game: GameRef,
  userId: PersonId,
  body: string,
  anonymous: boolean
): Promise<{ id: string }> {
  const now = Math.floor(Date.now() / 1000)
  const id = crypto.randomUUID()
  const d = db(env)
  await d.batch([
    d.insert(schema.suggestions).values({
      id,
      gameKind: game.kind,
      gameId: game.id,
      authorUserId: anonymous ? null : userId,
      body,
      createdAt: anonymous ? now - (now % 86_400) : now
    }),
    // The GM hears about it by DM, on the next drain.
    rearmStatement(d, [
      {
        id: `${SUGGESTION_JOB}:${id}`,
        kind: SUGGESTION_JOB,
        payload: { suggestionId: id },
        runAt: now
      }
    ])
  ])
  return { id }
}

export const SUGGESTION_JOB = 'suggestion.notify'

/**
 * Tell whoever runs the game about a new suggestion, by DM: the campaign's GM,
 * or Kith's admin for a board game. Anonymous stays anonymous. Nobody to tell,
 * or DMs closed, leaves it in the console's suggestion box, where it always is.
 */
export async function notifySuggestion(env: Env, id: string): Promise<void> {
  const row = await db(env)
    .select()
    .from(schema.suggestions)
    .where(eq(schema.suggestions.id, id))
    .get()
  if (!row) return
  const { name, circleId } = await gameNamed(env, row.gameKind, row.gameId)
  const to =
    (row.gameKind === 'campaign' ? await runnerOf(env, { campaignId: row.gameId }) : undefined) ??
    (await adminUser(env, circleId))
  if (!to) return
  const author = row.authorUserId
    ? await db(env).select().from(schema.users).where(eq(schema.users.id, row.authorUserId)).get()
    : undefined
  const from = author
    ? escapeMarkdown(author.globalName ?? author.username ?? 'Somebody')
    : 'Somebody, anonymously,'
  const quoted = row.body
    .split('\n')
    .map(line => `> ${escapeMarkdown(line)}`)
    .join('\n')
  await dmOnce(env, {
    to,
    circleId,
    targetId: `suggestion:${id}`,
    label: 'dm',
    payload: {
      content: [
        `**Suggestion box, ${escapeMarkdown(name)}.** ${from} left this:`,
        quoted,
        '',
        `-# All of them: ${SITE}/inbox`
      ]
        .join('\n')
        .slice(0, 2000),
      components: [],
      allowed_mentions: { parse: [], roles: [] }
    }
  })
}

// ---------------------------------------------------------------------------
// Marking a suggestion read
// ---------------------------------------------------------------------------

/**
 * Mark a suggestion read, or new again. Logged as the organiser who did it,
 * and as the suggestion's id alone: never anything about who wrote it.
 */
export async function markSuggestion(
  env: Env,
  id: string,
  read: boolean,
  actorId: PersonId
): Promise<boolean> {
  const d = db(env)
  const found = await d
    .select({ id: schema.suggestions.id })
    .from(schema.suggestions)
    .where(eq(schema.suggestions.id, id))
    .get()
  if (!found) return false
  await d.batch([
    d
      .update(schema.suggestions)
      .set({ readAt: read ? Math.floor(Date.now() / 1000) : null })
      .where(eq(schema.suggestions.id, id)),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actorId,
      action: read ? 'suggestion.read' : 'suggestion.unread',
      targetType: 'suggestion',
      targetId: id,
      detail: {}
    })
  ])
  return true
}
