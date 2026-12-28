// `KithSite.link` (see ./index.ts): the site's campaign Kith names is linked to Kith's, or the one
// linked already is answered, or one is made for its GM. Refusals are words for the GM, which Kith
// keeps as the answer; anything else thrown has Kith ask again.
import type { SiteLinkAnswer } from '@kithtown/client'
import { accountForKith, accountsOfKith, kithKnows } from './accounts'
import type { KithLinkAsk } from './copy'
import { linkAskOf } from './copy'
import { siteGateway } from './gateway'
import type { SiteSide } from './keep'
import { kithNamesHere } from './names'
import { ProvisionRefusal } from './refusal'
import {
  type CampaignSite,
  cutName,
  linkedTo,
  namedAccount,
  namedAccounts,
  rowOf,
  SOMEONE
} from './site'
import { kithSaidNo } from './start'
import { beingMade, chosenFor, nowMade } from './starting'

const TAKEN_OFF = 'Its GM took that campaign off Kith.town'
const ANOTHERS = 'That campaign or Kith.town campaign is linked to another'
const RETRY_MS = 2_000

/** What the site has of campaign `id`: its page, how many it takes and the players Kith can name. */
export async function sideOf(site: CampaignSite, id: string): Promise<SiteSide | null> {
  const campaign = await site.read(id)
  if (campaign === null) return null
  const named = await namedAccounts(site, campaign.players)
  return {
    url: site.url(campaign.siteCampaignId),
    takes: site.takes,
    players: campaign.players.flatMap(accountId => {
      const { person, name } = named.get(accountId) ?? { person: null, name: null }
      return person === null ? [] : [{ person, ...(name === null ? {} : { name }) }]
    })
  }
}

/** `KithSite.link`, without its `ok`. */
export async function provide(
  site: CampaignSite,
  raw: unknown,
  now: number = Date.now()
): Promise<Omit<Extract<SiteLinkAnswer, { ok: true }>, 'ok'>> {
  const ask = linkAskOf(raw)
  if (ask === null) throw new ProvisionRefusal('Not a Kith.town campaign')
  // One deleted here lets go of Kith's, so a new one can be made or linked.
  const linked: string[] = []
  for (const id of await linkedTo(site.sql, ask.kithCampaignId))
    if ((await site.read(id)) !== null) linked.push(id)
    else await site.sql.run('update kith_campaigns set kith_campaign_id = null where id = ?', id)
  const id =
    ask.siteCampaignId === undefined
      ? (linked[0] ?? (await made(site, ask, now)))
      : await adopted(site, ask, ask.siteCampaignId, now)
  const campaign = await site.read(id)
  const side = await sideOf(site, id)
  if (campaign === null || side === null) throw new Error('that campaign was deleted: ask again')
  return { siteCampaignId: campaign.siteCampaignId, name: campaign.name || ask.name, ...side }
}

/**
 * Link campaign `id` to Kith's, in one statement, so of two at once only one has it: false where it
 * is linked to another, or another here has that one.
 */
async function linkHere(
  { sql }: CampaignSite,
  id: string,
  kithCampaignId: string,
  now: number
): Promise<boolean> {
  await sql.run(
    `insert into kith_campaigns (id, kith_campaign_id, linked_at)
     select ?1, ?2, ?3 where not exists (select 1 from kith_campaigns
       where kith_campaign_id = ?2 and id <> ?1)
     on conflict (id) do update set kith_campaign_id = excluded.kith_campaign_id,
       linked_at = excluded.linked_at, asked_id = null, let_alone = 0
     where kith_campaigns.kith_campaign_id is null and kith_campaigns.taken_off is null`,
    id,
    kithCampaignId,
    now
  )
  return (await rowOf(sql, id))?.kith_campaign_id === kithCampaignId
}

/** A campaign made here for Kith's. Its id is chosen first, so tried again or twice at once it is one. */
async function made(site: CampaignSite, ask: KithLinkAsk, now: number): Promise<string> {
  const { sql } = site
  const { kithCampaignId, gm } = ask
  const { accountId } = await accountForKith(sql, gm, site.naming, now)
  // Theirs, and taken off Kith since: Kith hears so rather than a second one being made.
  for (const { id } of await sql.all<{ id: string }>(
    'select id from kith_campaigns where taken_off = ?',
    kithCampaignId
  ))
    if ((await site.read(id))?.gm === accountId) throw new ProvisionRefusal(TAKEN_OFF)
  const full = (await site.full?.(accountId)) ?? null
  if (full !== null) throw new ProvisionRefusal(full)
  const name = cutName(ask.name, site.nameMax)
  const by = { accountId, name: (await namedAccount(site, accountId)).name ?? SOMEONE }
  // Twice at most: the first id may be of one made before and deleted since.
  for (let tries = 0; tries < 2; tries++) {
    const pick = { campaignId: kithCampaignId, name }
    const fresh = site.newId?.() ?? crypto.randomUUID()
    const siteCampaignId = await chosenFor(sql, accountId, pick, fresh, now)
    const id = await site.make({ siteCampaignId, name, gm: by })
    await nowMade(sql, accountId, siteCampaignId, now)
    if (id === null) continue
    if (await linkHere(site, id, kithCampaignId, now)) return id
    // Another call linked one first: that is the campaign's.
    const [other] = await linkedTo(sql, kithCampaignId)
    if (other !== undefined) return other
    throw new ProvisionRefusal(ANOTHERS)
  }
  throw new ProvisionRefusal('The campaign could not be made')
}

/** The campaign Kith names, linked: only one its GM runs, and never over another link. */
async function adopted(
  site: CampaignSite,
  ask: KithLinkAsk,
  siteCampaignId: string,
  now: number
): Promise<string> {
  const { sql } = site
  const names = await kithNamesHere(sql, ask.names)
  if (names.length === 0) throw new ProvisionRefusal('Not a Kith.town account')
  const theirs = await accountsOfKith(sql, names, site.naming)
  const id = await site.find(siteCampaignId, theirs)
  const campaign = id === null ? null : await site.read(id)
  if (id === null || campaign === null) {
    // Kith notes a pick before the campaign is made for it. Not a refusal, which Kith would keep.
    if (await beingMade(sql, siteCampaignId, now))
      throw new Error('that campaign is being made just now: ask again')
    throw new ProvisionRefusal('They no longer run that campaign')
  }
  const row = await rowOf(sql, id)
  if (row !== null && row.taken_off !== null) throw new ProvisionRefusal(TAKEN_OFF)
  // Answered as it stands, whoever runs it now.
  if (row?.kith_campaign_id === ask.kithCampaignId) return id
  if (campaign.gm === null || !theirs.includes(campaign.gm))
    return handedOn(site, { ask, id, siteCampaignId, viewer: names[0] as string }, now)
  if (!(await linkHere(site, id, ask.kithCampaignId, now))) throw new ProvisionRefusal(ANOTHERS)
  return id
}

/**
 * The campaign changed hands here before Kith had one for it: it is handed over there now, and
 * Kith asks again as its new GM; run there by them already, it is linked as theirs. Errors rather
 * than refusals, which Kith would keep, while its new GM may still sign in there.
 */
async function handedOn(
  site: CampaignSite,
  about: { ask: KithLinkAsk; id: string; siteCampaignId: string; viewer: string },
  now: number
): Promise<string> {
  const { sql, kith } = site
  const { ask, id, siteCampaignId, viewer } = about
  const gm = (await site.read(id))?.gm ?? null
  const person = gm === null ? null : (await namedAccount(site, gm)).person
  const refusal = new ProvisionRefusal('They no longer run that campaign')
  if (kith === undefined || person === null || !(await kithKnows(sql, person))) throw refusal
  const there = { siteCampaignId, campaignId: ask.kithCampaignId }
  /** Kith's word on a change asked as `as`, or null for its no. */
  const say = async (as: string, body: { gm?: string }) => {
    for (let tries = 1; ; tries++)
      try {
        return (await siteGateway(kith, as).siteCampaignChanged({ ...there, ...body })).outcome
      } catch (error) {
        if (kithSaidNo(error)) return null
        if (tries >= 2) throw error
        await new Promise(resolve => setTimeout(resolve, RETRY_MS))
      }
  }
  const told = await say(viewer, { gm: person })
  if (told === 'changed') throw new Error('handed over: ask again as its new GM')
  // Asked with nothing to change, whether they run it there already.
  const runs = await say(person, {})
  if (runs !== null && runs !== 'none') {
    if (await linkHere(site, id, ask.kithCampaignId, now)) return id
    throw new ProvisionRefusal(ANOTHERS)
  }
  if (told === 'unknown-gm' || told === 'elsewhere' || told === 'later')
    throw new Error('Kith can’t take its new GM yet: ask again')
  throw refusal
}
