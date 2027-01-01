/**
 * The site's campaigns, under `/api/campaigns/` (`src/pages/api/campaigns/[...path].ts`), for
 * whoever is signed in. The kit answers every address, who may do what and why not, the same on
 * every game site (`answerCampaigns` of `kithtown/kith/worker` lists them); this file is what one
 * of this site's campaigns looks like, and what an account takes with it.
 */
import {
  answerCampaigns,
  CampaignRefusal,
  type KithCaller,
  notAwaySql,
  type WaitUntil
} from 'kithtown/kith/worker'
import { json } from 'kithtown/worker'
import type { Identity } from 'kithtown/worker/auth'
import { d1Sql } from 'kithtown/worker/d1'
import type { SiteEnv } from './auth'
import { kithOf, playersOf, siteOf } from './kith'

type Env = Pick<SiteEnv, 'SHARED' | 'KITH'>

/** The answer for a request under `/api/campaigns/`. */
export async function handleCampaigns(
  request: Request,
  env: Env,
  me: Identity | null,
  /** Work that is finished though the page closes. */
  waitUntil?: WaitUntil
): Promise<Response> {
  const answer = await answerCampaigns(request, {
    campaigns: kithOf(env, waitUntil),
    path: '/api/campaigns',
    me,
    show: (id, who) => show(env, id, who),
    list: async ({ accountId }) => ({ campaigns: await campaignsOf(env, accountId, 'shown') })
  })
  return answer ?? json({ errorMessage: 'No such campaign' }, 404)
}

/** A campaign as somebody in it sees it: its GM alone gets the invite, and who each player is. */
async function show(env: Env, id: string, me: KithCaller): Promise<object | null> {
  const campaigns = kithOf(env)
  const [campaign, players, held, waiting] = await Promise.all([
    siteOf(env).read(id),
    playersOf(d1Sql(env.SHARED), id),
    campaigns.held(id),
    campaigns.waiting(id)
  ])
  if (campaign === null) return null
  const runs = campaign.gm === me.accountId
  const invite = held?.copy.invite
  return {
    id,
    name: campaign.name,
    runs,
    players: runs ? players : players.map(({ name }) => ({ name })),
    // On Kith.town, with no account here yet.
    waiting: waiting.map(({ name }) => name),
    ...(runs && invite ? { invite } : {})
  }
}

/** The campaigns an account runs and plays in: those on show, or those hidden on Kith.town too. */
const campaignsOf = (
  env: Env,
  accountId: string,
  which: 'shown' | 'all'
): Promise<{ id: string; name: string; role: 'gm' | 'player' }[]> =>
  d1Sql(env.SHARED).all(
    `select c.id, c.name, iif(c.gm = ?1, 'gm', 'player') as role from campaigns c
     where c.deleted_at is null and ${which === 'shown' ? notAwaySql('c.id') : 'true'}
       and (c.gm = ?1 or exists (
         select 1 from seats s where s.campaign_id = c.id and s.account_id = ?1))
     order by c.name, c.id`,
    accountId
  )

/**
 * Before an account goes: each campaign it runs is handed to whoever has played it longest, or
 * deleted with nobody to; it leaves the rest. Or the answer that says why not yet.
 */
export async function forgetCampaigns(env: Env, me: Identity): Promise<Response | null> {
  const theirs = await campaignsOf(env, me.accountId, 'all')
  try {
    await kithOf(env).closeAccount(
      me,
      theirs.map(({ id }) => id)
    )
    return null
  } catch (error) {
    if (!(error instanceof CampaignRefusal)) throw error
    const { code, message, status } = error
    const errorMessage = code === 'partWay' ? message : `Your account was not deleted. ${message}`
    return json({ errorMessage }, status)
  }
}

/** What the account's download says of its campaigns. */
export const exportCampaigns = (env: Env, me: Identity): Promise<object[]> =>
  campaignsOf(env, me.accountId, 'all')
