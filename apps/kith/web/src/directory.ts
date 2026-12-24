import { useQuery } from '@tanstack/react-query'
import type { CampaignCardData } from '@kithtown/ui/kith/campaign-card'
import { api } from './api.ts'

/**
 * The campaigns Kith shows the world (running or signing up, no names), as
 * their campaign cards: the front page stands these behind its words.
 */
export const useDirectory = () =>
  useQuery({
    queryKey: ['directory'],
    queryFn: () =>
      api<{ asOf: number; campaigns: CampaignCardData[] }>('/api/v1/directory/campaigns')
  })

/** One campaign's card, or a 404 when Kith shows it to nobody outside (members-only, paused, over). */
export const useDirectoryCampaign = (slug: string) =>
  useQuery({
    queryKey: ['directory', slug],
    retry: false,
    // The answer may be cached for five minutes; this is the GM's own preview
    // beside their edits, so the browser asks Kith every time.
    queryFn: () =>
      api<{ asOf: number; campaign: CampaignCardData }>(
        `/api/v1/directory/campaigns/${encodeURIComponent(slug)}`,
        { cache: 'no-store' }
      )
  })
