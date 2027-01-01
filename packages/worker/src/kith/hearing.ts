// How somebody in a linked campaign hears about its sessions, asked on its page here (see
// ./index.ts). Kith.town keeps the answer, which is theirs for every campaign they are in.
import type { KithBinding } from '@kithtown/client'
import type { CampaignHearing, HearBy } from '@kithtown/core/kith'
import { siteGateway } from './gateway'
import { passOn, refuse } from './refusal'

export type { CampaignHearing, HearBy } from '@kithtown/core/kith'

const WAYS: ReadonlySet<unknown> = new Set<HearBy>(['email', 'discord', 'here'])

export const isHearBy = (raw: unknown): raw is HearBy => WAYS.has(raw)

/** What they picked, once `by` is kept if they said so. Refuses `unreachable`, or Kith's own no. */
export async function kithHearing(
  kith: KithBinding | undefined,
  viewer: string,
  by?: HearBy,
  timezone?: unknown
): Promise<CampaignHearing> {
  if (kith === undefined) throw refuse('unreachable')
  const client = siteGateway(kith, viewer)
  try {
    if (by === undefined) return await client.hearing()
    return await client.hearBy({ by, ...(typeof timezone === 'string' ? { timezone } : {}) })
  } catch (error) {
    throw passOn(error)
  }
}
