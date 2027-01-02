// A Kith table read through its gateway (see ./index.ts).
import type { KithClient, ManagedTable, ManagedTableMissing } from '@kithtown/client'
import { managedTable, readManagedTable } from '@kithtown/client'

/** A Kith table as `client` sees it, or why not. Kith saying something odd counts as away. */
export function readKithTable(
  client: KithClient,
  campaignId: string
): Promise<ManagedTable | ManagedTableMissing> {
  return readManagedTable(client, campaignId).catch(() => 'away' as const)
}

/** A Kith table as `client` sees it, or null: Kith away, refusing or saying something odd. */
export function kithTableOf(client: KithClient, campaignId: string): Promise<ManagedTable | null> {
  return managedTable(client, campaignId).catch(() => null)
}

/** A campaign's Kith side, for its page: the campaign there, or why there is none to show. */
export interface KithSideOf {
  /** The Kith campaign it is linked to, or null. */
  readonly campaignId: string | null
  readonly table: ManagedTable | null
  /**
   * The site's key for the concluded campaign this one follows, where the reader was in that one
   * and it is kept here: a character of theirs from it may come along.
   */
  readonly follows?: string
  /** Its GM took it off Kith for good, as a page once allowed. */
  readonly off?: true
  /** Not on Kith yet, not answering, or not shown to them. Unsaid where Kith let it go. */
  readonly why?: 'setup' | 'away' | 'unseated'
}
