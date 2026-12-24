import type { PersonId } from '../../people.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { Context } from 'hono'
import { eq } from 'drizzle-orm'
import { circleOf } from '../../circles/index.ts'
import { claimedElsewhere } from '../../circles/discord-ids.ts'
import { isProjectable } from '../../projection/target.ts'
import { beginAfter } from '../../campaigns/begin.ts'
import { IllegalTransition, transition } from '../../campaigns/lifecycle.ts'
import { regularSessions } from '../../campaigns/regular-move.ts'
import { InvalidCampaign, updateCampaign, type CampaignInput } from '../../campaigns/write.ts'
import { campaignPage } from '../../console/campaign.ts'
import { circleZone } from '../../campaigns/clock.ts'
import { healDayOf, materialiseHorizon } from '../../campaigns/materialise.ts'
import { db, schema } from '../../db/index.ts'
import { SETTING_DEFAULTS, SETTING_KEYS, settingOr } from '../../db/settings.ts'
import type { Env } from '../../env.ts'
import { organiserSeenIn } from '../../hub/organiser-seen.ts'
import { canAct } from '../../hub/visibility.ts'
import { CURRENT_ORIGIN } from '../../http/legacy-host.ts'
import { Id, body, json, keepAliveOf, refusal, refuse, writeGuard, type V1Env } from './http.ts'
import { syncSitesAfter } from '../../site-seats.ts'
import { CampaignPlan } from './schemas.ts'
import { campaignToRun } from './table-routes.ts'
import { circleToRun } from './circle-routes.ts'
import { ADDED_TITLE_MAX, addSession, usualMinutes } from '../../sessions/add.ts'
import { placesFor, type Places } from '../../sessions/places.ts'
import type { Place } from '../../sessions/add.ts'
import { tablesToLink } from '../../site-campaigns.ts'
import { makingOn } from '../../site-making.ts'
import { MoveRefused, moveTable } from '../../circles/move.ts'

/**
 * A table's plan, settings and lifecycle (its Sessions and Settings tabs), for
 * whoever runs it (`canAct` in the campaign: its GMs and whoever runs its
 * circle), asked afresh on every read and write. Anybody else is told there is
 * no such table. The writes are the console's own functions (`updateCampaign`,
 * `transition`), so the audit log and the projection hold whoever calls.
 *
 * What reaches the circle's server, a campaign's Discord channel, role and
 * voice channel and its test flag, stays with whoever runs the circle: a GM
 * of one table must not point it at another table's channel.
 */
const STATE = z.enum(['FORMING', 'RUNNING', 'HIATUS', 'CONCLUDED'])
const WIRING = ['discordChannelId', 'discordRoleId', 'discordVoiceChannelId', 'staging'] as const
export const SNOWFLAKE = z.string().regex(/^\d{15,21}$/, 'a Discord id')
const count = (description: string) =>
  z.number().int().min(0).max(1000).nullable().optional().openapi({ description })

const CampaignEdit = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    kind: z.enum(['run', 'play', 'tracked']).optional(),
    gameId: z
      .string()
      .min(1)
      .max(80)
      .nullable()
      .optional()
      .openapi({ description: 'One of its circle’s games, or null.' }),
    recurrenceAnchor: z
      .number()
      .int()
      .nullable()
      .optional()
      .openapi({ description: 'Unix seconds; set with intervalWeeks, or both null.' }),
    intervalWeeks: z.number().int().min(1).max(52).nullable().optional(),
    sessionsMade: z.enum(['move', 'move-after-next', 'leave']).optional().openapi({
      description:
        'With a new regular day: whether the regular sessions still to come move to it, all but the next one do, or none does. Left out, they stay, and the new day starts after the last of them.'
    }),
    durationMinutes: z
      .number()
      .int()
      .min(15)
      .max(24 * 60)
      .nullable()
      .optional()
      .openapi({
        description:
          'How long a regular session runs; null for its game’s usual length. Regular sessions still to come follow, unless the start changes too.'
      }),
    timezone: z.string().max(80).nullable().optional().openapi({
      description:
        'Its own IANA zone; null for its circle’s. Its sessions and reminders keep it; its next session stays when it is.'
    }),
    quorum: count('Players it needs to run; null for the roster rule.'),
    capacity: count('Most players it seats; null for no limit.'),
    maxSessions: z.number().int().min(1).max(1000).nullable().optional(),
    firstSessionNumber: z.number().int().min(0).max(10000).optional(),
    autoResolvePolls: z.boolean().optional(),
    dayOfHour: z
      .number()
      .int()
      .min(0)
      .max(23)
      .nullable()
      .optional()
      .openapi({ description: 'The day-of reminder’s hour; null for its circle’s.' }),
    playerDms: z.boolean().optional().openapi({
      description:
        'DM its players the day-of reminder, a date poll and a recap, as well as the channel.'
    }),
    acceptingSignups: z.boolean().optional().openapi({
      description: 'Whether people may ask to join from its page. An invite link works either way.'
    }),
    locationType: z.enum(['external', 'voice']).optional(),
    usualPlace: z.string().trim().max(100).nullable().optional().openapi({
      description:
        'Where its sessions meet, in words. Those still to come that name no place of their own follow.'
    }),
    colour: z.number().int().min(0).max(0xffffff).nullable().optional(),
    discordChannelId: SNOWFLAKE.nullable()
      .optional()
      .openapi({ description: 'Only whoever runs its circle.' }),
    discordRoleId: SNOWFLAKE.nullable()
      .optional()
      .openapi({ description: 'Only whoever runs its circle.' }),
    discordVoiceChannelId: SNOWFLAKE.nullable()
      .optional()
      .openapi({ description: 'Only whoever runs its circle.' }),
    staging: z.boolean().optional().openapi({
      description: 'Only whoever runs its circle, and only before it has sessions or polls.'
    })
  })
  .strict()

const MOVING = { move: 'all', 'move-after-next': 'rest', leave: 'none' } as const

const planRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/plan',
  summary: 'A campaign’s plan, for whoever runs it: its state, settings and what is coming up',
  request: { params: Id },
  responses: {
    200: json(CampaignPlan, 'Its plan'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a campaign you run')
  }
})

const editRoute = createRoute({
  method: 'patch',
  path: '/campaigns/{id}',
  middleware: [writeGuard] as const,
  summary: 'Change a campaign’s settings: the fields sent change, the rest stay',
  request: { params: Id, ...body(CampaignEdit) },
  responses: {
    200: json(CampaignPlan, 'Its plan, changed'),
    400: refusal('Not a setting Kith.town keeps, or not one that fits'),
    401: refusal('Not signed in'),
    403: refusal(
      'Not sent from Kith.town, or a Discord setting only whoever runs its circle may change'
    ),
    404: refusal('Not a campaign you run'),
    415: refusal('Not JSON')
  }
})

const transitionRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/transition',
  middleware: [writeGuard] as const,
  summary: 'Move a campaign along its life: rest it, bring it back or conclude it',
  description:
    'A forming campaign starts by itself with its first regular session (a regular time, or a numbered session), which puts everybody signed up to it on its roster.',
  request: { params: Id, ...body(z.object({ to: STATE }).strict()) },
  responses: {
    200: json(
      z.object({ changed: z.boolean(), membersAdded: z.number().int(), plan: CampaignPlan }),
      'Where it is now, and whether that moved it'
    ),
    400: refusal('Not a state'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a campaign you run'),
    409: refusal('It can’t go there from where it is'),
    415: refusal('Not JSON')
  }
})

const moveRoute = createRoute({
  method: 'put',
  path: '/campaigns/{id}/circle',
  middleware: [writeGuard] as const,
  summary:
    'Move a campaign to another circle you run: out of one with a Discord server, only before anybody signs up and before it has sessions or a poll',
  description:
    'Its Discord channel, role, voice channel and game are the old circle’s, so they are cleared; pick the new circle’s own. Out of a circle with no server it goes with its players, sessions and polls.',
  request: {
    params: Id,
    ...body(z.object({ circleId: z.string().min(1).max(80) }).strict())
  },
  responses: {
    200: json(CampaignPlan, 'Its plan, in its new circle'),
    400: refusal('Not a circle id'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town, or you run the campaign but not its circle'),
    404: refusal('Not a campaign you run, or not a circle you run'),
    409: refusal(
      'Its old circle has a server, and somebody has signed up or it has sessions or a poll'
    ),
    415: refusal('Not JSON')
  }
})

const placesRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/places',
  summary:
    'The voice channels a session of a campaign you run may meet in, and the one that goes with it; kith.town only',
  request: { params: Id },
  responses: {
    200: json(
      z
        .object({
          channels: z.array(z.object({ id: z.string(), name: z.string() })),
          suggested: z.string().nullable().openapi({
            description: 'Its own voice channel, or the one that goes with its Discord role.'
          })
        })
        .openapi('SessionPlaces'),
      'The channels; none without a Discord server'
    ),
    401: refusal('Not signed in'),
    404: refusal('Not a campaign you run')
  }
})

const addRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/sessions',
  middleware: [writeGuard] as const,
  summary:
    'Add one session to a campaign you run: a Session 0 (as many as it takes), a special, an irregular evening',
  description:
    'Beside its regular ones, or instead of them. A named session takes no number; an unnamed one is the next number, in a campaign with no cadence only.',
  request: {
    params: Id,
    ...body(
      z
        .object({
          startsAt: z.number().int().openapi({ description: 'Unix seconds, within a year.' }),
          durationMinutes: z
            .number()
            .int()
            .min(15)
            .max(24 * 60)
            .optional()
            .openapi({ description: 'Its game’s usual length when left out, or four hours.' }),
          title: z.string().trim().max(ADDED_TITLE_MAX).optional().openapi({
            description:
              'What it is called, such as "Session 0". Needed in a campaign with a cadence.'
          }),
          location: z.string().trim().max(100).optional().openapi({
            description: 'Somewhere other than the campaign’s usual place, in words.'
          }),
          voiceChannelId: SNOWFLAKE.optional().openapi({
            description:
              'A voice channel of its own, one of the campaign’s `places`; kith.town only. Not with `location`.'
          })
        })
        .strict()
    )
  },
  responses: {
    201: json(z.object({ id: z.string() }), 'Added'),
    400: refusal('Not a time to come within a year, or it needs a name'),
    401: refusal('Not signed in'),
    403: refusal('Not sent from Kith.town'),
    404: refusal('Not a campaign you run'),
    409: refusal('The campaign isn’t running, or has a session at that time already'),
    415: refusal('Not JSON')
  }
})

const NOT_ADDED = {
  'not-running': [
    'conflict',
    'A campaign that is paused or has ended takes no sessions. Bring it back first.'
  ],
  taken: ['conflict', 'It already has a session at that time.'],
  past: ['invalid', 'That time has already gone by.'],
  'too-far': ['invalid', 'That’s more than a year away.'],
  'needs-name': [
    'invalid',
    'Give it a name. A campaign with a regular time numbers its regular sessions itself.'
  ]
} as const

const NOT_YOURS = 'You don’t run this campaign, or it’s gone.'

/** Whether somebody runs the campaign's whole circle, not only this table, asked afresh for a write. A Discord failure is "no". */
function runsCircle(env: Env, userId: PersonId, circleId: string): Promise<boolean> {
  return canAct(env, userId, { circleId }).catch((error: unknown) => {
    console.error('campaign plan: canAct on the circle failed', circleId, error)
    return false
  })
}

/** Where a request says a session meets, or why it can't. A voice channel is one of the campaign's `places`, and only for kith.town itself. */
export async function placeAsked(
  c: Context<V1Env>,
  campaign: typeof schema.campaigns.$inferSelect,
  userId: PersonId,
  {
    location,
    voiceChannelId
  }: { location?: string | undefined; voiceChannelId?: string | undefined }
): Promise<Place | string> {
  if (!voiceChannelId) return { location }
  if (location) return 'It meets in a voice channel or somewhere else.'
  const { channels }: Pick<Places, 'channels'> =
    c.get('via') === 'site'
      ? await placesFor(c.env, campaign, await runsCircle(c.env, userId, circleOf(campaign)))
      : { channels: [] }
  const voiceChannel = channels.find(channel => channel.id === voiceChannelId)
  return voiceChannel
    ? { voiceChannel }
    : 'Kith.town can’t find that voice channel for this campaign.'
}

/** The plan, read afresh, as `CampaignPlan` says it, so a wider row can't leak a field. */
export async function planOf(
  env: Env,
  campaignId: string,
  userId: PersonId
): Promise<CampaignPlan | undefined> {
  const campaign = await db(env)
    .select()
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
  const page = await campaignPage(env, campaignId, new Date())
  if (!campaign || !page) return undefined
  const circleId = circleOf(campaign)
  const now = Math.floor(Date.now() / 1000)
  const { made, others, off, highest, byHand } = await regularSessions(env, campaignId, now)
  const played = others.filter(one => one.startsAt <= now).sort((a, b) => b.startsAt - a.startsAt)
  const isBefore = (one: { number: number }) => one.number < (made[0]?.number ?? 0)
  const games = await db(env)
    .select({ id: schema.games.id, name: schema.games.name, circleId: schema.games.circleId })
    .from(schema.games)
    .all()
  return CampaignPlan.parse({
    ...page,
    circleId,
    usualMinutes: await usualMinutes(env, campaign),
    // Of those played, only the last one says how soon the next can be: and, played out of turn, the last numbered before it.
    regular: {
      made,
      others: [
        ...new Set([...played.slice(0, 1), ...played.filter(isBefore).slice(0, 1)]),
        ...others.filter(one => one.startsAt > now)
      ],
      off,
      highest,
      byHand
    },
    timezone: campaign.timezone,
    circleTimezone: await circleZone(env, circleId),
    autoResolvePolls: campaign.autoResolvePolls === 1,
    dayOfHour: campaign.dayOfHour,
    circleDayOfHour: await settingOr<number>(
      env,
      SETTING_KEYS.dayOfHour,
      SETTING_DEFAULTS[SETTING_KEYS.dayOfHour],
      circleId
    ),
    playerDms: campaign.playerDms === 1,
    acceptingSignups: campaign.acceptingSignups === 1,
    publicFeed:
      campaign.visibility === 'public' && campaign.staging === 0
        ? `${CURRENT_ORIGIN}/ics/table/${campaign.id}.ics`
        : null,
    locationType: campaign.locationType,
    usualPlace: campaign.usualPlace,
    colour: campaign.colour,
    discordChannelId: campaign.discordChannelId,
    discordRoleId: campaign.discordRoleId,
    discordVoiceChannelId: campaign.discordVoiceChannelId,
    makingOn: await makingOn(env, campaign.id),
    canMakeOn: (await tablesToLink(env, userId, campaign.id)).length > 0,
    // What the form shows is the site's flag; the write asks afresh (`runsCircle`).
    runsCircle: await organiserSeenIn(env, userId, circleId),
    games: games
      .filter(g => circleOf(g) === circleId)
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name))
  })
}

function plan(c: Context<V1Env>, found: CampaignPlan | undefined) {
  return found ? c.json(found, 200) : refuse(c, 'not_found', NOT_YOURS)
}

/** Whoever joined its roster just now is at its linked game sites' campaigns too, at once. */
function seatOnSites(c: Context<V1Env>, campaignId: string, joined: string[]) {
  const keepAlive = keepAliveOf(c)
  if (keepAlive) for (const player of joined) syncSitesAfter(c.env, campaignId, player, keepAlive)
}

/** Starts it, if what was just done gave it its first regular session (`beginAfter`). */
async function begin(c: Context<V1Env>, campaignId: string, actor: PersonId) {
  const begun = await beginAfter(c.env, campaignId, actor)
  if (begun) seatOnSites(c, campaignId, begun.joined)
}

export function campaignRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(planRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    return plan(c, await planOf(c.env, campaign.id, userId))
  })

  v1.openapi(editRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    const edit = c.req.valid('json')
    const circleId = circleOf(campaign)
    if (
      WIRING.some(key => edit[key] !== undefined) &&
      !(await runsCircle(c.env, userId, circleId))
    ) {
      return refuse(
        c,
        'forbidden',
        'Only whoever runs its circle can change its Discord channels, its role or whether it is a test.'
      )
    }
    // An explicit null unlinks the game: there is then none to agree with.
    const gameId = edit.gameId !== undefined ? edit.gameId : campaign.gameId
    if (gameId && (edit.gameId || edit.staging !== undefined)) {
      const game = await db(c.env)
        .select({ circleId: schema.games.circleId, staging: schema.games.staging })
        .from(schema.games)
        .where(eq(schema.games.id, gameId))
        .get()
      if (edit.gameId && (!game || circleOf(game) !== circleId))
        return refuse(c, 'invalid', 'That isn’t one of its circle’s games.')
      // A test game is played at test tables, and only there: either way round, its posts would land in the wrong channel.
      const testTable = edit.staging ?? campaign.staging === 1
      if (game && (game.staging === 1) !== testTable) {
        return refuse(
          c,
          'invalid',
          testTable
            ? 'A test campaign plays a test game.'
            : 'A test game is played only in a test campaign.'
        )
      }
    }
    // A table's channels and role are its own circle's, never another circle's. Only the ids this edit changes are asked.
    const newIds = (['discordChannelId', 'discordRoleId', 'discordVoiceChannelId'] as const)
      .filter(key => edit[key] !== undefined && edit[key] !== campaign[key])
      .map(key => edit[key])
    if (await claimedElsewhere(c.env, circleId, newIds)) {
      return refuse(
        c,
        'invalid',
        'That channel or role is another circle’s. Pick one in this circle’s own server.'
      )
    }
    try {
      const { sessionsMade = 'leave', ...input } = edit
      await updateCampaign(
        c.env,
        campaign.id,
        input as Partial<CampaignInput>,
        userId,
        MOVING[sessionsMade]
      )
    } catch (error) {
      if (error instanceof InvalidCampaign) return refuse(c, 'invalid', error.message)
      throw error
    }
    // Its first regular time starts it, and its signups are its players.
    await begin(c, campaign.id, userId)
    // A new reminder hour, or time zone, moves every reminder not yet sent, now rather than on the next tick.
    // Only a table whose sessions go out has day-of reminders to move.
    if (
      (['dayOfHour', 'timezone'] as const).some(
        key => edit[key] !== undefined && edit[key] !== campaign[key]
      ) &&
      isProjectable({ campaign })
    )
      await healDayOf(c.env, campaign.id, new Date(), circleId)
    return plan(c, await planOf(c.env, campaign.id, userId))
  })

  v1.openapi(moveRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    // Out of one circle and into another: whoever runs both, never a table's GM alone.
    if (!(await runsCircle(c.env, userId, circleOf(campaign))))
      return refuse(c, 'forbidden', 'Only whoever runs its circle can move it to another.')
    const to = await circleToRun(c.env, c.req.valid('json').circleId, userId)
    if (!to)
      return refuse(c, 'not_found', 'You don’t run the circle you’re moving it to, or it’s gone.')
    try {
      await moveTable(c.env, campaign.id, to, userId)
    } catch (error) {
      if (error instanceof MoveRefused) return refuse(c, 'conflict', error.message)
      throw error
    }
    return plan(c, await planOf(c.env, campaign.id, userId))
  })

  v1.openapi(placesRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const campaign =
      c.get('via') === 'site'
        ? await campaignToRun(c.env, c.req.valid('param').id, userId)
        : undefined
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    const places = await placesFor(
      c.env,
      campaign,
      await runsCircle(c.env, userId, circleOf(campaign))
    )
    return c.json(
      { ...places, channels: places.channels.map(({ id, name }) => ({ id, name })) },
      200
    )
  })

  v1.openapi(addRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    const { voiceChannelId, ...input } = c.req.valid('json')
    const place = await placeAsked(c, campaign, userId, {
      voiceChannelId,
      location: input.location
    })
    if (typeof place === 'string') return refuse(c, 'invalid', place)
    const added = await addSession(c.env, campaign, { ...input, ...place }, userId)
    if (added.ok) {
      // So does a first session that counts as a number.
      await begin(c, campaign.id, userId)
      return c.json({ id: added.sessionId }, 201)
    }
    const [code, message] = NOT_ADDED[added.why]
    return refuse(c, code, message)
  })

  v1.openapi(transitionRoute, async c => {
    const userId = c.get('userId')!
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', NOT_YOURS)
    try {
      const moved = await transition(c.env, campaign.id, c.req.valid('json').to, userId)
      seatOnSites(c, campaign.id, moved.joined)
      // Its sessions now, rather than on the hour: whoever brought it back is looking for them.
      if (moved.changed && moved.to === 'RUNNING')
        // It has started whatever happens here: the hourly clock makes them if this can't.
        await materialiseHorizon(c.env, new Date(), campaign.id).catch((error: unknown) =>
          console.error('making the sessions of a campaign brought back', campaign.id, error)
        )
      const now = await planOf(c.env, campaign.id, userId)
      if (!now) return refuse(c, 'not_found', NOT_YOURS)
      return c.json({ changed: moved.changed, membersAdded: moved.membersAdded, plan: now }, 200)
    } catch (error) {
      if (error instanceof IllegalTransition)
        return refuse(
          c,
          'conflict',
          'The campaign’s status changed since you opened this page. Reload it, then try again.'
        )
      throw error
    }
  })
}
