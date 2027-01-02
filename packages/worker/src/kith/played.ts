// A site tells Kith that a linked campaign's group has played (see ./index.ts).
import { accountsOfEach } from './accounts'
import type { CampaignParts } from './campaigns'
import { siteGateway } from './gateway'
import type { CampaignSite } from './site'

/** One sitting a site saw: when it began and ended, in unix seconds, and the accounts that played. */
export interface SitePlay {
  readonly startsAt: number
  readonly endsAt: number
  readonly who: readonly string[]
}

/** `away`: Kith couldn't be told, so tell it again later. `alone`: there is nothing to tell it. */
export type ToldKith = 'told' | 'alone' | 'away'

/** Kith's codes for a campaign it no longer keeps, and for play it will never take. */
const FINAL: ReadonlySet<unknown> = new Set(['not_found', 'invalid'])

/** Tell Kith of a sitting of the site's campaign `id`. Never throws; the same one may be told again. */
export async function tellPlayed(
  { kith, sql, naming }: CampaignSite,
  parts: Pick<CampaignParts, 'linkOf' | 'held'>,
  id: string,
  { startsAt, endsAt, who }: SitePlay
): Promise<ToldKith> {
  try {
    const held = await parts.held(id)
    // Linked before this site kept copies: its first comes with Kith's hourly run.
    if (held === null) return (await parts.linkOf(id)) === null ? 'alone' : 'away'
    if (kith === undefined) return 'away'
    const { copy } = held
    const there = [copy.gm, ...copy.players]
    const accounts = await accountsOfEach(sql, there, naming)
    const people = there.flatMap(({ person }, i) =>
      accounts[i]?.some(account => who.includes(account)) ? [person] : []
    )
    if (people.length === 0) return 'alone'
    // The site's own word: nobody in particular asks.
    await siteGateway(kith, undefined).campaignPlayed(copy.link, { startsAt, endsAt, people })
    return 'told'
  } catch (error) {
    const final = error instanceof Error && 'code' in error && FINAL.has(error.code)
    console.warn(`[kith] could not say that ${id} was played`, error)
    return final ? 'alone' : 'away'
  }
}
