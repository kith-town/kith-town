// What Kith tells a site of a campaign it is linked to, checked as the site reads it (see ./index.ts).

import { type KithPersonInput, kithNames } from './names'

/** Kith's campaign ids (`@kithtown/client`'s `kithCampaignId`). */
export const KITH_CAMPAIGN_ID: RegExp = /^[A-Za-z0-9_-]{1,64}$/

/**
 * A Kith campaign hidden with its GM's switched off Kith account, or shown
 * again, for `KithSite.shown`: the site stops showing whatever it has linked to
 * it, or shows it as it was. It erases nothing, and every player's characters
 * stay theirs to play. Told again until the site answers, so taking the same
 * word twice changes nothing.
 */
export interface ShownInput {
  kithCampaignId: string
  shown: boolean
}

/**
 * A Kith campaign's new name, for `KithSite.renamed`: the site shows it on
 * whatever it has linked to it. Told again until the site answers, so taking
 * the same word twice changes nothing.
 */
export interface RenamedInput {
  kithCampaignId: string
  name: string
}

/**
 * Somebody with a new password on Kith since `at` (epoch ms), for
 * `KithSite.signedOut`: the site ends their sessions from before it
 * (`signOutPerson` in `kithtown/worker/auth`). Told again until the site
 * answers, so taking the same word twice changes nothing.
 */
export interface SignedOutInput extends KithPersonInput {
  at: number
}

/** `signedOut`'s names and time, checked, or null when it is ill-formed. */
export function signedOutOf(raw: unknown): { names: string[]; at: number } | null {
  const names = kithNames(raw as KithPersonInput)
  const { at } = (raw ?? {}) as { at?: unknown }
  return names.length > 0 && typeof at === 'number' && Number.isSafeInteger(at) && at > 0
    ? { names, at }
    : null
}

/** `shown`'s input, checked, or null when it is ill-formed. */
export function shownOf(raw: unknown): ShownInput | null {
  const { kithCampaignId, shown } = (raw ?? {}) as Partial<Record<keyof ShownInput, unknown>>
  if (typeof kithCampaignId !== 'string' || typeof shown !== 'boolean') return null
  return KITH_CAMPAIGN_ID.test(kithCampaignId) ? { kithCampaignId, shown } : null
}

/** `renamed`'s input, checked and the name trimmed, or null when it is ill-formed. */
export function renamedOf(raw: unknown): RenamedInput | null {
  const { kithCampaignId, name } = (raw ?? {}) as Partial<Record<keyof RenamedInput, unknown>>
  if (typeof kithCampaignId !== 'string' || typeof name !== 'string' || name.trim() === '')
    return null
  return KITH_CAMPAIGN_ID.test(kithCampaignId) ? { kithCampaignId, name: name.trim() } : null
}
