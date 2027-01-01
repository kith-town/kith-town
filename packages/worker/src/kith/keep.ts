// The campaigns a site keeps copies of: linked, changed and checked the same way on every site
// (see ./index.ts). A site says how it stores them (`KeptCampaigns`); the order of the steps, what
// is asked again and what each of Kith's answers means are here.
import type {
  CampaignChange,
  CampaignCopy,
  CopyAnswer,
  KithBinding,
  SiteCampaignBody
} from '@kithtown/client'
import type { Sql } from '../d1/sql'
import { reportError } from '../errors/server'
import { kithKnows } from './accounts'
import { askKithChange, newestCopy } from './copy'
import { siteGateway } from './gateway'
import { readKithTable } from './read'
import type { CampaignRefusalCode } from './refusal'
import { kithCampaignName, kithSaidNo } from './start'

/** What a site has of a campaign as it is linked: its page, the most players it takes, and who plays. */
export type SiteSide = NonNullable<SiteCampaignBody['site']>

/** A copy the site holds, by the link and number it came with. */
export interface KeptCopy {
  readonly link: string
  readonly number: number
  readonly copy: CampaignCopy
}

/** A campaign of the site's as it is now, for Kith to link. */
export interface CampaignToLink {
  /** What Kith knows it by on this site: the id in its address. */
  readonly siteCampaignId: string
  readonly name: string
  /** Who runs it, as Kith names people: their Discord id, or `account:<Kith account>`. */
  readonly gm: string
  /** The Kith campaign it is linked to already, from before it had a copy. */
  readonly linked: string | null
  /** The Kith campaign its GM picked for it, if they did. */
  readonly picked: string | null
  readonly site: SiteSide
}

/**
 * How a site keeps its linked campaigns, for {@link linkOnKith}, {@link changeOnKith} and
 * {@link checkKithCopies}. `id` is the site's own key for one, whatever its tables use; only
 * `siteCampaignId` ever reaches Kith.
 */
export interface KeptCampaigns {
  /** The database its accounts are in. */
  readonly sql: Sql
  /** Every campaign here that is linked, in no order. */
  all(): Promise<readonly string[]>
  /** The Kith campaign `id` is linked to, or null. */
  linkOf(id: string): Promise<string | null>
  /** The newest copy of it here, or null. */
  held(id: string): Promise<KeptCopy | null>
  /** Take a copy, as `KithSite.campaign` does. */
  take(copy: CampaignCopy): Promise<CopyAnswer>
  /** Write the copy held into the campaign again, and say what of it was amiss. Null without one. */
  settle(id: string): Promise<{ readonly changed: readonly string[] } | null>
  /** Kith has it linked no more: it is the site's own from now, as it stands. */
  letGo(id: string): Promise<void>
  /** It as it is now, or null where it is not to be linked: deleted, unnamed, taken off Kith. */
  toLink(id: string): Promise<CampaignToLink | null>
  /**
   * Kith made `kithCampaignId` for it, and links the two once its GM signs in there. False when
   * the campaign was deleted here meanwhile: Kith is told, and its own goes too.
   */
  waits(id: string, kithCampaignId: string): Promise<boolean>
  /** Kith won't link the campaign its GM picked: forget the pick. */
  dropPick?(id: string): Promise<void>
}

/** How long a new campaign's link waits before its one retry. */
const RETRY_MS = 3_000

/**
 * Link campaign `id` as its GM, unless Kith's copy of it is here already:
 *
 *   - `linked`: it has its copy;
 *   - `alone`: it is the site's own for now (its GM is nobody Kith knows or has not signed in
 *     there, or Kith won't link it);
 *   - `away`: Kith could not say.
 *
 * `pick` is the Kith campaign its GM picked just now, over any `toLink` says; one Kith won't link
 * is let go, and Kith makes a new one. `retry`: how long until it is asked once more, or null for
 * not at all. Never throws.
 */
export async function linkOnKith(
  kith: KithBinding | undefined,
  site: KeptCampaigns,
  id: string,
  { pick, retry = RETRY_MS }: { pick?: string | undefined; retry?: number | null } = {}
): Promise<'linked' | 'alone' | 'away'> {
  if (kith === undefined) return 'away'
  let failed: unknown
  let picks = true
  // What Kith was first told it is called: an ask whose answer was lost may have made it so.
  let told: string | undefined
  const tries = retry === null ? [0] : [0, retry]
  while (tries.length > 0) {
    const pause = tries.shift() ?? 0
    if (pause > 0) await new Promise(resolve => setTimeout(resolve, pause))
    let picked: string | null = null
    try {
      if ((await site.held(id)) !== null) return 'linked'
      // Read again each time: it may have been renamed, deleted or linked since.
      const now = await site.toLink(id)
      if (now === null || !(await kithKnows(site.sql, now.gm))) return 'alone'
      picked = now.linked === null && picks ? (pick ?? now.picked) : null
      told ??= now.name
      return await linkAs(kith, site, id, now, picked, told)
    } catch (error) {
      failed = error
      console.warn(`[kith] ${id} was not linked`, error)
      if (!kithSaidNo(error)) continue
      // Refused, asking the same again changes nothing: without the pick, it is another ask.
      if (picked === null) return 'alone'
      picks = false
      await site.dropPick?.(id).catch(late => reportError(late, { where: 'kith.link', id }))
      tries.unshift(0)
    }
  }
  if (retry !== null) reportError(failed, { where: 'kith.link', id })
  return 'away'
}

async function linkAs(
  kith: KithBinding,
  site: KeptCampaigns,
  id: string,
  { siteCampaignId, name, gm, linked, site: side }: CampaignToLink,
  picked: string | null,
  told: string
): Promise<'linked' | 'alone'> {
  const campaignId = linked ?? picked
  const asked = {
    siteCampaignId,
    name: kithCampaignName(name),
    ...(campaignId === null ? {} : { campaignId }),
    site: side
  }
  const answer = await siteGateway(kith, gm).siteCampaign(asked)
  const { copy } = answer
  if (copy === undefined) {
    if (!(await site.waits(id, answer.campaignId))) await goneOnKith(kith, gm, answer.campaignId)
    return 'alone'
  }
  // Renamed here while Kith was answering, before there was anything to rename there.
  const typed = (await site.toLink(id))?.name ?? name
  if ('gone' in (await site.take(copy))) {
    // Still here, it changed hands meanwhile: its new GM's to link, and Kith's not ours to delete.
    if ((await site.toLink(id)) !== null) throw new Error('changed hands as it was linked')
    const undone = await askKithChange(kith, gm, copy.link, { change: 'delete' })
    if (!undone.ok) console.warn('[kith] a deleted campaign stays there', undone.why)
    return 'alone'
  }
  if (campaignId === null && (typed !== told || typed !== name)) {
    const change = { change: 'rename', name: kithCampaignName(typed) } as const
    const renamed = await askKithChange(kith, gm, copy.link, change)
    if (!renamed.ok)
      reportError(new Error('A name typed as a campaign was linked is lost'), {
        where: 'kith.link',
        id,
        why: renamed.why
      })
    else if (renamed.copy) await site.take(renamed.copy)
  }
  return 'linked'
}

/** The site's campaign, never linked, is deleted: the one Kith made for it goes too. Never throws. */
export async function goneOnKith(
  kith: KithBinding | undefined,
  gm: string,
  kithCampaignId: string
): Promise<void> {
  if (kith === undefined) return
  await siteGateway(kith, gm)
    .siteCampaignGone(kithCampaignId)
    .catch(error =>
      console.warn('[kith] was not told of a deleted campaign', kithCampaignId, error)
    )
}

/**
 * Why a linked campaign was not changed, as {@link askKithChange} has it, and:
 *
 *   - `theirs`: Kith has somebody else running it, so its name and GM change there;
 *   - `waitlisted`: they joined, behind a full campaign.
 *
 * Kith's own no (`refused`) is always said as it is.
 */
export interface NotChangedOnKith {
  readonly why: 'away' | 'unsure' | 'refused' | 'gone' | 'theirs' | 'waitlisted'
  /** What an HTTP answer would say. */
  readonly status: number
  readonly message: string
  /** Kith's own code for its no, with `refused`. */
  readonly code?: string
  /** The {@link CampaignRefusal} it is, where `why` doesn't say. */
  readonly says?: CampaignRefusalCode
}

const STATUS = { away: 503, unsure: 504, refused: 409, gone: 409 } as const
const AWAY: NotChangedOnKith = {
  why: 'away',
  status: STATUS.away,
  message: 'Kith.town can’t be reached, so nothing was changed. Try again in a few minutes.'
}
// Kith has whoever asked running it, or the circle it is in, and yet wouldn't link it.
const UNLINKED: NotChangedOnKith = {
  why: 'refused',
  status: STATUS.refused,
  message: 'Kith.town wouldn’t link this campaign, so its name and GM change there.'
}
const THEIRS: NotChangedOnKith = {
  why: 'theirs',
  status: 409,
  message:
    'Kith.town has somebody else running this campaign, so its name and GM can only be changed there.'
}
const WAITLISTED: NotChangedOnKith = {
  why: 'waitlisted',
  status: 409,
  message:
    'The campaign is full, so you’re on its waiting list on Kith.town. It shows here once you have a seat.'
}

/**
 * Change campaign `id` as `viewer`: a linked one on Kith first, and here only by the copy Kith
 * answers with. `alone`: Kith does not keep this one, or doesn't know them, so the site makes the
 * change itself. `change` names it from the copy held, or null for one no copy can have (somebody
 * Kith has no name for). `gms`: only its GM may make it, so while Kith has the campaign and won't
 * link it for them, it is not theirs to change here.
 */
export async function changeOnKith(
  kith: KithBinding | undefined,
  site: KeptCampaigns,
  { id, viewer, gms = false }: { id: string; viewer: string; gms?: boolean },
  change: (copy: CampaignCopy) => CampaignChange | null | Promise<CampaignChange | null>
): Promise<'done' | 'alone' | NotChangedOnKith> {
  const [linked, known, kept] = await Promise.all([
    site.linkOf(id),
    kithKnows(site.sql, viewer),
    site.held(id)
  ])
  if (linked === null || !known) return 'alone'
  // Linked before the site kept copies: it gets its first now, or with Kith's hourly run.
  if (kept === null && (await linkOnKith(kith, site, id, { retry: null })) === 'away') return AWAY
  const held = kept ?? (await site.held(id))
  if (held === null) return gms ? notTheirs(kith, viewer, linked) : 'alone'
  const asked = await change(held.copy)
  if (asked === null) return 'alone'
  const answer = await askKithChange(kith, viewer, held.link, asked)
  if (!answer.ok) {
    const { why, message, code } = answer
    if (why === 'gone') {
      // Unless it was linked again while Kith was asked.
      if ((await site.held(id))?.link === held.link) await site.letGo(id)
      if (asked.change === 'delete') return 'alone'
    }
    return { why, status: STATUS[why], message, ...(code === undefined ? {} : { code }) }
  }
  if (answer.copy !== null)
    // Kith has made the change: kept here now, or when Kith sends it again.
    await site
      .take(answer.copy)
      .catch(error => reportError(error, { where: 'kith.change', id, change: asked.change }))
  return answer.outcome === 'waitlisted' ? WAITLISTED : 'done'
}

/** Linked, and Kith won't link it for them: one they can't see there is taken for gone. */
async function notTheirs(
  kith: KithBinding | undefined,
  viewer: string,
  kithCampaignId: string
): Promise<'alone' | NotChangedOnKith> {
  if (kith === undefined) return AWAY
  const got = await readKithTable(siteGateway(kith, viewer), kithCampaignId)
  if (got === 'refused') return 'alone'
  if (got === 'away') return AWAY
  return got.runs ? UNLINKED : THEIRS
}

/**
 * Once a night, each copy against the campaign on Kith itself. Kith sends every change and asks
 * until it is answered, so there should be nothing to find: what differs is put right and
 * reported. Never throws, so it is never in the way of the job it runs beside. How many differed.
 */
export async function checkKithCopies(
  kith: KithBinding | undefined,
  site: KeptCampaigns
): Promise<number> {
  if (kith === undefined) return 0
  const where = 'cron.kith'
  let differ = 0
  const say = (message: string, id: string, more: Record<string, unknown> = {}) => {
    differ++
    reportError(new Error(message), { where, id, ...more })
  }
  const check = async (id: string): Promise<void> => {
    const held = await site.held(id)
    if (held === null) return say('A campaign on Kith.town has no copy here', id)
    const newest = await newestCopy(kith, held.link, held.number)
    // Kith can't say: tomorrow, then. Or a copy came the usual way while it was asked.
    if (newest === null || (await site.held(id))?.number !== held.number) return
    if (newest === 'gone') {
      await site.letGo(id)
      return say('A campaign here is linked no more, and Kith.town had not said', id)
    }
    // What the copy here already said, and the campaign did not have.
    const { changed } = (await site.settle(id)) ?? { changed: [] }
    if (changed.length > 0)
      say('A campaign here was not as its copy', id, { differs: changed.join(', ') })
    if (newest.number > held.number) {
      await site.take(newest)
      say('A copy from Kith.town was missed', id, { held: held.number, now: newest.number })
    }
  }
  try {
    for (const id of await site.all())
      await check(id).catch(error => reportError(error, { where, id }))
  } catch (error) {
    reportError(error, { where })
  }
  return differ
}
