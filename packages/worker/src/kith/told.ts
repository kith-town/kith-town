// What Kith tells a site of a campaign it is linked to, checked as the site reads it (see ./index.ts).

/** Kith's campaign ids (`@kithtown/client`'s `kithCampaignId`). */
export const KITH_CAMPAIGN_ID: RegExp = /^[A-Za-z0-9_-]{1,64}$/

/** The campaign whose characters Kith asks for, as Kith and as the site know it, for `KithSite.characters`. */
export interface CharactersInput {
  kithCampaignId: string
  siteCampaignId: string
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
