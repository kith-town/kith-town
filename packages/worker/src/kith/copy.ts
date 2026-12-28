// The copy of a linked campaign a site keeps, and how it asks Kith to change one (see ./index.ts).
import type {
  CampaignChange,
  CampaignChanged,
  CampaignCopy,
  CampaignPerson,
  KithBinding,
  SiteLinkAsk
} from '@kithtown/client'
import { KithError } from '@kithtown/client'
import { KithTimeout, siteGateway } from './gateway'
import { kithNames } from './names'
import { KITH_CAMPAIGN_ID } from './told'

type Raw<T> = { [K in keyof T]?: unknown }
const read = <T>(raw: unknown): Raw<T> => (raw ?? {}) as Raw<T>
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const orNull = (value: unknown): value is string | null =>
  value === null || typeof value === 'string'

const isPerson = (raw: unknown): raw is CampaignPerson => {
  const { person, name, avatarUrl } = read<CampaignPerson>(raw)
  return text(person) && typeof name === 'string' && orNull(avatarUrl) && kithNames(raw).length > 0
}

const STATES: readonly unknown[] = ['forming', 'running', 'ended'] satisfies CampaignCopy['state'][]

const isChannel = (raw: unknown): boolean => {
  const { guildId, channelId } = read<NonNullable<CampaignCopy['channel']>>(raw)
  return raw === null || (text(guildId) && text(channelId))
}

/**
 * `KithSite.campaign`'s input, checked, or null when any of it is ill-formed: a copy is taken
 * whole or not at all, and never without a GM. `kithNames` reads each person on it.
 */
export function campaignCopyOf(raw: unknown): CampaignCopy | null {
  const copy = read<CampaignCopy>(raw)
  const whole =
    text(copy.link) &&
    Number.isSafeInteger(copy.number) &&
    text(copy.campaignId) &&
    KITH_CAMPAIGN_ID.test(copy.campaignId) &&
    text(copy.siteCampaignId) &&
    text(copy.name) &&
    STATES.includes(copy.state) &&
    typeof copy.shown === 'boolean' &&
    isPerson(copy.gm) &&
    Array.isArray(copy.players) &&
    copy.players.every(isPerson) &&
    orNull(copy.invite) &&
    isChannel(copy.channel)
  return whole ? (raw as CampaignCopy) : null
}

/** `KithSite.link`'s input, with the GM's names as a site finds or makes their account by. */
export interface KithLinkAsk extends SiteLinkAsk {
  /** Never empty: the first is the one a new account goes by ({@link kithNames}). */
  readonly names: string[]
}

/** `KithSite.link`'s input, checked, or null when it is ill-formed. */
export function linkAskOf(raw: unknown): KithLinkAsk | null {
  const { kithCampaignId, siteCampaignId, name, gm } = read<SiteLinkAsk>(raw)
  if (!text(kithCampaignId) || !KITH_CAMPAIGN_ID.test(kithCampaignId)) return null
  if (!text(name) || !isPerson(gm)) return null
  if (siteCampaignId !== undefined && !text(siteCampaignId)) return null
  return {
    kithCampaignId,
    name,
    gm,
    ...(siteCampaignId === undefined ? {} : { siteCampaignId }),
    names: kithNames(gm)
  }
}

/**
 * What came of a change asked of Kith. Not `ok`, the site changes nothing and shows `message`:
 *
 *   - `away`: Kith can't be reached, and nothing was changed;
 *   - `unsure`: it didn't answer in time, or failed part way: the change may be made, and the
 *     site hears of it with the next copy. Asking again is safe;
 *   - `refused`: Kith says no, in its own words;
 *   - `gone`: the two are no longer linked, so the campaign is the site's own to change.
 */
export type KithChange =
  | ({ readonly ok: true } & CampaignChanged)
  | {
      readonly ok: false
      readonly why: 'away' | 'unsure' | 'refused' | 'gone'
      readonly message: string
      /** Kith's own code for its no (`forbidden`, `conflict`, …), with `refused`. */
      readonly code?: string
    }

/**
 * Ask Kith for a change to the campaign linked by `link` (its copy's), as `viewer`, before
 * anything is changed on the site. Never throws.
 */
export async function askKithChange(
  kith: KithBinding | undefined,
  viewer: string,
  link: string,
  change: CampaignChange
): Promise<KithChange> {
  if (kith === undefined) return AWAY
  try {
    return { ok: true, ...(await siteGateway(kith, viewer).changeCampaign(link, change)) }
  } catch (error) {
    if (error instanceof KithTimeout) return UNSURE
    if (!(error instanceof KithError)) return AWAY
    if (error.status >= 500) return UNSURE
    if (error.code === 'not_found') return GONE
    return { ok: false, why: 'refused', message: error.message, code: error.code }
  }
}

const AWAY: KithChange = {
  ok: false,
  why: 'away',
  message: 'Kith.town can’t be reached, so nothing was changed. Try again in a few minutes.'
}
const UNSURE: KithChange = {
  ok: false,
  why: 'unsure',
  message: 'Kith.town didn’t answer. This might have worked. Check in a minute.'
}
const GONE: KithChange = {
  ok: false,
  why: 'gone',
  message: 'This campaign isn’t linked to Kith.town any more. Reload the page and try again.'
}

/**
 * The newest copy of the campaign linked by `link`, for a site's nightly check: `gone` once the
 * two are no longer linked, or null when Kith can't say. `holds` is the number the site has.
 */
export async function newestCopy(
  kith: KithBinding | undefined,
  link: string,
  holds?: number
): Promise<CampaignCopy | 'gone' | null> {
  if (kith === undefined) return null
  try {
    return campaignCopyOf(await siteGateway(kith, undefined).campaignCopy(link, holds))
  } catch (error) {
    if (error instanceof KithError && error.code === 'not_found') return 'gone'
    console.warn('[kith] a campaign’s copy could not be read', error)
    return null
  }
}
