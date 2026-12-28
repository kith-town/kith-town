/**
 * The site's campaigns, under `/api/campaigns/` (`src/pages/api/campaigns/[...path].ts`), for
 * whoever is signed in. One kept on Kith.town changes there first, and here by the copy it
 * answers with (`./kith.ts`), so nothing changes while Kith.town can't be reached.
 *
 * - `GET ` lists the ones they run and play in. `POST {id, name, kithCampaignId?}` starts one.
 * - `GET start/` says whether they may, and what they could link it to; `POST` links their account.
 * - `GET join/<invite>/` names the campaign an invite is to, and `POST` joins it.
 * - `GET <id>/` is one campaign. `DELETE` deletes it for its GM, and leaves it for a player.
 * - `PUT <id>/gm/ {accountId}` hands it to one of its players.
 * - `GET <id>/kith/` is its Kith.town side, and `PUT {sessionId, intent}` answers the next session.
 */
import {
  answerKithSession,
  KITH_INTENTS,
  type KithIntent,
  KithRefusal,
  KithStartRefusal,
  notAwaySql,
  ProvisionRefusal,
  readKithTable,
  siteGateway
} from 'kithtown/kith/worker'
import { json } from 'kithtown/worker'
import type { Identity } from 'kithtown/worker/auth'
import { d1Sql } from 'kithtown/worker/d1'
import type { SiteEnv } from './auth'
import { kithOf, MAX_NAME, playersOf, siteOf } from './kith'

type Env = Pick<SiteEnv, 'SHARED' | 'KITH'>

const PATH = '/api/campaigns/'
const ID = /^[0-9a-f-]{36}$/
const INVITE = /^[A-Za-z0-9_-]{8,64}$/

const no = (status: number, errorMessage: string): Response => json({ errorMessage }, status)
const done = (): Response => new Response(null, { status: 204 })
const missing = (): Response => no(404, 'No such campaign')

const starterOf = (me: Identity) => ({ accountId: me.accountId, viewer: me.discordId })
const nameOf = (me: Identity): string => me.name?.trim() || 'Someone'

async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null)
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
}

/** The answer for a request under `/api/campaigns/`. */
export async function handleCampaigns(
  request: Request,
  env: Env,
  me: Identity | null,
  /** Work that is finished though the page closes. */
  waitUntil: (work: Promise<unknown>) => void = () => {}
): Promise<Response> {
  const url = new URL(request.url)
  const { method } = request
  if (method !== 'GET' && request.headers.get('origin') !== url.origin) return no(403, 'Forbidden')
  if (me === null) return no(401, 'Sign in first')
  const [first, second, ...rest] = url.pathname.slice(PATH.length).split('/').filter(Boolean)
  if (rest.length > 0) return missing()
  // Finished though the page closes, so what Kith.town changed is changed here too.
  const finish = (work: Promise<Response>): Promise<Response> => {
    waitUntil(work.catch(() => undefined))
    return work
  }
  try {
    if (first === undefined) {
      if (method === 'GET') return await list(env, me)
      return method === 'POST' ? await finish(start(request, env, me)) : missing()
    }
    if (first === 'start' && second === undefined)
      return json(await kithOf(env).look(starterOf(me), { link: method === 'POST' }))
    if (first === 'join' && second !== undefined) {
      const id = INVITE.test(second) ? await kithOf(env).ofInvite(second) : null
      if (id === null) return no(404, 'That invite doesn’t work any more')
      if (method === 'GET') return json({ id, name: (await siteOf(env).read(id))?.name ?? '' })
      return method === 'POST' ? await finish(join(env, me, id, second)) : missing()
    }
    if (!ID.test(first)) return missing()
    return await one(request, env, me, first, second, finish)
  } catch (error) {
    if (error instanceof KithStartRefusal) return no(error.status, error.message)
    if (error instanceof ProvisionRefusal) return no(409, error.message)
    if (error instanceof KithRefusal) return no(error.status, error.message)
    throw error
  }
}

async function list(env: Env, me: Identity): Promise<Response> {
  // Joined on Kith.town before they had an account here: they are in it from now.
  await kithOf(env).comeIn(me.accountId)
  return json({
    campaigns: await d1Sql(env.SHARED).all(
      `select c.id, c.name, iif(c.gm = ?1, 'gm', 'player') as role from campaigns c
       where c.deleted_at is null and ${notAwaySql('c.id')} and (c.gm = ?1 or exists (
         select 1 from seats s where s.campaign_id = c.id and s.account_id = ?1))
       order by c.name, c.id`,
      me.accountId
    )
  })
}

async function start(request: Request, env: Env, me: Identity): Promise<Response> {
  const { id, name, kithCampaignId: picked } = await bodyOf(request)
  if (typeof id !== 'string' || !ID.test(id)) return no(400, 'Not a campaign')
  if (picked !== undefined && typeof picked !== 'string') return no(400, 'Not a campaign')
  const typed = typeof name === 'string' ? name.trim().slice(0, MAX_NAME).trim() : ''
  if (typed === '' && picked === undefined) return no(400, 'Name the campaign first')
  const campaigns = kithOf(env)
  const gm = { accountId: me.accountId, name: nameOf(me) }
  const made = await campaigns.start(
    starterOf(me),
    { siteCampaignId: id, picked },
    (siteCampaignId, theirs) => siteOf(env).make({ siteCampaignId, name: theirs ?? typed, gm })
  )
  if (made === null) return no(409, 'That campaign was deleted. Start another.')
  // One that could not be linked now is linked by Kith.town's own hourly look.
  await campaigns.link(made, { pick: picked, retry: null })
  return json({ id: made }, 201)
}

async function join(env: Env, me: Identity, id: string, invite: string): Promise<Response> {
  const campaigns = kithOf(env)
  const isIn = async () => {
    const now = await siteOf(env).read(id)
    return now?.gm === me.accountId || now?.players.includes(me.accountId) === true
  }
  if (await isIn()) return json({ id })
  const asked = await campaigns.change(id, { viewer: me.discordId }, () => ({
    change: 'join',
    invite
  }))
  if (asked === 'alone') return no(404, 'That invite doesn’t work any more')
  if (asked !== 'done') return no(asked.status, asked.message)
  // In it there all along, but not here: the copy is the one held already.
  if (!(await isIn())) await campaigns.settle(id)
  return (await isIn())
    ? json({ id })
    : no(503, 'Kith.town has you in this campaign, but it isn’t here yet. Reload in a minute.')
}

async function one(
  request: Request,
  env: Env,
  me: Identity,
  id: string,
  sub: string | undefined,
  finish: (work: Promise<Response>) => Promise<Response>
): Promise<Response> {
  const { method } = request
  const sql = d1Sql(env.SHARED)
  const campaigns = kithOf(env)
  const campaign = await siteOf(env).read(id)
  const runs = campaign?.gm === me.accountId
  if (campaign === null || !(runs || campaign.players.includes(me.accountId))) return missing()
  if (await campaigns.isAway(id)) return missing()

  if (sub === undefined && method === 'GET') {
    const held = await campaigns.held(id)
    const invite = held?.copy.invite
    const players = await playersOf(sql, id)
    return json({
      id,
      name: campaign.name,
      runs,
      players: runs ? players : players.map(({ name }) => ({ name })),
      // On Kith.town, with no account here yet.
      waiting: (held?.waiting ?? []).map(one => one.name),
      ...(runs && invite ? { invite } : {})
    })
  }
  if (sub === undefined && method === 'DELETE')
    return finish(runs ? remove(env, me, id) : leave(env, me, id))
  if (sub === 'gm' && method === 'PUT') {
    const { accountId } = await bodyOf(request)
    if (typeof accountId !== 'string') return no(400, 'Pick a player')
    return finish(
      campaigns
        .handOver(id, starterOf(me), accountId)
        .then(refusal => (refusal === null ? done() : no(refusal.status, refusal.message)))
    )
  }
  if (sub === 'kith') {
    const linked = await campaigns.linkOf(id)
    if (method === 'PUT') {
      const { sessionId, intent } = await bodyOf(request)
      if (typeof sessionId !== 'string' || typeof intent !== 'string' || !KITH_INTENTS.has(intent))
        return no(400, 'Say in, maybe or out')
      const as = me.discordId
      return json({
        table: await answerKithSession(env.KITH, as, linked, sessionId, intent as KithIntent)
      })
    }
    if (method === 'GET') {
      // Kith.town may have been away as it was started: asked again as its GM looks.
      if (linked === null && runs) await campaigns.link(id, { retry: null })
      const on = linked ?? (await campaigns.linkOf(id))
      if (on === null) return json({ table: null, why: 'setup' })
      if (env.KITH === undefined) return json({ table: null, why: 'away' })
      const table = await readKithTable(siteGateway(env.KITH, me.discordId), on)
      return json(
        typeof table === 'string'
          ? { table: null, why: table === 'away' ? 'away' : 'unseated' }
          : { table }
      )
    }
  }
  return missing()
}

async function leave(env: Env, me: Identity, id: string): Promise<Response> {
  const campaigns = kithOf(env)
  // Kith.town keeps who was in one that has ended: they come off it here alone, noted, so that no
  // later copy seats them again.
  const asked = await campaigns.change(id, { viewer: me.discordId }, copy =>
    copy.state === 'ended' ? null : { change: 'leave' }
  )
  if (typeof asked !== 'string') return no(asked.status, asked.message)
  if (asked === 'alone') await campaigns.cameOff(id, me.accountId)
  await d1Sql(env.SHARED).run(
    'delete from seats where campaign_id = ? and account_id = ?',
    id,
    me.accountId
  )
  return done()
}

async function remove(env: Env, me: Identity, id: string): Promise<Response> {
  const viewer = me.discordId
  const asked = await kithOf(env).change(id, { viewer }, () => ({ change: 'delete' }))
  if (typeof asked !== 'string') return no(asked.status, asked.message)
  await erase(env, id, viewer)
  return done()
}

async function erase(env: Env, id: string, viewer: string): Promise<void> {
  const sql = d1Sql(env.SHARED)
  await kithOf(env).forget(id, viewer)
  await sql.run('delete from seats where campaign_id = ?', id)
  await sql.run(
    `update campaigns set name = '', gm = null, deleted_at = ? where id = ?`,
    Date.now(),
    id
  )
}

/**
 * Before an account goes: each campaign it runs is handed to whoever has played it longest, or
 * deleted with nobody to; it leaves the rest. Or the answer that says why not yet.
 */
export async function forgetCampaigns(env: Env, me: Identity): Promise<Response | null> {
  const sql = d1Sql(env.SHARED)
  const campaigns = kithOf(env)
  const site = siteOf(env)
  const run = () =>
    sql.all<{ id: string }>(
      'select id from campaigns where gm = ? and deleted_at is null',
      me.accountId
    )
  const heirs = async (id: string) => (await playersOf(sql, id)).map(one => one.accountId)
  const refusal = await campaigns.giveUp(
    starterOf(me),
    (await run()).map(one => one.id),
    heirs
  )
  if (refusal?.partWay)
    return no(
      503,
      'Some of the campaigns you ran are already off your account, but Kith.town can’t take the rest. Your account was not deleted. Try again in a few minutes.'
    )
  if (refusal !== null) return no(503, `Your account was not deleted. ${refusal.message}`)
  // Those Kith.town doesn't keep, or let go of: the site's own to hand on.
  for (const { id } of await run()) {
    const [heir] = await playersOf(sql, id)
    if (heir === undefined) await erase(env, id, me.discordId)
    else {
      await site.handOver(id, heir)
      // Off it before it is linked for its new GM, or Kith.town would have them play in it.
      await sql.run('delete from seats where account_id = ?', me.accountId)
      await campaigns.link(id, { retry: null })
    }
  }
  await sql.run('delete from seats where account_id = ?', me.accountId)
  await campaigns.forgetAccount(me.accountId)
  return null
}

/** What the account's download says of its campaigns. */
export const exportCampaigns = (env: Env, me: Identity): Promise<Record<string, unknown>[]> =>
  d1Sql(env.SHARED).all(
    `select c.id, c.name, iif(c.gm = ?1, 'gm', 'player') as role from campaigns c
     where c.deleted_at is null and (c.gm = ?1 or exists (
       select 1 from seats s where s.campaign_id = c.id and s.account_id = ?1)) order by c.name`,
    me.accountId
  )
