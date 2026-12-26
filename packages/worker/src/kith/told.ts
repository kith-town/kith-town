// What Kith tells a site of a campaign it is linked to, checked as the site reads it (see ./index.ts).

/** Kith's campaign ids (`@kithtown/client`'s `kithCampaignId`). */
export const KITH_CAMPAIGN_ID: RegExp = /^[A-Za-z0-9_-]{1,64}$/

/**
 * A Kith campaign hidden with its GM's switched off Kith account, or shown
 * again, as the copy `KithSite.campaign` takes says: the site stops showing whatever it has linked to
 * it, or shows it as it was. It erases nothing, and every player's characters
 * stay theirs to play. Told again until the site answers, so taking the same
 * word twice changes nothing.
 */
export interface ShownInput {
  kithCampaignId: string
  shown: boolean
}

/** The campaign whose characters Kith asks for, as Kith and as the site know it, for `KithSite.characters`. */
export interface CharactersInput {
  kithCampaignId: string
  siteCampaignId: string
}

/** Whether a campaign is shown, checked, or null when it is ill-formed. */
export function shownOf(raw: unknown): ShownInput | null {
  const { kithCampaignId, shown } = (raw ?? {}) as Partial<Record<keyof ShownInput, unknown>>
  if (typeof kithCampaignId !== 'string' || typeof shown !== 'boolean') return null
  return KITH_CAMPAIGN_ID.test(kithCampaignId) ? { kithCampaignId, shown } : null
}

/** `characters`' input, checked, or null when it is ill-formed. */
export function charactersOf(raw: unknown): CharactersInput | null {
  const { kithCampaignId, siteCampaignId } = (raw ?? {}) as Partial<
    Record<keyof CharactersInput, unknown>
  >
  if (typeof kithCampaignId !== 'string' || !KITH_CAMPAIGN_ID.test(kithCampaignId)) return null
  if (typeof siteCampaignId !== 'string' || siteCampaignId === '') return null
  return { kithCampaignId, siteCampaignId }
}
