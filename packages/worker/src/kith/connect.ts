// What a game site does with its campaigns, all of it: the one object every route, room and nightly
// job of a site goes through (see ./index.ts). A campaign Kith keeps is changed there first and here
// by the copy it answers with, so while Kith can't be reached nothing changes; any other is the
// site's own, and its `CampaignSite` changes it. Everything that won't do what it was asked throws a
// `CampaignRefusal`.
import type { CampaignChange, CampaignCopy } from '@kithtown/client'
import type { CampaignSafety, WaitingItem } from '@kithtown/core/kith'
import { bringer, type KithBrought } from './bring'
import { type CampaignStop, campaignStop } from './campaign-stop'
import { type CampaignParts, campaignParts } from './campaigns'
import type { KithSite, KithSiteProps } from './entrypoint'
import { siteGateway } from './gateway'
import { type CampaignHearing, isHearBy, kithHearing } from './hearing'
import { kithInbox, siteFollows } from './inbox'
import type { NotChangedOnKith } from './keep'
import { outOfCampaign } from './out'
import { type SitePlay, type ToldKith, tellPlayed } from './played'
import { type KithSideOf, readKithTable } from './read'
import {
  CampaignRefusal,
  type CampaignRefusalCode,
  KithRefusal,
  type KithRefusalCode,
  ProvisionRefusal
} from './refusal'
import { kithSafety, safetyChangeOf } from './safety'
import { answerKithSession, forgetKithCharacters, KITH_INTENTS, type KithIntent } from './session'
import type { CampaignSite, HeldCopy, KithCaller, SiteCampaign } from './site'
import { cutName, namedAccount, rowOf, SOMEONE } from './site'
import { KithStartRefusal, type KithStartRefusalCode } from './start'
import type { KithStart } from './starting'
import { unpressedIn } from './stop-store'
import { answerKithWiki } from './wiki'

export type { KithBrought } from './bring'

/** A request's `waitUntil`: work that outlives its answer. */
export type WaitUntil = (work: Promise<unknown>) => void

/** What somebody starts: a new campaign, or the one they picked on Kith. */
export interface ToStart {
  /** Its id, the same one when the same press is tried again. Default a new one. */
  readonly id?: string | undefined
  readonly name?: string | undefined
  /** The Kith campaign they picked for it, whose name it takes. */
  readonly picked?: string | undefined
}

/** A site's campaigns. `id` is the site's own key for one, and `me` whoever asks. */
export interface KithCampaigns {
  /** The Kith campaign it is linked to, or null. */
  linkOf(id: string): Promise<string | null>
  /** Kith's copy of it here, or null when it is the site's own. */
  held(id: string): Promise<HeldCopy | null>
  /** Whether it is hidden with its Kith campaign just now. */
  isAway(id: string): Promise<boolean>
  /** What they are in it, or null: in no such campaign, or it is hidden. */
  role(me: KithCaller, id: string): Promise<'gm' | 'player' | null>
  /** Its players with no account here yet, by Kith's `person` for each. */
  waiting(id: string): Promise<readonly { readonly person: string; readonly name: string }[]>

  /** Whether they may start one, and what they could link it to. `link`: they say yes to keeping campaigns on Kith. */
  look(me: KithCaller, options?: { link?: boolean }): Promise<KithStart>
  /** Refuses unless they may start one just now. */
  mayStart(me: KithCaller): Promise<void>
  /** Start one, on Kith too, and answer its key. */
  start(me: KithCaller, about: ToStart): Promise<string>
  /**
   * Start one the site makes its own way: `make` makes it under the id it is given, named `name`
   * where they picked one, and leaves one there already as it is. Link it next ({@link link}).
   */
  startWith<Made>(
    me: KithCaller,
    about: { readonly id: string; readonly picked?: string | undefined },
    make: (siteCampaignId: string, name: string | null) => Promise<Made>
  ): Promise<Made>
  /** Link it as its GM: never throws. `alone`: it is the site's own for now. */
  link(
    id: string,
    options?: { pick?: string | undefined; retry?: number | null }
  ): Promise<'linked' | 'alone' | 'away'>

  /** What an invite is for, and whether they (null for nobody signed in) are in it already. */
  invited(
    code: string,
    me: KithCaller | null
  ): Promise<{ readonly name: string; readonly gmName: string; readonly joined: boolean }>
  /** They join by an invite, Kith's or the site's own. `joined`: they were not in it before. */
  join(me: KithCaller, code: string): Promise<{ readonly id: string; readonly joined: boolean }>
  /** A player leaves. */
  leave(me: KithCaller, id: string): Promise<void>
  /** Its GM takes off a player: an account here, or Kith's `person` for one still waiting. */
  remove(me: KithCaller, id: string, who: string): Promise<void>
  /** Its GM renames it. */
  rename(me: KithCaller, id: string, name: string): Promise<void>
  /** Its GM hands it to account `to`, one of its players, and plays in it from now. */
  handOver(me: KithCaller, id: string, to: string): Promise<void>
  /** Its invite code, for its GM. */
  invite(me: KithCaller, id: string): Promise<string>
  /** A new one: the old one stops working. */
  newInvite(me: KithCaller, id: string): Promise<string>
  /** Its GM deletes it, hidden or not. */
  end(me: KithCaller, id: string): Promise<void>
  /** It is the site's own from now; `again`, it may be linked again as a new one. */
  letGo(id: string, options?: { again?: boolean }): Promise<void>
  /** It just gained something its players own: handed back while it is hidden. */
  closeIfAway(id: string): Promise<void>

  /**
   * Its Kith side, for somebody in it. As its GM looks, one not on Kith yet is asked for again and
   * Kith's Discord channel is followed, after the answer with `waitUntil`.
   */
  side(me: KithCaller, id: string, waitUntil?: WaitUntil): Promise<KithSideOf>
  /**
   * Its GM links one that is the site's own, also one they took off Kith or Kith let go: that is
   * their yes to keeping campaigns there, as with `look`'s `link`.
   */
  bring(me: KithCaller, id: string): Promise<KithBrought>
  /**
   * How they hear about sessions away from their Inbox on Kith, once `by` (what a page sent) is
   * kept. `timezone`: their browser's. Null for one not on Kith, where nobody is told anything.
   */
  hearing(
    me: KithCaller,
    id: string,
    by?: unknown,
    timezone?: unknown
  ): Promise<CampaignHearing | null>
  /** What waits in their Inbox on Kith, newest first. None while Kith is away. Never throws. */
  inbox(me: KithCaller): Promise<readonly WaitingItem[]>
  /** In, maybe or out for its next session; its side after it. */
  answer(me: KithCaller, id: string, sessionId: string, intent: unknown): Promise<KithSideOf>
  /** For its GM: its players who are out of the session being played now, or null for one not on Kith. */
  out(me: KithCaller, id: string, now?: number): Promise<readonly string[] | null>
  /**
   * The site saw its group play, once they have stopped: a session nobody put on Kith's calendar is
   * written down there, and its GM asked for a recap. Never throws: tell it again on `away`.
   */
  played(id: string, play: SitePlay): Promise<ToldKith>
  /** Its safety tools once `change` (a `SafetyChange` a page sent) is made; null for one not on Kith. Log none of it. */
  safety(me: KithCaller, id: string, change?: unknown): Promise<CampaignSafety | null>
  /** Its wiki's request, answered. */
  wiki(me: KithCaller, id: string, request: Request): Promise<Response>
  /** Its stop sign, on a site that keeps it in `stopsInD1`; undefined on one whose live rooms do. */
  readonly stop?: CampaignStop | undefined

  /** Somebody signed in: in the campaigns whose copy was waiting for them. Whether there were any. Never throws. */
  comeIn(accountId: string): Promise<boolean>
  /**
   * Before an account goes: each of `ids` Kith keeps is handed there to the first of its `heirs`
   * Kith takes, or let go there as if deleted.
   */
  giveUp(
    me: KithCaller,
    ids: readonly string[],
    heirs: (id: string) => Promise<readonly string[]>
  ): Promise<void>
  /**
   * Before an account goes, all of it: of `ids`, every campaign they are in, each they run is
   * handed to whoever has played it longest, or deleted with nobody to, and they leave the rest.
   */
  closeAccount(me: KithCaller, ids: readonly string[]): Promise<void>
  /** An account is deleted here: what is kept of it goes. */
  forgetAccount(accountId: string): Promise<void>
  /** Before an account goes: its characters, by these names, come off Kith. */
  forgetCharacters(me: KithCaller, names: readonly string[]): Promise<void>

  /** Kith's calls, for {@link kithEntrypoint}: `props` are its binding's. */
  calls(props: KithSiteProps | undefined, accountPage: string): KithSite
  /** Once a night: every copy against Kith's own. How many differed. Never throws. */
  check(): Promise<number>
}

const START: Record<KithStartRefusalCode, CampaignRefusalCode> = {
  away: 'startAway',
  notLinked: 'linkFirst',
  unknown: 'noAccount',
  notFree: 'notFree',
  unsure: 'startUnsure'
}
const KITH: Record<Exclude<KithRefusalCode, 'kith'>, CampaignRefusalCode> = {
  unreachable: 'unreachable',
  notLinked: 'notLinked',
  notNext: 'notNext'
}

/** Keep a site's campaigns on Kith: `site` is what is its own, over `KITH_CAMPAIGNS_SQL`'s tables. */
export function kithCampaigns(site: CampaignSite): KithCampaigns {
  const { sql, kith } = site
  const parts: CampaignParts = campaignParts(site)
  const runner = site.runner ?? 'GM'

  /** A refusal in the site's words, else the kit's. */
  const no = (code: CampaignRefusalCode): CampaignRefusal => {
    const own = site.words?.[code]
    if (own !== undefined) return new CampaignRefusal(code, own)
    const { message } = new CampaignRefusal(code)
    return new CampaignRefusal(code, message.replace(/\bGM\b/g, runner))
  }
  const notChanged = ({ why, says, message, status }: NotChangedOnKith): CampaignRefusal =>
    why === 'refused' && says === undefined
      ? new CampaignRefusal('refused', message, status)
      : no(says ?? (why as CampaignRefusalCode))
  const refused = (error: unknown): unknown => {
    if (error instanceof KithStartRefusal) return no(START[error.code])
    if (error instanceof ProvisionRefusal) return new CampaignRefusal('full', error.message)
    if (!(error instanceof KithRefusal)) return error
    if (error.code !== 'kith') return no(KITH[error.code])
    // Never Kith's "Sign in first" to somebody signed in here, whom it has never met.
    return error.status === 401
      ? no('unmet')
      : new CampaignRefusal('refused', error.message, error.status)
  }
  const inWords = <T>(work: Promise<T>): Promise<T> =>
    work.catch(error => {
      throw refused(error)
    })
  /** Finished though the page closes, so what Kith changed is changed here too. */
  const finished = <T>(work: Promise<T>): Promise<T> => {
    site.waitUntil?.(work.catch(() => undefined))
    return work
  }

  const starter = (me: KithCaller) => ({ accountId: me.accountId, viewer: me.discordId })
  const isIn = (campaign: SiteCampaign | null, { accountId }: KithCaller): boolean =>
    campaign !== null && (campaign.gm === accountId || campaign.players.includes(accountId))
  async function inIt(me: KithCaller, id: string): Promise<SiteCampaign> {
    const campaign = await site.read(id)
    if (campaign === null || !isIn(campaign, me)) throw no('missing')
    return campaign
  }
  async function runs(me: KithCaller, id: string): Promise<SiteCampaign> {
    const campaign = await inIt(me, id)
    if (campaign.gm !== me.accountId) throw no('notGm')
    return campaign
  }

  /** Ask Kith for a change, and take the copy it answers: `alone`, the site makes it itself. */
  async function ask(
    me: KithCaller,
    id: string,
    change: (copy: CampaignCopy) => CampaignChange | null | Promise<CampaignChange | null>,
    options: { gms?: boolean } = {}
  ): Promise<'done' | 'alone'> {
    const asked = await parts.change(id, { viewer: me.discordId, ...options }, change)
    if (typeof asked === 'string') return asked
    throw notChanged(asked)
  }

  /** Best effort: a miss never undoes the leaving or the joining it goes with. */
  const noteOff = (id: string, accountId: string, back?: 'back'): Promise<void> =>
    parts
      .cameOff(id, accountId, back)
      .catch(error =>
        console.warn(`[kith] a player off ${id} was not ${back ? 'cleared' : 'noted'}`, error)
      )

  const unpressed = (id: string, accountId: string): Promise<void> =>
    unpressedIn(site.stops, id, [accountId])

  async function ended(me: KithCaller, id: string): Promise<void> {
    await parts.forget(id, me.discordId, () => site.end(id, me))
    if (!('hear' in site.stops)) await site.stops.drop(id)
  }

  /** Its own code, where Kith has none for it. */
  const ownCode = (me: KithCaller, id: string): Promise<string> => {
    if (site.invites === undefined) throw no('noInvite')
    return site.invites.code(id, me)
  }

  async function invite(me: KithCaller, id: string): Promise<string> {
    await runs(me, id)
    if ((await parts.linkOf(id)) === null) return ownCode(me, id)
    // Linked before this site kept copies: it gets its first now, or with Kith's hourly run.
    if ((await parts.held(id)) === null && (await parts.link(id, { retry: null })) === 'away')
      throw no('away')
    const held = await parts.held(id)
    if (held === null) return ownCode(me, id)
    if (held.copy.invite === null) throw no('noInvite')
    return held.copy.invite
  }

  async function giveUp(
    me: KithCaller,
    ids: readonly string[],
    heirs: (id: string) => Promise<readonly string[]>
  ): Promise<void> {
    const answer = await parts.giveUp(starter(me), ids, heirs)
    if (answer !== null) throw answer.partWay ? no('partWay') : notChanged(answer)
  }

  async function side(
    me: KithCaller,
    id: string,
    waitUntil: WaitUntil | undefined = site.waitUntil && (work => site.waitUntil?.(work))
  ): Promise<KithSideOf> {
    const later = async (work: Promise<unknown>): Promise<void> => {
      if (waitUntil === undefined) await work
      else waitUntil(work)
    }
    const campaign = await inIt(me, id)
    const gm = campaign.gm === me.accountId
    let row = await rowOf(sql, id)
    if (row !== null && row.kith_campaign_id === null) {
      if (row.taken_off !== null) return { campaignId: null, table: null, off: true }
      if (row.let_alone === 1) return { campaignId: null, table: null }
    }
    // Kith may have been away when it was asked for: asked again as its GM looks.
    if (gm && (row === null || (row.kith_campaign_id ?? row.asked_id) === null)) {
      if (!(await site.stillNaming?.(id)))
        // Once: its page asks again as long as it is open.
        await later(parts.link(id, { retry: null }))
      if (waitUntil === undefined) row = await rowOf(sql, id)
    }
    const campaignId = row?.kith_campaign_id ?? null
    if (campaignId === null) return { campaignId, table: null, why: 'setup' }
    const held = gm ? await parts.held(id) : null
    // Another campaign may have let go of its channel since.
    if (held !== null) await later(parts.channel(id, held.copy.channel))
    if (kith === undefined) return { campaignId, table: null, why: 'away' }
    const got = await readKithTable(siteGateway(kith, me.discordId), campaignId)
    if (got === 'away') return { campaignId, table: null, why: 'away' }
    if (got === 'refused') return { campaignId, table: null, why: 'unseated' }
    return { campaignId, table: got, ...(await siteFollows(sql, got)) }
  }

  const brought = bringer({ sql, parts, starter, side, no })

  return {
    linkOf: parts.linkOf,
    held: parts.held,
    isAway: parts.isAway,
    async role(me, id) {
      const [campaign, away] = await Promise.all([site.read(id), parts.isAway(id)])
      if (campaign === null || away || !isIn(campaign, me)) return null
      return campaign.gm === me.accountId ? 'gm' : 'player'
    },
    async waiting(id) {
      const held = await parts.held(id)
      return (held?.waiting ?? []).map(({ person, name }) => ({ person, name }))
    },

    look: (me, options) => inWords(parts.look(starter(me), options)),
    mayStart: me => inWords(parts.mayStart(starter(me))),
    startWith: (me, { id, picked }, make) =>
      inWords(parts.start(starter(me), { siteCampaignId: id, picked }, make)),
    start(me, { id, name = '', picked }) {
      const typed = cutName(name, site.nameMax)
      const newId = () => site.newId?.() ?? crypto.randomUUID()
      const gm = { accountId: me.accountId, name: me.name?.trim() || SOMEONE }
      const work = async () => {
        if (typed === '' && picked === undefined && !site.unnamed) throw no('noName')
        const about = { siteCampaignId: id ?? newId(), picked }
        const made = await parts.start(starter(me), about, async (siteCampaignId, theirs) => {
          const campaign = { siteCampaignId, name: theirs ?? typed, gm }
          // Made before and deleted since: this press is for another.
          return (
            (await site.make(campaign)) ??
            (await site.make({ ...campaign, siteCampaignId: newId() }))
          )
        })
        if (made === null) throw no('deleted')
        // One that could not be linked now is linked by Kith's own hourly look.
        await parts.link(made, { pick: picked, retry: null })
        return made
      }
      return finished(inWords(work()))
    },
    link: parts.link,

    async invited(code, me) {
      const { id } = await codeOf(code)
      const [campaign, away] =
        id === null ? [null, false] : await Promise.all([site.read(id), parts.isAway(id)])
      if (campaign === null || away) throw no('badInvite')
      const gm = campaign.gm === null ? null : (await namedAccount(site, campaign.gm)).name
      return {
        name: campaign.name,
        gmName: gm ?? SOMEONE,
        joined: me !== null && isIn(campaign, me)
      }
    },
    async join(me, raw) {
      const code = raw.trim()
      const { id, own } = await codeOf(code)
      if (id === null) throw no('badInvite')
      const here = async () => isIn(await site.read(id), me)
      const [away, link, campaign] = await Promise.all([
        parts.isAway(id),
        parts.linkOf(id),
        site.read(id)
      ])
      if (away) throw no('badInvite')
      const already = isIn(campaign, me)
      if (already && (link !== null || campaign?.gm === me.accountId)) return { id, joined: false }
      const work = async () => {
        // The site's own code is not one Kith knows: it takes the site's word for it.
        const join = { change: 'join', ...(own ? {} : { invite: code }) } as const
        if (link === null || (await ask(me, id, () => join)) === 'alone') {
          if (site.invites === undefined) throw no('badInvite')
          await site.invites.seat(id, me, own ? code : null)
          // A removal here no longer stands: after the answer, where the site can.
          const back = noteOff(id, me.accountId, 'back')
          if (site.waitUntil) site.waitUntil(back)
          else await back
          return { id, joined: !already }
        }
        // In it there all along, but not here (a new account, say): the copy is the one held already.
        if (!(await here())) await parts.settle(id)
        if (!(await here())) throw no('behind')
        return { id, joined: true }
      }
      return finished(work())
    },
    async leave(me, id) {
      const campaign = await inIt(me, id)
      if (campaign.gm === me.accountId) throw no('gmStays')
      const work = async () => {
        // Kith keeps who was in one that has ended: they come off it here alone, noted first, so
        // that no copy that comes meanwhile seats them again.
        let over = false
        const asked = await ask(me, id, copy => {
          over = copy.state === 'ended'
          return over ? null : { change: 'leave' }
        })
        if (asked === 'alone' && over) await noteOff(id, me.accountId)
        try {
          if (asked === 'alone' || isIn(await site.read(id), me))
            await site.unseat(id, me.accountId, me)
        } catch (error) {
          if (asked === 'alone' && over) await noteOff(id, me.accountId, 'back')
          throw error
        }
        await unpressed(id, me.accountId)
      }
      return finished(work())
    },
    async remove(me, id, who) {
      const campaign = await runs(me, id)
      if (who === me.accountId) throw no('gmStays')
      const here = campaign.players.includes(who)
      const work = async () => {
        // Noted before Kith is asked, whose copy may come first and says only that they are gone.
        if (here) await noteOff(id, who)
        try {
          const asked = await ask(me, id, async copy => {
            // Its roster there stays as it was: they come off here alone.
            if (copy.state === 'ended' && here) return null
            const person = await parts.personOn(copy, who)
            return person === null ? null : { change: 'remove', person }
          })
          if (asked === 'alone') await site.unseat(id, who, me)
        } catch (error) {
          // Not known to be made, a copy may still take them off: then the note stands.
          if (here && !(error instanceof CampaignRefusal && error.code === 'unsure'))
            await noteOff(id, who, 'back')
          throw error
        }
        await unpressed(id, who)
      }
      return finished(work())
    },
    async rename(me, id, raw) {
      await runs(me, id)
      const name = cutName(raw, site.nameMax)
      if (name === '') throw no('noName')
      const work = async () => {
        const asked = await ask(me, id, () => ({ change: 'rename', name }), { gms: true })
        if (asked === 'alone') await site.rename(id, name, me)
      }
      return finished(work())
    },
    async handOver(me, id, to) {
      await runs(me, id)
      const work = async () => {
        const answer = await parts.handOver(id, starter(me), to)
        if (answer !== null) throw notChanged(answer)
      }
      return finished(work())
    },
    invite,
    async newInvite(me, id) {
      await runs(me, id)
      const work = async () => {
        let replaced: string | null = null
        const asked = await ask(me, id, ({ invite: old }) => {
          replaced = old
          return { change: 'new-invite', replaces: old }
        })
        if (asked === 'alone') {
          if (site.invites === undefined) throw no('noInvite')
          return site.invites.renew(id, me)
        }
        const now = await invite(me, id)
        if (now === replaced) throw no('behindInvite')
        return now
      }
      return finished(work())
    },
    async end(me, id) {
      const { gm } = await inIt(me, id)
      // Its players are told nothing of a hidden one.
      if (gm !== me.accountId) throw no((await parts.isAway(id)) ? 'missing' : 'notGm')
      const work = async () => {
        // The site's own from here, so an ending cut short is tried again without Kith.
        if ((await ask(me, id, () => ({ change: 'delete' }))) === 'done') await parts.letGo(id)
        await ended(me, id)
      }
      return finished(work())
    },
    letGo: parts.letGo,
    closeIfAway: parts.closeIfAway,

    side,
    async bring(me, id) {
      await runs(me, id)
      return finished(inWords(brought(me, id)))
    },
    async hearing(me, id, by, timezone) {
      if (by !== undefined && !isHearBy(by)) throw no('badWay')
      await inIt(me, id)
      if ((await parts.linkOf(id)) === null) return null
      return inWords(kithHearing(kith, me.discordId, by, timezone))
    },
    inbox: me => kithInbox(kith, me.discordId),
    async answer(me, id, sessionId, intent) {
      if (typeof intent !== 'string' || !KITH_INTENTS.has(intent)) throw no('badAnswer')
      await inIt(me, id)
      const campaignId = await parts.linkOf(id)
      const table = await inWords(
        answerKithSession(kith, me.discordId, campaignId, sessionId, intent as KithIntent)
      )
      return { campaignId, table }
    },
    async out(me, id, now) {
      await runs(me, id)
      return inWords(outOfCampaign(site, parts, me.discordId, id, now))
    },
    played: (id, play) => tellPlayed(site, parts, id, play),
    async safety(me, id, raw) {
      await inIt(me, id)
      const change = raw == null ? null : safetyChangeOf(raw)
      if (raw != null && change === null) throw no('badLine')
      const campaignId = await parts.linkOf(id)
      if (campaignId === null && change === null) return null
      return inWords(kithSafety(kith, me.discordId, campaignId, change))
    },
    async wiki(me, id, request) {
      await inIt(me, id)
      const campaignId = await parts.linkOf(id)
      return answerKithWiki(request, { kith, viewer: me.discordId, campaignId, runner })
    },
    stop:
      'hear' in site.stops
        ? undefined
        : campaignStop({ stops: site.stops, kith, linkOf: parts.linkOf, inIt, no, finished }),

    comeIn: parts.comeIn,
    giveUp,
    async closeAccount(me, ids) {
      const now = await Promise.all(ids.map(async id => [id, await site.read(id)] as const))
      const theirs = now.filter(([, one]) => one?.gm === me.accountId).map(([id]) => id)
      const heirs = async (id: string) => (await site.read(id))?.players ?? []
      await giveUp(me, theirs, heirs)
      for (const id of ids) {
        const campaign = await site.read(id)
        if (campaign === null) continue
        // One Kith doesn't keep, or let go of: the site's own to hand on.
        const mine = campaign.gm === me.accountId
        const [heir] = campaign.players
        if (mine && heir === undefined) {
          await ended(me, id)
          continue
        }
        if (mine && heir !== undefined) {
          const { name } = await namedAccount(site, heir)
          await site.handOver(id, { accountId: heir, name: name ?? SOMEONE })
        }
        // Off it before it is linked for its new GM, or Kith would have them play in it.
        await site.unseat(id, me.accountId, me)
        await unpressed(id, me.accountId)
        if (mine) await parts.link(id, { retry: null })
      }
      await parts.forgetAccount(me.accountId)
    },
    forgetAccount: parts.forgetAccount,
    forgetCharacters: (me, names) => inWords(forgetKithCharacters(kith, me.discordId, names)),

    calls: parts.calls,
    check: parts.check
  }

  /** The campaign a code is to, hidden or not, and whether the code is the site's `own`. */
  async function codeOf(code: string): Promise<{ id: string | null; own: boolean }> {
    const [ours, theirs] = await Promise.all([site.invites?.of(code), parts.ofInvite(code)])
    return { id: ours ?? theirs, own: ours != null }
  }
}
