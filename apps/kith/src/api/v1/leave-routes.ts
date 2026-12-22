import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import { leaveTable } from '../../campaigns/leave.ts'
import { placedAt, siteSeatsThemNot } from '../../campaigns/seat-asks.ts'
import { syncSitesAfter } from '../../site-seats.ts'
import { SITE_IDS, siteSays } from '../../sites.ts'
import { Id, body, json, keepAliveOf, refusal, refuse, writeGuard, type V1Env } from './http.ts'

/**
 * A player gives up their seat at a table: on kith.town, or on a linked game
 * site, which tells Kith through its gateway. Either way they are off it here
 * and on every other site linked to it, so nothing seats them again until an
 * invite, or whoever runs it, does.
 */
const leaveRoute = createRoute({
  method: 'post',
  path: '/campaigns/{id}/leave',
  middleware: [writeGuard] as const,
  summary: 'Give up your player’s seat in a campaign, here and on the game sites linked to it',
  request: {
    params: Id,
    ...body(
      z
        .object({
          removed: z.literal(true).optional().openapi({
            description:
              'Only through a site’s gateway: the site’s GM took them off, so an invite here no longer seats them.'
          }),
          leftAt: z.number().int().positive().optional().openapi({
            description:
              'Only through a site’s gateway: when they left there, in Unix seconds, for a leaving told late. One more than a minute before they last took a place here, by an invite say, is `conflict` and changes nothing. A removal stands whenever it was.'
          })
        })
        .strict()
    )
  },
  responses: {
    200: json(z.object({ ok: z.literal(true) }), 'Off it'),
    400: refusal('A malformed request'),
    401: refusal('Not signed in'),
    403: refusal('Not from this origin, or not for this door to say'),
    404: refusal('No such campaign, or you hold no seat in it'),
    409: refusal(
      'You run it, it has ended, the site asking still seats you, or you took a place here since'
    ),
    415: refusal('Not JSON'),
    500: refusal('The site could not be asked whether its GM took them off: ask again')
  }
})

/**
 * A site's word of a seat, an invite followed there included, can land just after they left
 * it: only a place taken well after is a return. Whoever came back sooner than this follows
 * the invite again; the other way round, somebody who left would stay on for good.
 */
const TOLD_LATE = 60

const NOT_THERE = 'You have no seat in a campaign here by that name.'

export function leaveRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(leaveRoute, async c => {
    const userId = c.get('userId')!
    const { id } = c.req.valid('param')
    const via = c.get('via')
    const site = SITE_IDS.find(one => via === `gateway:${one}`)
    let actor = userId
    const { removed, leftAt } = c.req.valid('json')
    if (removed) {
      if (!site) return refuse(c, 'forbidden', 'Only a game site says its GM took somebody off.')
      // The site's word that its GM did, who must run the table here too.
      const says = await siteSays(c.env, site, id, userId)
      if (says === 'away')
        return refuse(c, 'internal', 'Kith.town couldn’t check that with the site. Ask again.')
      if (says === null || says.seated)
        return refuse(c, 'forbidden', 'Nobody there who runs this campaign took them off.')
      actor = says.gm
    } else if (site) {
      // Their own leaving, heard late or of another account of theirs there: they play there now.
      const says = await siteSays(c.env, site, id, userId)
      if (says !== 'away' && says?.seated)
        return refuse(c, 'conflict', 'You’re in that campaign on the site again.')
      if (leftAt !== undefined && (await placedAt(c.env, id, userId)) > leftAt + TOLD_LATE)
        return refuse(c, 'conflict', 'You’ve taken a place in that campaign on Kith.town since.')
    }
    const left = await leaveTable(c.env, id, userId, { actor, via: site })
    // They are off the site they left on, which says so itself, though Kith had them off already.
    if (site) await siteSeatsThemNot(c.env, id, userId, site)
    switch (left) {
      case 'runs':
        return refuse(c, 'conflict', 'You run this campaign, so you can’t leave it as a player.')
      case 'ended':
        return refuse(c, 'conflict', 'That campaign has ended. Its roster stays as it was.')
      case 'not-there':
        return refuse(c, 'not_found', NOT_THERE)
      case 'unqueued':
        return c.json({ ok: true as const }, 200)
      case 'left': {
        const keepAlive = keepAliveOf(c)
        if (keepAlive)
          syncSitesAfter(c.env, id, userId, keepAlive, { except: site, change: 'gaveUp' })
        return c.json({ ok: true as const }, 200)
      }
    }
  })
}
