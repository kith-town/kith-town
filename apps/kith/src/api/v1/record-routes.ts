import { type OpenAPIHono, createRoute } from '@hono/zod-openapi'
import { campaignHistory } from '../../console/campaign-history.ts'
import { campaignPolls } from '../../console/campaign-polls.ts'
import { loadScheduleStats } from '../../stats/schedule.ts'
import { Id, json, refusal, refuse, type V1Env } from './http.ts'
import { CampaignRecord } from './schemas.ts'
import { campaignToRun } from './table-routes.ts'

/**
 * A table's record, on its Sessions and Party tabs: the sessions it has played and who came, each
 * member's attendance once there is enough of it to mean something, how its
 * sessions have moved and confirmed, and its open date polls. Read-only, for whoever runs the table (`canAct` on the
 * campaign); its polls' auto-resolve switch is a field of the Settings tab's
 * `PATCH`. The same functions the console read, parsed through the schema so
 * a wider row never leaks a field.
 */
const recordRoute = createRoute({
  method: 'get',
  path: '/campaigns/{id}/record',
  summary: 'What a campaign you run has played, who came, and its open date polls',
  request: { params: Id },
  responses: {
    200: json(CampaignRecord, 'Its record'),
    400: refusal('A malformed id'),
    401: refusal('Not signed in'),
    404: refusal('Not a campaign you run')
  }
})

export function recordRoutes(v1: OpenAPIHono<V1Env>) {
  v1.openapi(recordRoute, async c => {
    const userId = c.get('userId')
    if (!userId) return refuse(c, 'unauthenticated', 'Sign in first.')
    const campaign = await campaignToRun(c.env, c.req.valid('param').id, userId)
    if (!campaign) return refuse(c, 'not_found', 'You don’t run this campaign, or it’s gone.')
    const [history, polls, schedule] = await Promise.all([
      campaignHistory(c.env, campaign.id),
      campaignPolls(c.env, campaign.id),
      loadScheduleStats(c.env, campaign.id)
    ])
    return c.json(
      CampaignRecord.parse({
        // Newest first: the evening somebody comes to check is the last one.
        sessions: [...history.sessions].sort((a, b) => b.startsAt - a.startsAt),
        members: history.members,
        note: history.note,
        autoResolvePolls: polls.autoResolvePolls,
        schedule,
        polls: polls.polls.map(poll => ({
          ...poll,
          dates: poll.dates.map(date => ({
            ...date,
            proposed: poll.proposed.includes(date.pollDateId)
          }))
        }))
      }),
      200
    )
  })
}
