import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { Env } from '../../env.ts'
import { ORIGIN } from '../../origins.ts'
import type { PersonId } from '../../people.ts'
import { isOff } from '../../privacy/switch-off.ts'
import { json, refusal, refuse, type V1Env } from './http.ts'
import { headingOf, waitsIn } from './inbox-heading.ts'
import { inboxOf } from './inbox.ts'
import { orNull } from './schemas.ts'

/**
 * What waits on somebody, for the count in a game site's header: the same items, in the same words,
 * as the count in Kith.town's own. Each is answered in their Inbox, so that is where it opens.
 */
const Waiting = z
  .object({
    items: z.array(
      z.object({
        id: z.string().openapi({ description: 'The same as long as it waits.' }),
        title: z.string().openapi({ description: 'What it is, in one line.' }),
        campaign: orNull(z.string()).openapi({ description: 'The campaign’s name.' }),
        at: z.number().int().openapi({ description: 'When it started waiting, unix seconds.' }),
        url: z.string().openapi({ description: 'Where to answer it.' })
      })
    )
  })
  .openapi('Waiting')

const waitingRoute = createRoute({
  method: 'get',
  path: '/me/waiting',
  summary: 'What waits on you in your Inbox, in a line each',
  responses: { 200: json(Waiting, 'Newest first'), 401: refusal('Not signed in') }
})

export async function waitingOn(
  env: Env,
  userId: PersonId,
  now: Date
): Promise<z.infer<typeof Waiting>> {
  // Nothing reaches somebody who deactivated their account.
  if (await isOff(env, userId)) return { items: [] }
  const { items } = await inboxOf(env, userId, now)
  return {
    items: items.filter(waitsIn).map(item => ({
      id: item.id,
      // Who put up a Stop Sign stays on Kith.town, with its GM.
      title: headingOf(item.kind === 'stop-sign' ? { ...item, person: null } : item),
      campaign: item.table?.name ?? null,
      at: item.at,
      url:
        item.kind === 'survey'
          ? `${ORIGIN}/surveys/${encodeURIComponent(item.surveyId)}`
          : `${ORIGIN}/inbox#${encodeURIComponent(item.id)}`
    }))
  }
}

export function waitingRoutes(v1: OpenAPIHono<V1Env>): void {
  v1.openapi(waitingRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    return c.json(await waitingOn(c.env, userId, new Date()), 200)
  })
}
