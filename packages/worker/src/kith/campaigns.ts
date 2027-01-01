// A game site's campaigns, kept on Kith the same way on every site (see ./index.ts).
import type { CampaignChange, CampaignCopy, CopyAnswer, SiteLinkAnswer } from '@kithtown/client'
import { accountsOfKith, personOnCopy } from './accounts'
import { isAway } from './away'
import { keepChannel } from './channel'
import type { KithSite, KithSiteProps, SiteAccount } from './entrypoint'
import { fromKith, kithSiteAnswer } from './entrypoint'
import type { KeptCampaigns, NotChangedOnKith } from './keep'
import { changeOnKith, checkKithCopies, goneOnKith, linkOnKith } from './keep'
import type { KithPersonInput } from './names'
import { provide, sideOf } from './provide'
import type { CampaignSite, HeldCopy } from './site'
import { heldOf, linkedTo, namedAccount, rowOf, SOMEONE } from './site'
import type { KithStart, Starter } from './starting'
import { lookToStart, mayStart, startCampaign } from './starting'
import { notAwaySql } from './tables'
import type { StoppedAnswer } from './stop'
import { stoppedOf } from './stop'
import { hearInStore } from './stop-store'
import { comeIn, letGo, noteOff, settleCopy, takeCopy } from './take'
import { charactersOf } from './told'

/** What {@link kithCampaigns} (./connect.ts) is made of. `id` is always the site's own key for a campaign. */
export interface CampaignParts {
  /** The Kith campaign it is linked to, or null. */
  linkOf(id: string): Promise<string | null>
  /** The campaign linked to Kith's `kithCampaignId`, or null. */
  linkedTo(kithCampaignId: string): Promise<string | null>
  /** The copy it has, or null when it is the site's own. */
  held(id: string): Promise<HeldCopy | null>
  /** The campaign a Kith invite code joins, or null for a code that is none's now or is hidden. */
  ofInvite(code: string): Promise<string | null>
  /** Whether it is hidden with its Kith campaign just now. */
  isAway(id: string): Promise<boolean>

  /** Whether they may start a campaign, and what they could link it to: {@link lookToStart}. */
  look(who: Starter, options?: { link?: boolean; now?: number }): Promise<KithStart>
  /** Refuses unless they may start one just now: {@link mayStart}. */
  mayStart(who: Starter): Promise<void>
  /** Start one: {@link startCampaign}. Link it next (`link`), with the same pick. */
  start<T>(
    who: Starter,
    about: { siteCampaignId: string; picked?: string | undefined },
    make: (siteCampaignId: string, name: string | null) => Promise<T>
  ): Promise<T>
  /** Link it as its GM: {@link linkOnKith}. Never throws. */
  link(
    id: string,
    options?: { pick?: string | undefined; retry?: number | null }
  ): Promise<'linked' | 'alone' | 'away'>

  /** Change it: on Kith where it is linked, else `alone` for the site to make: {@link changeOnKith}. */
  change(
    id: string,
    who: { viewer: string; gms?: boolean },
    change: (copy: CampaignCopy) => CampaignChange | null | Promise<CampaignChange | null>
  ): Promise<'done' | 'alone' | NotChangedOnKith>
  /**
   * Its GM hands it to account `to`, one of its players, and plays in it from now: on Kith where
   * it is linked, else here. Null once done, or why not.
   */
  handOver(id: string, who: Starter, to: string): Promise<NotChangedOnKith | null>
  /** Kith's `person` for an account here, or for a player with none yet, by that `person`. */
  personOn(copy: CampaignCopy, accountId: string): Promise<string | null>
  /** Account `accountId` came off it here, or is `back`: no copy of an ended one seats them again. */
  cameOff(id: string, accountId: string, back?: 'back'): Promise<void>
  /** Write the copy it has into it again. */
  settle(id: string): Promise<void>
  /** It is the site's own from now; `again`, it may be linked again as a new one. */
  letGo(id: string, options?: { again?: boolean }): Promise<void>
  /** Kith's channel for it, as its page was just told: bound here, or let go. */
  channel(id: string, channel: CampaignCopy['channel']): Promise<void>
  /** It just gained something its players own: handed back while it is hidden. */
  closeIfAway(id: string): Promise<void>

  /**
   * Somebody signed in: in the campaigns whose copy was waiting for them, and whether there were
   * any. Never throws.
   */
  comeIn(accountId: string): Promise<boolean>
  /**
   * Before `who`'s account goes: each of `ids` that Kith keeps is handed there to the first of its
   * `heirs` Kith takes, or let go there as if deleted. Null once done, or why Kith can't say:
   * then `partWay` says whether some are off the account already.
   */
  giveUp(
    who: Starter,
    ids: readonly string[],
    heirs: (id: string) => Promise<readonly string[]>
  ): Promise<(NotChangedOnKith & { partWay: boolean }) | null>
  /**
   * It is deleted here, by `ended`: then what is kept of it goes. One Kith made and never linked
   * goes there too.
   */
  forget(id: string, viewer: string, ended: () => Promise<void>): Promise<void>
  /** An account is deleted here: what is kept of it goes. */
  forgetAccount(accountId: string): Promise<void>

  /** Kith's calls, for the site's `KithSite` entrypoint: `props` are its binding's. */
  calls(props: KithSiteProps | undefined, accountPage: string): KithSite
  /** Once a night: {@link checkKithCopies}. Never throws. */
  check(): Promise<number>
}

/** Kith's no to somebody whose campaign it isn't. */
const NOT_THEIRS: ReadonlySet<string> = new Set(['forbidden', 'unauthenticated'])

const NOT_ITS_GM: NotChangedOnKith = {
  says: 'notGm',
  why: 'refused',
  status: 403,
  message: 'Only whoever runs this campaign can hand it over.'
}
const NOT_IN_IT: NotChangedOnKith = {
  says: 'notIn',
  why: 'refused',
  status: 409,
  message: 'They aren’t in this campaign any more, so they can’t be handed it.'
}
const NOT_HERE_YET: NotChangedOnKith = {
  says: 'behindGm',
  why: 'unsure',
  status: 503,
  message: 'Kith.town has handed it over, but it isn’t here yet. Reload in a minute.'
}
const UNKNOWN_TO_KITH: NotChangedOnKith = {
  says: 'unknownThere',
  why: 'refused',
  status: 409,
  message:
    'Kith.town doesn’t know them yet, so they can’t be handed this campaign. Ask them to sign in to Kith.town first.'
}

/** A site's campaigns on Kith, step by step: `site` is what is its own, over `KITH_CAMPAIGNS_SQL`'s tables. */
export function campaignParts(site: CampaignSite): CampaignParts {
  const { sql, kith, naming } = site
  const kept = keptOn(site)
  const linkOf = async (id: string) => (await rowOf(sql, id))?.kith_campaign_id ?? null
  const personOn = (copy: CampaignCopy, accountId: string) =>
    personOnCopy(sql, copy, accountId, naming)
  const self: CampaignParts = {
    linkOf,
    linkedTo: async kithCampaignId => (await linkedTo(sql, kithCampaignId))[0] ?? null,
    held: id => heldOf(sql, id),
    async ofInvite(code) {
      const row = await sql.first<{ id: string }>(
        `select id from kith_campaigns
         where invite = ? and link is not null and ${notAwaySql('kith_campaigns.id')}`,
        code
      )
      return row?.id ?? null
    },
    isAway: id => isAway(sql, id),

    look: (who, options) => lookToStart(site, who, options),
    mayStart: async who => void (await mayStart(site, who)),
    start: (who, about, make) => startCampaign(site, who, about, make),
    link: (id, options) => linkOnKith(kith, kept, id, options),

    change: (id, { viewer, gms = false }, change) =>
      changeOnKith(kith, kept, { id, viewer, gms }, change),
    handOver,
    personOn,
    async cameOff(id, accountId, back) {
      const { person } = await namedAccount(site, accountId)
      if (person !== null) await noteOff(site, id, person, back === undefined ? Date.now() : null)
    },
    settle: async id => void (await settleCopy(site, id)),
    letGo: (id, options) => letGo(site, id, options),
    channel: (id, channel) => keepChannel(site, id, channel, Date.now()),
    closeIfAway: async id => {
      if (await isAway(sql, id)) await site.hide(id)
    },

    comeIn: accountId => comeIn(site, accountId),
    async giveUp({ viewer }, ids, heirs) {
      let partWay = false
      for (const id of ids) {
        const answer = await givenUp(id, viewer, await heirs(id))
        if (answer === 'done') partWay = true
        else if (answer !== null) return { ...answer, partWay }
      }
      return null
    },
    async forget(id, viewer, ended) {
      const [row, campaign] = await Promise.all([rowOf(sql, id), site.read(id)])
      await ended()
      if (row !== null && row.asked_id !== null) await goneOnKith(kith, viewer, row.asked_id)
      if (campaign !== null)
        await sql.run('delete from kith_starts where site_campaign_id = ?', campaign.siteCampaignId)
      await sql.run('delete from kith_players_off where id = ?', id)
      await sql.run('delete from kith_campaigns where id = ?', id)
    },
    async forgetAccount(accountId) {
      const { person } = await namedAccount(site, accountId)
      await sql.run('delete from kith_members where account_id = ?', accountId)
      await sql.run('delete from kith_starts where account_id = ?', accountId)
      if (person === null) return
      const named = person.replace(/^account:/, '')
      // One whose copy still lists them stays, or signing in again would seat them there.
      await sql.run(
        `delete from kith_players_off where person = ? and not exists (select 1 from kith_campaigns k
           where k.id = kith_players_off.id and instr(coalesce(k.copy, ''), ?) > 0)`,
        person,
        JSON.stringify(named)
      )
      // Kith's copy in use is Kith's to change; the one kept behind it is not.
      await sql.run(
        'update kith_campaigns set before = null where instr(before, ?) > 0',
        JSON.stringify(named)
      )
    },

    calls: (props, accountPage) => ({
      async account(input: KithPersonInput): Promise<SiteAccount> {
        fromKith(props)
        return { held: (await accountsOfKith(sql, input, naming)).length > 0, url: accountPage }
      },
      async campaign(copy: CampaignCopy): Promise<CopyAnswer> {
        fromKith(props)
        return takeCopy(site, copy)
      },
      link: (ask): Promise<SiteLinkAnswer> =>
        kithSiteAnswer(props, 'link', () => provide(site, ask)),
      characters: input => kithSiteAnswer(props, 'characters', () => played(site, input)),
      async stopped(input): Promise<StoppedAnswer> {
        fromKith(props)
        return stopped(site, input)
      }
    }),
    check: () => checkKithCopies(kith, kept)
  }

  async function handOver(
    id: string,
    { accountId, viewer }: Starter,
    to: string
  ): Promise<NotChangedOnKith | null> {
    const now = await site.read(id)
    if (now === null || now.gm !== accountId) return NOT_ITS_GM
    if (!now.players.includes(to)) return NOT_IN_IT
    let unknown = false
    const answer = await self.change(id, { viewer, gms: true }, async copy => {
      const person = await personOn(copy, to)
      unknown = person === null
      return person === null ? null : { change: 'hand-over', person }
    })
    if (unknown) return UNKNOWN_TO_KITH
    if (answer === 'done') {
      // Kith has done it, though writing its copy here may have been cut short: once more, then
      // the nightly check or its next copy does it.
      if ((await site.read(id))?.gm !== accountId) return null
      await self.settle(id).catch(() => undefined)
      return (await site.read(id))?.gm === accountId ? NOT_HERE_YET : null
    }
    if (answer !== 'alone') return answer
    // Made on Kith for its old GM and never linked: that one goes, and its new GM's is made.
    await dropAsked(id, viewer)
    await site.handOver(id, {
      accountId: to,
      name: (await namedAccount(site, to)).name ?? SOMEONE
    })
    await linkOnKith(kith, kept, id, { retry: null })
    return null
  }

  /** The Kith campaign made for `id`, whose GM never signed in there to have it linked, goes. */
  async function dropAsked(id: string, viewer: string): Promise<boolean> {
    const asked = (await rowOf(sql, id))?.asked_id ?? null
    if (asked === null) return false
    await goneOnKith(kith, viewer, asked)
    await sql.run('update kith_campaigns set asked_id = null where id = ?', id)
    return true
  }

  /** `done` once it is off their account on Kith, null for one that is not on Kith for them. */
  async function givenUp(
    id: string,
    viewer: string,
    heirs: readonly string[]
  ): Promise<'done' | null | NotChangedOnKith> {
    for (const accountId of heirs) {
      const answer = await self.change(id, { viewer }, async copy => {
        const person = await personOn(copy, accountId)
        return person === null ? null : { change: 'hand-over', person }
      })
      if (answer === 'done') return 'done'
      // Linked there no more, it is the site's own to hand on.
      if (answer !== 'alone' && answer.why === 'gone') return null
      // Its no is that this one can't take it: the next may.
      if (answer !== 'alone' && answer.why !== 'refused') return answer
    }
    if (await dropAsked(id, viewer)) return null
    const answer = await self.change(id, { viewer }, () => ({ change: 'delete' }))
    if (answer === 'done') {
      // Still played here, its new GM may link it anew.
      await letGo(site, id, { again: true })
      return 'done'
    }
    if (answer === 'alone') return null
    // They don't run it there, or have no account there: nothing of theirs to let go. Any other
    // no may pass, and deleting them now would leave the campaign theirs on Kith.
    return NOT_THEIRS.has(answer.code ?? '') ? null : answer
  }
  return self
}

/** `KithSite.characters`: throws when it can't say, as an empty answer says nobody has one. */
async function played(site: CampaignSite, raw: unknown) {
  const asked = charactersOf(raw)
  if (asked === null) throw new Error('ill-formed')
  for (const id of await linkedTo(site.sql, asked.kithCampaignId)) {
    if ((await site.read(id))?.siteCampaignId !== asked.siteCampaignId) continue
    if (await isAway(site.sql, id)) throw new Error('that campaign is hidden')
    const characters = []
    for (const { accountId, name, sheetUrl } of await site.characters(id)) {
      const { person } = await namedAccount(site, accountId)
      if (person !== null) characters.push({ person, name, sheetUrl })
    }
    return { characters }
  }
  throw new Error('no such campaign here')
}

/**
 * `KithSite.stopped`: Kith's word on a campaign's stop sign, on what is linked to it here. Throws
 * for one that is ill-formed, or that the site could not show, so Kith tells it again.
 */
async function stopped(site: CampaignSite, raw: unknown): Promise<StoppedAnswer> {
  const { sql, naming, stops } = site
  const told = stoppedOf(raw)
  if (told === null) throw new Error('not a stop sign')
  const named = (names: readonly string[]) => accountsOfKith(sql, names, naming)
  const up = await Promise.all(
    told.up.map(async ({ id, name, names, gm }) => ({
      id,
      name,
      accounts: await named(names),
      gms: await named(gm)
    }))
  )
  const ids = await linkedTo(sql, told.kithCampaignId)
  const lifted = await Promise.all(
    ids.map(async id => {
      const now = await site.read(id)
      if (now === null) return []
      const heard = { rev: told.rev, up }
      if ('hear' in stops) return stops.hear(id, heard)
      return hearInStore(stops, id, heard, [...(now.gm === null ? [] : [now.gm]), ...now.players])
    })
  )
  return { ok: true, lifted: [...new Set(lifted.flat())] }
}

/** The site's campaigns as `linkOnKith`, `changeOnKith` and `checkKithCopies` reach them. */
function keptOn(site: CampaignSite): KeptCampaigns {
  const { sql } = site
  const after = site.waitUntil && ((work: Promise<unknown>) => site.waitUntil?.(work))
  return {
    sql,
    async all() {
      // In no order, so a night that can't reach them all misses others the next.
      const rows = await sql.all<{ id: string }>(
        'select id from kith_campaigns where kith_campaign_id is not null order by random()'
      )
      return rows.map(row => row.id)
    },
    linkOf: async id => (await rowOf(sql, id))?.kith_campaign_id ?? null,
    held: id => heldOf(sql, id),
    // Kith sends each change until it is answered, so what is left for after is never lost.
    take: copy => takeCopy(site, copy, Date.now(), after),
    settle: id => settleCopy(site, id),
    letGo: id => letGo(site, id),
    async toLink(id) {
      const campaign = await site.read(id)
      const side = await sideOf(site, id)
      if (campaign === null || side === null || campaign.gm === null) return null
      const name = campaign.name.trim()
      const { person: gm } = await namedAccount(site, campaign.gm)
      if (name === '' || gm === null) return null
      const row = await rowOf(sql, id)
      const linked = row?.kith_campaign_id ?? null
      // Asked for once already, or taken off Kith: Kith links it itself, or never.
      if (row !== null && linked === null)
        if (row.asked_id !== null || row.taken_off !== null || row.let_alone === 1) return null
      const start = await sql.first<{ picked: string }>(
        `select kith_campaign_id as picked from kith_starts
         where account_id = ? and site_campaign_id = ?`,
        campaign.gm,
        campaign.siteCampaignId
      )
      return {
        siteCampaignId: campaign.siteCampaignId,
        name,
        gm,
        linked,
        picked: start?.picked ?? null,
        site: side
      }
    },
    async waits(id, campaignId) {
      if ((await site.read(id)) === null) return false
      await sql.run(
        `insert into kith_campaigns (id, asked_id) values (?, ?)
         on conflict (id) do update set asked_id = excluded.asked_id
         where kith_campaigns.kith_campaign_id is null`,
        id,
        campaignId
      )
      return true
    },
    async dropPick(id) {
      const campaign = await site.read(id)
      if (campaign !== null)
        await sql.run('delete from kith_starts where site_campaign_id = ?', campaign.siteCampaignId)
    }
  }
}
