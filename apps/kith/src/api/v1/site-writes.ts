import type { PersonId } from '../../people.ts'
import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { eq } from 'drizzle-orm'
import type { Context } from 'hono'
import { HOME_CIRCLE, circleOf, circleOfCampaign } from '../../circles/index.ts'
import { db, schema } from '../../db/index.ts'
import { InvalidCharacter, characterFrom, putOwnCharacter } from '../../hub/characters.ts'
import { addClaim, normaliseUsername } from '../../hub/interest-claims.ts'
import { listingFor } from '../../hub/listings.ts'
import { type GameRef, gameFor, gameNamed, pressStopSign } from '../../hub/safety.ts'
import { hasPressUp, holdsRole } from '../../hub/role-holder.ts'
import { gmsOf, isIn, liftStopSign, oweSites, stopNow, tellSites } from '../../hub/stop-now.ts'
import { SUGGESTION_MAX, leaveSuggestion } from '../../hub/suggestions.ts'
import { ANONYMOUS } from '../../hub/visibility.ts'
import { track } from '../../obs/funnel.ts'
import { viewTarget } from '../../obs/view-target.ts'
import { countView } from '../../obs/views.ts'
import { FEEDBACK_REFUSAL, feedback, feedbackKind, publicPage } from '../../feedback.ts'
import { SESSION_TITLE_MAX, nameSession } from '../../sessions/title.ts'
import {
  Id,
  body,
  json,
  keepAliveOf,
  originGuard,
  refusal,
  refuse,
  refused,
  writeGuard,
  type V1Env
} from './http.ts'
import { SITE_IDS } from '../../sites.ts'
import { Listing, orNull } from './schemas.ts'
import { freshViewerIn, viewerIn } from './viewer.ts'
import { NOT_ACCEPTING, actorOf, signUp } from './writes.ts'

/**
 * kith.town's own writes under `/v1` (p10/6): the rest of what the site's
 * pages send, beside the player writes in `routes.ts`. The viewer is the home
 * circle's, as on the site's reads (`site.ts`).
 */

const Slug = z.object({ slug: z.string().min(1).max(80) })
const Ok = z.object({ ok: z.literal(true) })
const Signed = {
  401: refusal('Not signed in'),
  403: refusal('Not from this origin'),
  415: refusal('Not JSON')
}

const signupRoute = createRoute({
  method: 'put',
  path: '/campaigns/{id}/signup',
  middleware: [writeGuard] as const,
  summary:
    'Ask to join a campaign accepting sign-ups (seat or waitlist: its GM answers), say you’re Interested, or give any of it back',
  request: {
    params: Id,
    ...body(z.object({ action: z.enum(['seat', 'waitlist', 'interested', 'out']) }))
  },
  responses: {
    200: json(
      z.object({
        outcome: z.enum([
          'seated',
          'waitlisted',
          'interested',
          'asked',
          'unchanged',
          'withdrawn',
          'not-claimed'
        ]),
        listing: orNull(Listing)
      }),
      'What happened, and the listing now'
    ),
    400: refusal('A malformed request'),
    ...Signed,
    404: refusal('Not one you can see'),
    409: refusal('It isn’t accepting sign-ups, is full, or its GM said not this time')
  }
})

const interestRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/interest',
  middleware: [originGuard] as const,
  summary:
    'Interested by typed Discord username, for somebody who could not sign in; public listings only',
  request: { params: Id, ...body(z.object({ username: z.unknown().optional() })) },
  responses: {
    200: json(z.object({ ok: z.literal(true), username: z.string() }), 'Noted, unconfirmed'),
    400: refusal('Not a Discord username'),
    403: refusal('Not from this origin'),
    404: refusal('Not a public listing'),
    409: refusal('It isn’t accepting sign-ups'),
    415: refusal('Not JSON'),
    429: refusal('Kith.town is not taking names for this right now')
  }
})

const titleRoute = createRoute({
  method: 'put',
  path: '/sessions/{id}/title',
  middleware: [writeGuard] as const,
  summary:
    'Name an episode after it was played, or clear its name with null or an empty one; its GM or the circle’s GM',
  request: { params: Id, ...body(z.object({ title: z.string().nullable() })) },
  responses: {
    200: json(Ok, 'Named'),
    400: refusal('Too long'),
    401: refusal('Not signed in'),
    403: refusal('Not its GM or the circle’s GM, or not from this origin'),
    415: refusal('Not JSON'),
    404: refusal('No such session'),
    409: refusal('Not played yet')
  }
})

const PressId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/)
const StopNow = z.object({
  at: z.number().int(),
  mine: z.boolean(),
  presses: z.array(PressId).openapi({
    description: 'The presses that are up, for `/stop/lift`: one made since stays up.'
  }),
  mayLift: z
    .boolean()
    .openapi({ description: 'Yours to take down: the GM’s, or its one presser’s.' }),
  by: z.string().optional().openapi({ description: 'Who pressed it. For the campaign’s GM alone.' })
})

const stopRoute = createRoute({
  method: 'post',
  path: '/homes/{slug}/stop',
  middleware: [writeGuard] as const,
  summary:
    'The stop sign: up on every site the campaign is on, an alert in its Discord that never names you, and word to the campaign’s GM alone that it was you',
  request: {
    params: Slug,
    ...body(
      z.object({
        id: PressId.optional().openapi({ description: 'The caller’s own id for the press.' })
      })
    )
  },
  responses: {
    200: json(
      z.object({
        id: z.string(),
        channel: z
          .boolean()
          .openapi({ description: 'The campaign has a Discord channel of its own.' }),
        posted: z.boolean(),
        unconfirmed: z.boolean(),
        emailed: z.boolean().openapi({ description: 'The GM was emailed.' }),
        gmReached: z.boolean().openapi({
          description: 'The GM was emailed or DMed. It is in their Inbox whatever this says.'
        }),
        toldGm: z
          .boolean()
          .openapi({ description: 'The campaign had a GM to tell who pressed it' }),
        postGaveUp: z.boolean(),
        emailGaveUp: z.boolean()
      }),
      'Where the alert got to'
    ),
    400: refusal('A malformed request'),
    ...Signed,
    404: refusal('Not one you can see'),
    429: refusal('Discord didn’t say whether you have the campaign’s role')
  }
})

const stopNowRoute = createRoute({
  method: 'get',
  path: '/homes/{slug}/stop',
  summary: 'The stop sign while it is up, or null. Who pressed it is told to the GM alone',
  request: { params: Slug },
  responses: {
    200: json(
      z.object({
        name: z.string().openapi({ description: 'The game’s name.' }),
        tellsGm: z
          .boolean()
          .openapi({ description: 'It has a GM, not you, who would be told it was you.' }),
        stop: orNull(StopNow)
      }),
      'As it is now'
    ),
    401: refusal('Not signed in'),
    404: refusal('Not one you can see'),
    429: refusal('Discord didn’t say whether you have the campaign’s role')
  }
})

const liftRoute = createRoute({
  method: 'post',
  path: '/homes/{slug}/stop/lift',
  middleware: [writeGuard] as const,
  summary: 'Take the stop sign down on every site: the GM, or the one person who pressed it',
  request: {
    params: Slug,
    ...body(
      z.object({
        ids: z
          .array(PressId)
          .max(1000)
          .optional()
          .openapi({ description: 'Only these presses: one made since stays up.' })
      })
    )
  },
  responses: {
    200: json(Ok, 'Down'),
    400: refusal('A malformed request'),
    ...Signed,
    404: refusal('Not one you can see'),
    429: refusal('Discord didn’t say whether you have the campaign’s role')
  }
})

const suggestionRoute = createRoute({
  method: 'post',
  path: '/homes/{slug}/suggestions',
  middleware: [writeGuard] as const,
  summary: 'The suggestion box: words for the GM, named or not; nothing goes to Discord',
  request: {
    params: Slug,
    ...body(z.object({ body: z.unknown().optional(), anonymous: z.unknown().optional() }))
  },
  responses: {
    200: json(Ok, 'Left'),
    400: refusal('Empty or too long'),
    ...Signed,
    404: refusal('Not one you can see')
  }
})

const feedbackRoute = createRoute({
  method: 'post',
  path: '/feedback',
  middleware: [writeGuard] as const,
  summary:
    'Suggest or report: { kind: suggestion | report, text, page? }, filed within the hour as a public GitHub issue with no name on it; five a day',
  request: {
    ...body(
      z.object({
        kind: z.unknown().optional(),
        text: z.unknown().optional(),
        page: z.unknown().optional()
      })
    )
  },
  responses: {
    200: json(Ok, 'Taken; filed within the hour'),
    400: refusal('Too short or too long'),
    401: refusal('Not signed in'),
    403: refusal('Not from this origin'),
    415: refusal('Not JSON'),
    429: refusal('Five today already')
  }
})

const characterRoute = createRoute({
  method: 'put',
  path: '/homes/{slug}/character',
  middleware: [writeGuard] as const,
  summary: 'Your own character on a campaign you play in, or are signed up to while it forms',
  request: {
    params: Slug,
    ...body(
      // Loose on purpose: characterFrom says what is wrong in the site's words.
      z
        .object({
          name: z.unknown().optional(),
          sheetUrl: z.unknown().optional()
        })
        .openapi({
          description:
            'name (text, or null to take the character off: from a game site, only one of its own), sheetUrl (https, optional)'
        })
    )
  },
  responses: {
    200: json(Ok, 'Saved'),
    400: refusal('Not a character'),
    401: refusal('Not signed in'),
    403: refusal('Not a player there, or not from this origin'),
    404: refusal('Not one you can see'),
    415: refusal('Not JSON')
  }
})

const viewRoute = createRoute({
  method: 'post',
  path: '/views',
  summary:
    'One public page opened, for the visit counts: { page: front | game, id? }. Always 204; only this origin’s own requests count',
  responses: { 204: { description: 'Counted, or not' } }
})

/**
 * A writer's viewer in the circle of the home base at `slug` (a campaign's,
 * else a board game's), asked afresh. The stop sign takes the cached answer:
 * it is a safety tool, so a Discord outage must not hide a game from the
 * organiser pressing it, and pressing it grants nothing.
 */
async function writerAt(
  env: V1Env['Bindings'],
  userId: PersonId,
  slug: string,
  ask: 'fresh' | 'cached' = 'fresh'
) {
  const d = db(env)
  const campaign = await d
    .select({ circleId: schema.campaigns.circleId })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, slug))
    .get()
  const game = campaign
    ? undefined
    : await d
        .select({ circleId: schema.games.circleId })
        .from(schema.games)
        .where(eq(schema.games.id, slug))
        .get()
  const row = campaign ?? game
  const circleId = row ? circleOf(row) : HOME_CIRCLE
  return ask === 'fresh' ? freshViewerIn(env, userId, circleId) : viewerIn(env, userId, circleId)
}

export function siteWrites(v1: OpenAPIHono<V1Env>): void {
  // Reads (`/views`) use the site's home-circle viewer; a write asks afresh, in the row's own circle.
  const viewer = (env: V1Env['Bindings'], userId: PersonId | undefined) =>
    viewerIn(env, userId, HOME_CIRCLE)

  v1.openapi(signupRoute, async c => {
    const actor = await actorOf(c.env, c.get('userId')!)
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const { id } = c.req.valid('param')
    const writer = await freshViewerIn(c.env, actor.person, await circleOfCampaign(c.env, id))
    const outcome = await signUp(c.env, id, actor, c.req.valid('json').action, writer)
    if ('refused' in outcome) return refused(c, outcome)
    return c.json(
      {
        outcome: outcome.outcome,
        listing: outcome.listing ? Listing.parse(outcome.listing) : null
      },
      200
    )
  })

  v1.openapi(interestRoute, async c => {
    const { id } = c.req.valid('param')
    const listing = await listingFor(c.env, 'campaign', id, ANONYMOUS)
    if (!listing)
      return refuse(c, 'not_found', 'Kith.town has no listing here, or it is not public.')
    if (!listing.open) return refuse(c, 'conflict', NOT_ACCEPTING)
    const username = normaliseUsername(c.req.valid('json').username)
    if (!username) {
      return refuse(
        c,
        'invalid',
        'That doesn’t look like a Discord username. It’s the name under your display name, like jarvis_42.'
      )
    }
    const outcome = await addClaim(c.env, 'campaign_forming', id, username)
    if (outcome === 'full' || outcome === 'busy') {
      // Logged, not written: anybody can ask, and this is the path that stops them writing.
      await track(c.env, 'claim.refused', {
        target: `campaign:${id}`,
        detail: outcome,
        persist: false
      })
      return refuse(
        c,
        'rate_limited',
        'Kith.town can’t take a name for this right now. Sign in instead.'
      )
    }
    return c.json({ ok: true as const, username }, 200)
  })

  v1.openapi(titleRoute, async c => {
    const actor = await actorOf(c.env, c.get('userId')!)
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    // The organiser check inside is fresh, not the site's cached flag.
    switch (
      await nameSession(c.env, c.req.valid('param').id, c.req.valid('json').title, actor.person)
    ) {
      case 'named':
        return c.json({ ok: true as const }, 200)
      case 'not-found':
        return refuse(c, 'not_found', 'Kith.town doesn’t know that session.')
      case 'not-yours':
        return refuse(c, 'forbidden', 'Naming a session is for its GM.')
      case 'not-yet':
        return refuse(c, 'conflict', 'A session takes a name once it has been played.')
      case 'not-text':
        return refuse(c, 'invalid', 'title is text, or null to clear it.')
      case 'too-long':
        return refuse(c, 'invalid', `Keep the name under ${SESSION_TITLE_MAX} characters.`)
    }
  })

  /**
   * The game whose stop sign it is, for somebody in it: the cached answer will
   * do (`writerAt`). It pauses every open screen, so on Kith.town a campaign's
   * is for its own people and anybody with its Discord role (Jrvs, 2026-12-23);
   * a game site vouches for who sits at its table.
   */
  const stopGame = async (
    c: Context<V1Env>,
    slug: string,
    person: PersonId,
    to: 'press' | 'see or lift'
  ): Promise<GameRef | 'unsure' | undefined> => {
    const game = await gameFor(c.env, slug, await writerAt(c.env, person, slug, 'cached'))
    const seen = game?.kind === 'campaign'
    if (seen && (c.get('via').startsWith('gateway:') || (await isIn(c.env, game, person))))
      return game
    // Its page may be for its roster alone: the role is enough for this. And their
    // own press stays theirs to take down, whatever became of the role.
    const press = to === 'press'
    const holds =
      (!press && (await hasPressUp(c.env, slug, person))) ||
      (await holdsRole(c.env, slug, person, { press }))
    if (holds) return seen ? game : { ...(await gameNamed(c.env, 'campaign', slug)), id: slug }
    // Nobody is told no for want of an answer from Discord: a button that says so
    // when pressed, to a stranger too, beats one missing from whoever needs it.
    // A campaign that isn't theirs to see stays unsaid, known limit: somebody with the
    // role alone, who can open none of its pages, may be told no until Discord answers.
    if (seen && holds === undefined) return 'unsure'
    return seen ? undefined : game
  }
  /** Every site is told, after the answer where the request can outlive it. */
  const onSites = async (c: Context<V1Env>, game: GameRef) => {
    const telling = tellSites(c.env, game)
    const keep = keepAliveOf(c)
    if (keep) keep(telling)
    else await telling
  }
  const UNSURE = 'Discord didn’t say whether you have the campaign’s role. Try again in a moment.'
  const NO_GAME = 'Kith.town has no game here, or it is not yours to see.'

  v1.openapi(stopRoute, async c => {
    const actor = await actorOf(c.env, c.get('userId')!)
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const game = await stopGame(c, c.req.valid('param').slug, actor.person, 'press')
    if (game === 'unsure') return refuse(c, 'rate_limited', UNSURE)
    if (!game) return refuse(c, 'not_found', NO_GAME)
    const pressed = await pressStopSign(c.env, game, actor.person, {
      id: c.req.valid('json').id,
      // The screens first: they wait for neither Discord nor the mail.
      up: () => onSites(c, game)
    })
    return c.json(pressed, 200)
  })

  v1.openapi(stopNowRoute, async c => {
    const actor = c.get('userId') && (await actorOf(c.env, c.get('userId')!))
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const game = await stopGame(c, c.req.valid('param').slug, actor.person, 'see or lift')
    if (game === 'unsure') return refuse(c, 'rate_limited', UNSURE)
    if (!game) return refuse(c, 'not_found', NO_GAME)
    const stop = await stopNow(c.env, game, actor.person)
    const tellsGm = (await gmsOf(c.env, game)).some(gm => gm !== actor.person)
    return c.json({ name: game.name, tellsGm, stop }, 200)
  })

  v1.openapi(liftRoute, async c => {
    const actor = await actorOf(c.env, c.get('userId')!)
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const game = await stopGame(c, c.req.valid('param').slug, actor.person, 'see or lift')
    if (game === 'unsure') return refuse(c, 'rate_limited', UNSURE)
    if (!game) return refuse(c, 'not_found', NO_GAME)
    if (!(await liftStopSign(c.env, game, actor.person, c.req.valid('json').ids))) {
      // Taken down all the same where the site knows them for its GM: asked, it says so.
      if (c.get('via').startsWith('gateway:')) {
        await Promise.all(oweSites(c.env, game))
        await onSites(c, game)
      }
      return refuse(c, 'forbidden', 'Only its GM, or whoever pressed it, can take it down.')
    }
    await onSites(c, game)
    return c.json({ ok: true as const }, 200)
  })

  v1.openapi(suggestionRoute, async c => {
    const actor = await actorOf(c.env, c.get('userId')!)
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const game = await gameFor(
      c.env,
      c.req.valid('param').slug,
      await writerAt(c.env, actor.person, c.req.valid('param').slug)
    )
    if (!game)
      return refuse(c, 'not_found', 'Kith.town has no game here, or it is not yours to see.')
    const input = c.req.valid('json')
    const text = typeof input.body === 'string' ? input.body.trim() : ''
    if (!text) return refuse(c, 'invalid', 'Write something first.')
    if (text.length > SUGGESTION_MAX)
      return refuse(c, 'invalid', `Keep it under ${SUGGESTION_MAX} characters.`)
    await leaveSuggestion(c.env, game, actor.person, text, input.anonymous === true)
    return c.json({ ok: true as const }, 200)
  })

  v1.openapi(feedbackRoute, async c => {
    const input = c.req.valid('json')
    const refusal = await feedback.accept(c.env.DB, {
      sender: c.get('userId')!,
      source: 'site',
      kind: feedbackKind(input.kind),
      text: typeof input.text === 'string' ? input.text : '',
      page: publicPage(input.page)
    })
    if (refusal === 'limit') return refuse(c, 'rate_limited', FEEDBACK_REFUSAL.limit)
    if (refusal !== null) return refuse(c, 'invalid', FEEDBACK_REFUSAL[refusal])
    return c.json({ ok: true as const }, 200)
  })

  v1.openapi(characterRoute, async c => {
    const actor = await actorOf(c.env, c.get('userId')!)
    if (!actor) return refuse(c, 'unauthenticated', 'Sign in first.')
    const listing = await listingFor(
      c.env,
      'campaign',
      c.req.valid('param').slug,
      await writerAt(c.env, actor.person, c.req.valid('param').slug)
    )
    if (!listing)
      return refuse(c, 'not_found', 'Kith.town has no game here, or it is not yours to see.')
    let input: ReturnType<typeof characterFrom>
    try {
      input = characterFrom(c.req.valid('json') as Record<string, unknown>)
    } catch (error) {
      if (error instanceof InvalidCharacter) return refuse(c, 'invalid', error.message)
      throw error
    }
    const site = SITE_IDS.find(one => c.get('via') === `gateway:${one}`)
    const outcome = await putOwnCharacter(c.env, listing.id, actor.person, input, site)
    if (outcome === 'not-a-player')
      return refuse(c, 'forbidden', 'Only players in this campaign can add a character.')
    return c.json({ ok: true as const }, 200)
  })

  /**
   * Never in anybody's way, so never a refusal: a request from elsewhere, or
   * with no Origin at all (a script), counts for nothing.
   */
  v1.openapi(viewRoute, async c => {
    const here = new URL(c.req.url).origin
    const fetchSite = c.req.header('sec-fetch-site')
    if (c.req.header('origin') !== here || (fetchSite && fetchSite !== 'same-origin'))
      return c.body(null, 204)
    let input: Record<string, unknown> = {}
    try {
      const parsed = (await c.req.json()) as unknown
      if (parsed && typeof parsed === 'object') input = parsed as Record<string, unknown>
    } catch {
      return c.body(null, 204)
    }
    const userId = c.get('userId')
    const target = await viewTarget(c.env, input, await viewer(c.env, userId))
    if (target) await countView(c.env, target, Boolean(userId))
    return c.body(null, 204)
  })
}
