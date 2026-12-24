import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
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
  const { slug, runs, leads, plays } = useCampaign()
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
        {runs && none ? <WriteConduct slug={slug} /> : null}
      </>
    )
  return (
    <Safety id="lines" runs={leads} send={send}>
      {none && !runs ? null : (
        <div slot="conduct">
          {none ? <WriteConduct slug={slug} /> : <CampaignConduct slug={slug} />}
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

/** For its GM, while nobody has written one. */
const WriteConduct = ({ slug }: { slug: string }) => (
  <section className="panel conduct" id="conduct">
    <h2 className="panel-head label">Code of conduct</h2>
    <div className="panel-body stack">
      <p>None yet.</p>
      <p className="muted small">
        Write{' '}
        <Link to="/games/$slug/settings" params={{ slug }} hash="page">
          this campaign’s own
        </Link>
        , or <a href="/coc">yours for every campaign you run</a>.
      </p>
    </div>
  </section>
)
