import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { CampaignCard } from '@kithtown/ui/kith/react/campaign-card'
import { ApiError } from '../api.ts'
import { useDirectoryCampaign } from '../directory.ts'
import { shownZone } from '../zone.ts'
import { Unloaded } from './Notice.tsx'

/**
 * The campaign's card, as kith.town's front page shows it and as anybody
 * may put it on their own site, with the code to do that. Only a campaign Kith
 * shows the world (public, running or signing up) has one.
 */
export function Embed({ id }: { id: string }) {
  const card = useDirectoryCampaign(id)
  const [copied, setCopied] = useState(false)
  // Made private since it was read: the card kept from before no longer opens anywhere.
  const none = card.error instanceof ApiError && card.error.status === 404
  const campaign = none ? undefined : card.data?.campaign
  const code = campaign
    ? `<iframe src="${location.origin}/embed/${encodeURIComponent(id)}" title="${attribute(campaign.name)} on Kith.town" width="320" height="300" style="border:0"></iframe>`
    : ''
  return (
    <section className="panel" id="embed">
      <h2 className="panel-head label">Embed card</h2>
      <div className="panel-body stack gap-16">
        {campaign ? (
          <>
            <p className="muted">
              Paste this anywhere that takes HTML and the card shows up there, linking back here.
            </p>
            <div className="row gap-24" style={{ alignItems: 'flex-start' }}>
              <CampaignCard
                campaign={campaign}
                timeZone={shownZone()}
                style={{ width: 'min(300px, 100%)', flex: 'none' }}
              />
              <div className="stack gap-12" style={{ flex: '1 1 260px' }}>
                <textarea
                  readOnly
                  rows={5}
                  value={code}
                  aria-label="Embed code"
                  className="embed-code"
                />
                <div className="row">
                  <Button
                    onClick={() => {
                      // A browser that refuses the clipboard still has the code selected above to copy by hand.
                      navigator.clipboard.writeText(code).then(
                        () => setCopied(true),
                        () => setCopied(false)
                      )
                    }}
                  >
                    Copy embed code
                  </Button>
                  {copied ? (
                    <span className="muted" role="status">
                      Copied.
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </>
        ) : card.isPending && card.errorUpdateCount === 0 ? null : none ? (
          <p className="muted">
            Only a public campaign that’s running or signing up gets a card. Choose “Anyone” under{' '}
            <Link to="/games/$slug/settings" params={{ slug: id }} hash="campaign">
              Who can see it
            </Link>{' '}
            and it shows up here.
          </p>
        ) : (
          <Unloaded what="The embed card" query={card} />
        )}
      </div>
    </section>
  )
}

/** Text made safe for a double-quoted HTML attribute. */
function attribute(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}
