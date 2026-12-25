import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Safety, type SafetySend } from '@kithtown/ui/kith/react/safety'
import { useCampaign } from '../campaign.ts'
import { CampaignConduct } from '../components/CampaignConduct.tsx'
import { SuggestionBox } from '../components/SuggestionBox.tsx'
import { useCampaignConduct } from '../conduct.ts'
import { changeSafety, safetyOf } from '../safety.ts'

/**
 * A campaign's Safety tab, for its GM and its players alike: `<st-safety>`, the same one its game
 * site shows, over the same list. The code of conduct and the suggestion box are Kith.town's own,
 * which keep what somebody is still writing.
 */
export function SafetyTab() {
  const { slug, leads, plays } = useCampaign()
  const conduct = useCampaignConduct(slug).data
  const client = useQueryClient()
  // Read here too, so the page waits for the list, and has it at once on the way back.
  useQuery({ ...safetyOf(slug), enabled: plays })
  // The same function while the campaign is the same: a new one reads again.
  const send = useCallback<SafetySend>(
    async change => {
      if (change === null) return client.fetchQuery(safetyOf(slug))
      const kept = await changeSafety(slug, change)
      if (kept) client.setQueryData(safetyOf(slug).queryKey, kept)
      return kept
    },
    [client, slug]
  )
  const none = conduct !== undefined && conduct.campaign === null && conduct.gms.length === 0
  // Runs the circle, or is only interested: the list is for the people in the campaign (`hasLines`).
  if (!plays)
    return (
      <>
        <CampaignConduct slug={slug} />
        <SuggestionBox slug={slug} />
      </>
    )
  return (
    <Safety id="lines" runs={leads} send={send}>
      {none ? null : (
        <div slot="conduct">
          <CampaignConduct slug={slug} />
        </div>
      )}
      {leads ? null : (
        <div slot="box">
          <SuggestionBox slug={slug} />
        </div>
      )}
    </Safety>
  )
}
