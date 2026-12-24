import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { useCircles, useMakeCircle, useMe, type Circle } from '../api.ts'
import { FIRST_CIRCLE_ID } from '../../../src/circles/first.ts'
import { useCircleSignups } from '../circle-log.ts'
import { CircleGames } from '../components/CircleGames.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { useMissing } from '../missing.tsx'
import { LinkRow } from '../components/LinkRow.tsx'
import { SplitBlank, SplitPage } from '../components/SplitPage.tsx'
import { Ghosts } from '../components/Ghosts.tsx'
import { useTogetherInside } from '../together.ts'
import { usePageTitle } from '../title.ts'
import { browserZone } from '../zone.ts'
import { Failed, Unloaded } from '../components/Notice.tsx'

/** The circles you run: the ones you are the GM of, which are the ones you own. */
export function useCirclesIRun(): {
  circles: Circle[]
  loaded: boolean
  error: Error | null
  /** The latest read failed, whether or not an earlier list stands. */
  failed: Error | null
  retry: () => Promise<unknown>
  query: ReturnType<typeof useCircles>
} {
  const circles = useCircles()
  return {
    circles: (circles.data ?? []).filter(c => c.role !== 'member'),
    loaded: !circles.isPending,
    // Only when there is no list at all: one read before stands while a later read fails.
    error: circles.isLoadingError ? circles.error : null,
    failed: circles.error,
    retry: circles.refetch,
    query: circles
  }
}

/**
 * Start a circle: a name now, then its first campaign; a Discord server whenever, from its Settings.
 * Anybody signed in may; a circle is one server's space, owned by whoever
 * started it.
 */
export function StartCircle() {
  const make = useMakeCircle()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const needs = useMissing({ 'circle-name': !name.trim() && 'Give it a name.' })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!needs.ready()) return
    make.mutate(
      { name: name.trim(), timezone: browserZone() },
      {
        onSuccess: circle =>
          void navigate({ to: '/games', search: { show: 'run', circle: circle.id } })
      }
    )
  }
  return (
    <section className="panel">
      <div className="panel-head label">
        <h2>Create a circle</h2>
      </div>
      <form className="panel-body stack" style={{ gap: 8 }} onSubmit={submit}>
        <p className="muted">
          A circle is your group: its campaigns and the people in them. Name it, then make your
          first campaign. You can connect a Discord server whenever you like.
        </p>
        <div className="row">
          <input
            value={name}
            maxLength={80}
            placeholder="Your group’s name"
            id="circle-name"
            aria-label="Circle name"
            {...needs.mark('circle-name')}
            onChange={e => setName(e.currentTarget.value)}
          />
          <SubmitButton variant="primary" sending={make.isPending}>
            Create circle
          </SubmitButton>
          {needs.say('circle-name')}
        </div>
        {make.error ? <Failed>{make.error.message}</Failed> : null}
      </form>
    </section>
  )
}

/** A circle's head (its picker and name) and its tabs, around one tab's body. */
export function CircleFrame({ id, children }: { id: string; children: ReactNode }) {
  const { circles, loaded, failed: error, retry, query } = useCirclesIRun()
  const circle = circles.find(c => c.id === id)
  usePageTitle(circle ? `${circle.name} settings` : undefined)
  // Sign-ups are counted for the first circle alone: any other has nothing under that tab.
  const signups = useCircleSignups(id, id === FIRST_CIRCLE_ID).data
  const counted = signups?.counts.some(c => c.n > 0) || signups?.failures.length
  // The head keeps its lines while the circles load: the picker's place is held for whoever runs more than one.
  const me = useMe().data
  const several = loaded ? circles.length > 1 : me?.signedIn === true && me.circlesRun > 1
  const navigate = useNavigate()
  const together = useTogetherInside()
  // The list may be minutes old: it is read again before a circle missing from it is called somebody else's.
  const [asked, setAsked] = useState<string>()
  // Nothing was ever read: said so, also while it is asked again.
  const stuck = query.data === undefined && query.errorUpdateCount > 0
  const missing = loaded && !circle && !error && !stuck
  useEffect(() => {
    if (missing && asked !== id) void retry().then(() => setAsked(id))
  }, [missing, asked, id, retry])
  if (missing && asked !== id) return <SplitBlank beside tabbed />
  if (stuck || (loaded && !circle))
    return (
      <SplitPage
        name={error || stuck ? 'Kith.town couldn’t load this circle' : 'Not a circle you run'}
      >
        <div className="stack halves-main">
          {error || stuck ? (
            <Unloaded what="This circle" query={query} />
          ) : (
            <p className="muted">
              If there is a circle here, only whoever started it can change it. Yours are under{' '}
              <Link to="/games" search={{ show: 'run' }}>
                Campaigns you run
              </Link>
              .
            </p>
          )}
        </div>
      </SplitPage>
    )
  return (
    <SplitPage
      over={
        <Link to="/games" search={{ show: 'run' }} className="halves-back">
          Campaigns you run
        </Link>
      }
      name={circle ? `${circle.name} settings` : loaded ? 'Circle settings' : '\u00a0'}
      sideLabel="The circle"
      side={
        <>
          <p className="side-line">
            {circle ? `Shared by every campaign in ${circle.name}.` : '\u00a0'}
          </p>
          {several ? (
            <label className="field">
              Circle
              <select
                value={id}
                onChange={e =>
                  void navigate({ to: '/circles/$id/settings', params: { id: e.target.value } })
                }
              >
                {circles.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="row">
            {/* One circle per Discord server (MAX_OWNED_CIRCLES each): /games?show=run&new is where another one starts. */}
            <Button href="/games?show=run&new">Start a circle</Button>
          </div>
        </>
      }
      actions={
        circle && !circle.staging ? (
          <Button href={`/c/${encodeURIComponent(circle.slug)}`}>View circle page</Button>
        ) : null
      }
      tabs={
        <LinkRow aria-label="Circle" className="table-tabs">
          <Link to="/circles/$id/settings" params={{ id }} activeProps={{ 'aria-current': 'page' }}>
            Settings
          </Link>
          <Link to="/circles/$id/games" params={{ id }} activeProps={{ 'aria-current': 'page' }}>
            Game systems
          </Link>
          <Link to="/circles/$id/changes" params={{ id }} activeProps={{ 'aria-current': 'page' }}>
            Changes
          </Link>
          {counted ? (
            <Link
              to="/circles/$id/signups"
              params={{ id }}
              activeProps={{ 'aria-current': 'page' }}
            >
              Sign-ups
            </Link>
          ) : null}
        </LinkRow>
      }
    >
      <div className="stack halves-main" {...together}>
        <Ghosts when={together} />
        {children}
      </div>
    </SplitPage>
  )
}

/** A circle's games: what a campaign made in it can play. */
export function CircleGamesTab() {
  const { id } = useParams({ from: '/shell/circles/$id/games' })
  return (
    <CircleFrame id={id}>
      <CircleGames key={id} circleId={id} />
    </CircleFrame>
  )
}
