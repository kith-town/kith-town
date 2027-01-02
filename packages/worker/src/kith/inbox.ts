// What waits on somebody on Kith, for the count in a site's header, and the campaign one of theirs
// follows (see ./index.ts).
import type { KithBinding, ManagedTable } from '@kithtown/client'
import type { WaitingItem } from '@kithtown/core/kith'
import { siteGateway } from './gateway'
import { passOn } from './refusal'
import type { CampaignSite } from './site'

/** Their Inbox's waiting items; none while Kith is away, and for somebody it has never met. */
export async function kithInbox(
  kith: KithBinding | undefined,
  viewer: string
): Promise<readonly WaitingItem[]> {
  if (kith === undefined) return []
  try {
    return (await siteGateway(kith, viewer).waiting()).items
  } catch (error) {
    // A refusal is somebody Kith doesn't know; anything else, Kith having trouble.
    if (passOn(error).code !== 'kith') console.warn('[kith] no Inbox to count', error)
    return []
  }
}

/** The site's own key for the campaign this one follows, where it is kept here. */
export async function siteFollows(
  sql: CampaignSite['sql'],
  { follows }: ManagedTable
): Promise<{ follows?: string }> {
  if (!follows) return {}
  const before = await sql.first<{ id: string }>(
    'select id from kith_campaigns where kith_campaign_id = ?',
    follows.id
  )
  return before ? { follows: before.id } : {}
}
