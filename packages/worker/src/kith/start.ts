// Starting a site's campaign on Kith: what the GM may pick, and the pick made there (see ./index.ts).
import type {
  KithBinding,
  SiteCampaignAnswer,
  SiteCampaignBody,
  TablesToLink
} from '@kithtown/client'
import { KithError } from '@kithtown/client'
import { siteGateway } from './gateway'

/** Kith's answers under 500 that are not a no: too slow, too many. */
const BUSY: ReadonlySet<number> = new Set([408, 429])

/**
 * Whether Kith heard and said no, so asking again changes nothing. Anything else (Kith away, slow,
 * failing or busy) is worth another try, and what was asked may be done all the same.
 */
export const kithSaidNo = (error: unknown): error is KithError =>
  error instanceof KithError && error.status < 500 && !BUSY.has(error.status)

/**
 * Why a campaign can't be started on Kith; nothing was made on either side but for `unsure`,
 * where Kith may have noted the pick and answers it the same way when asked again:
 *
 *   - `away`: Kith isn't answering;
 *   - `notLinked`: they have not said yes to keeping campaigns there. The site's own to throw;
 *   - `unknown`: they have no open account on Kith;
 *   - `notFree`: the campaign they picked can't be linked;
 *   - `unsure`: Kith didn't finish answering for the one they picked.
 */
export type KithStartRefusalCode = 'away' | 'notLinked' | 'unknown' | 'notFree' | 'unsure'

const START: Record<KithStartRefusalCode, readonly [status: number, words: string]> = {
  away: [503, 'Kith.town is down, so you can’t start a campaign right now. Try again soon.'],
  notLinked: [
    403,
    'Campaigns are kept on Kith.town: reload this page, then link your account to start one.'
  ],
  unknown: [403, 'Sign in at kith.town first. Then sign out here and back in.'],
  notFree: [
    409,
    'That campaign can’t be linked: you don’t run it on Kith.town, it has ended, or it is on a game site already.'
  ],
  unsure: [
    503,
    'Kith.town couldn’t link that campaign just now, so nothing was started. Try again later.'
  ]
}

/** Why a campaign can't be started, in words for its GM; a site with its own words goes by `code`. */
export class KithStartRefusal extends Error {
  override name = 'KithStartRefusal'
  readonly code: KithStartRefusalCode
  /** What an HTTP answer would say. */
  readonly status: number

  constructor(code: KithStartRefusalCode) {
    const [status, words] = START[code]
    super(words)
    this.code = code
    this.status = status
  }
}

type KithPick = TablesToLink['campaigns'][number]

/**
 * The campaigns `viewer` runs on Kith that a new one on the site may be linked to, newest first.
 * `held` reads what the site keeps of picks that then made nothing: Kith leaves those out until its
 * hourly look, and they are still theirs to start. It is read once Kith has answered, so a pick
 * noted while Kith was asked is in one or the other. Throws `away`, or `unknown` for somebody with
 * no open account there, whose campaign could be kept nowhere.
 */
export async function kithPicks(
  kith: KithBinding,
  viewer: string,
  held: () => Promise<readonly KithPick[]> = async () => []
): Promise<KithPick[]> {
  let campaigns: readonly KithPick[]
  try {
    campaigns = (await siteGateway(kith, viewer).tablesToLink()).campaigns
  } catch (error) {
    if (error instanceof KithError && error.status === 403) throw new KithStartRefusal('unknown')
    console.warn('[kith] could not be asked before a campaign', error)
    throw new KithStartRefusal('away')
  }
  const listed = new Set(campaigns.map(one => one.campaignId))
  return [...campaigns, ...(await held()).filter(one => !listed.has(one.campaignId))]
}

/** The longest campaign name Kith takes from a site, though it holds longer ones of its own. */
const NAME_MAX = 100

/** A campaign's name as Kith takes one from a site: trimmed and cut, no character in two. */
export const kithCampaignName = (name: string): string =>
  name
    .trim()
    .slice(0, NAME_MAX)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd()

/**
 * Tell Kith that the site's campaign `siteCampaignId` is the one `viewer` picked there
 * (`campaignId`). Asked before the site makes anything, a pick Kith won't take leaves nothing to
 * undo. Asked once more after a stumble, as Kith answers the same pick the same way. Throws
 * `notFree` (let go of the pick) or `unsure` (keep it, and its id, for their next try).
 */
export async function pickOnKith(
  kith: KithBinding,
  viewer: string,
  pick: SiteCampaignBody & { readonly campaignId: string }
): Promise<SiteCampaignAnswer> {
  const body = { ...pick, name: kithCampaignName(pick.name) }
  const ask = () => siteGateway(kith, viewer).siteCampaign(body)
  try {
    return await ask().catch(error => {
      if (kithSaidNo(error)) throw error
      return ask()
    })
  } catch (error) {
    console.warn('[kith] a picked campaign was not noted', pick.siteCampaignId, error)
    throw new KithStartRefusal(kithSaidNo(error) ? 'notFree' : 'unsure')
  }
}
