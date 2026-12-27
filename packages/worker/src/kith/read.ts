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
