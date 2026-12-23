import { useEffect, useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { throughHandOff } from '../../../src/hand-off-sites.ts'
import { type CampaignPlan, useCampaignPlan } from '../api.ts'
import { GAME_SITES, type GameSite, useMakeOn } from '../make-on.ts'

/**
 * Make a campaign you have here on a game site too. Only for its GM, and only while
 * it is on none: made there, it is linked, and its players get their seat there.
 */
export function MakeOn({ plan }: { plan: CampaignPlan }) {
  const make = useMakeOn(plan.id)
  const [site, setSite] = useState<GameSite>(GAME_SITES[0].id)
  const made = make.data
  const slow = made !== undefined && 'slow' in made
  const { dataUpdatedAt, refetch } = useCampaignPlan(plan.id)
  // A slow site goes on by itself: still at it until a plan read since says it isn't.
  const making = plan.makingOn ?? (slow && dataUpdatedAt <= make.submittedAt ? made.site : null)
  useEffect(() => {
    if (!making) return
    const timer = setInterval(() => void refetch(), 5_000)
    return () => clearInterval(timer)
  }, [making, refetch])
  const nameOf = (id: GameSite) => GAME_SITES.find(s => s.id === id)?.name
  if (!plan.canMakeOn && !making && !made) return null
  return (
    <section className="panel">
      <div className="panel-head label">
        <span>On a game site</span>
      </div>
      <div className="panel-body stack" style={{ gap: 8 }}>
        {made && 'url' in made ? (
          <p role="status">
            It’s on {nameOf(made.site)} now, linked to this one.{' '}
            <a href={throughHandOff(made.url)}>Open it on {nameOf(made.site)}</a>
          </p>
        ) : making ? (
          <p role="status">
            {nameOf(making)} is making it. Its page there will be one of this campaign’s links in a
            minute or two.
          </p>
        ) : slow && !plan.canMakeOn ? (
          <p role="status">
            {nameOf(made.site)} is done with it. If it could be made there, its page is one of this
            campaign’s links.
          </p>
        ) : (
          <>
            <p className="muted">
              Make this campaign on a game site too, for its character sheets. You run it there with
              your account, and its players get their seat there.
            </p>
            <div className="row">
              <select
                aria-label="Make it on"
                value={site}
                disabled={make.isPending}
                onChange={e => {
                  setSite(e.target.value as GameSite)
                  make.reset()
                }}
              >
                {GAME_SITES.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <Button disabled={make.isPending} onClick={() => make.mutate(site)}>
                {make.isPending ? 'Making it' : `Make it on ${nameOf(site)}`}
              </Button>
            </div>
            {made ? (
              <p className="notice" role="status">
                {slow ? `${nameOf(made.site)} didn’t finish making it. Try again.` : made.refusal}
              </p>
            ) : null}
          </>
        )}
        {make.error ? (
          <p className="notice error" role="alert">
            {make.error.message}
          </p>
        ) : null}
      </div>
    </section>
  )
}
