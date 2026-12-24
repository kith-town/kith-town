import { useEffect } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { StopNotice } from '@kithtown/ui/react/stop-notice'
import { StopSign } from '@kithtown/ui/react/stop-sign'
import { Afloat } from './Afloat.tsx'
import { refused, useResume, useStop, useStopSign } from '../stop-sign.ts'

/**
 * The stop sign, a safety tool like the X-card, on every page of a game: its
 * home base and pages, and the tabs its GM runs it from. The red button and the
 * pause are the ones every site shows (`@kithtown/ui`).
 */
export function CampaignStop() {
  const slug = useRouterState({
    select: state => {
      for (const { routeId, params } of state.matches) {
        const named = params as { slug?: string; id?: string }
        if (routeId.includes('/games/$slug')) return named.slug
        if (routeId.includes('/tables/$id')) return named.id
      }
      return undefined
    }
  })
  return slug === undefined ? null : <GameStop key={slug} slug={slug} />
}

function GameStop({ slug }: { slug: string }) {
  const { data: answer, dataUpdatedAt, error, isFetched } = useStop(slug)
  const data = answer ?? undefined
  const press = useStopSign(slug)
  const resume = useResume(slug)
  // Up after all: what was said of a press with no answer is over.
  const upAfterAll = data?.stop?.mine === true && press.isError
  const { reset } = press
  useEffect(() => {
    if (upAfterAll) reset()
  }, [upAfterAll, reset])
  // Until Kith has said whose it is, no button; if it can't say, there is one all the
  // same. Told no before, only Kith saying it isn't sure brings one back, and a press
  // that went through keeps it until the next answer.
  const wentUp = dataUpdatedAt < press.submittedAt ? press.data : undefined
  const no = answer === null && !refused(error) && !wentUp
  if (!isFetched || (no && !press.error && !press.isPending)) return null
  const stop = data?.stop ?? null
  return (
    <>
      {stop ? (
        <StopNotice
          className="stop-banner"
          game={data?.name}
          by={stop.by}
          mayLift={stop.mayLift}
          busy={resume.isPending}
          error={resume.error?.message}
          onStResume={() => resume.mutate(stop.presses)}
        >
          {press.error && !stop.mine ? (
            <p className="stop-said">
              {refused(press.error)
                ? `Your press didn’t go through. ${press.error.message}`
                : 'Kith.town didn’t answer, so your own press may not have gone through.'}
            </p>
          ) : press.data && stop.mine ? (
            <p className="stop-said">{told(press.data)}</p>
          ) : null}
        </StopNotice>
      ) : press.isPending ? (
        <p className="notice stop-banner" role="status">
          Sending your stop sign…
        </p>
      ) : press.error ? (
        <div className="notice error stop-banner" role="alert">
          <p>
            {refused(press.error)
              ? `The stop sign didn’t go through. ${press.error.message}`
              : 'Kith.town didn’t answer, so the stop sign may not be up.'}{' '}
            Please tell the others yourself, out loud or in Discord.
          </p>
          <Button onClick={() => press.reset()}>Close</Button>
        </div>
      ) : wentUp && data === undefined ? (
        <div className="notice stop-banner" role="alert">
          <p>
            <b>The stop sign is up.</b> {told(wentUp)}
          </p>
        </div>
      ) : null}
      <Afloat>
        <StopSign
          strip
          game={data?.name}
          runs={data?.tellsGm === false}
          busy={press.isPending}
          onStStop={() => press.mutate()}
        />
      </Afloat>
    </>
  )
}

/** Where a press got to, for whoever pressed. */
function told(sent: NonNullable<ReturnType<typeof useStopSign>['data']>): string {
  const gm =
    sent.toldGm && !sent.gmReached
      ? ' It’s in the GM’s Kith.town inbox too, but they may not look right away, so please tell them yourself.'
      : ''
  return `${toldTheRest(sent)}${gm}`
}

function toldTheRest(sent: NonNullable<ReturnType<typeof useStopSign>['data']>): string {
  if (sent.posted) return 'Its Discord channel has been told too.'
  if (sent.unconfirmed)
    return 'Kith.town sent the alert to Discord but couldn’t confirm it went up.'
  if (sent.channel && !sent.postGaveUp)
    return 'Kith.town couldn’t reach Discord just now and will keep trying. Please tell the others yourself too.'
  return 'Only open pages show it, so tell anybody who isn’t looking at one.'
}
