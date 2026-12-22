/** What Kith tells a site's `KithSite` of a player's seat. */
import type { KithPersonInput } from './names'

/**
 * A player who took a seat at a Kith table, for `KithSite.seat`: the site seats
 * them on its own game linked to that table, as its own invite would.
 */
export interface SeatInput extends KithPersonInput {
  username?: string
  name: string
  avatarUrl: string | null
  kithCampaignId: string
  /** The site game's GM, as `seated` named them and Kith checked they run the Kith table. */
  gm: string
  /**
   * When they followed Kith's invite, or whoever runs the table put them on it, in
   * Unix seconds: seat them even if they left the game on the site before then and
   * Kith has not heard so yet. Unset, the site refuses somebody who did. Kith may ask
   * days late, of a site that was away: a leaving since then stands. A removal by the
   * game's GM on the site stands either way.
   */
  invitedAt?: number
}

/** What Kith sends `KithSite.unseat`: somebody who left the Kith table, or was taken off it. */
export interface UnseatInput extends KithPersonInput {
  kithCampaignId: string
  /** The site game's GM, as for {@link SeatInput}: no other GM's game loses anybody. */
  gm: string
  /**
   * When they came off it, in Unix seconds. Kith may say so days late, to a site
   * that was away: a seat they took on the site after this stands, and is `ok`.
   */
  leftAt: number
}
