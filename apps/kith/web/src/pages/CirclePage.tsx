import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import {
  useCirclePeople,
  useCircles,
  useMakeCircle,
  useMe,
  useMyTables,
  type Circle,
  type Person
} from '../api.ts'
import { CircleGames } from '../components/CircleGames.tsx'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { LinkRow } from '../components/LinkRow.tsx'
import { usePageTitle } from '../title.ts'
import { browserZone } from '../zone.ts'

/** The Campaigns page, its form on this circle. */
const makeCampaignHref = (circleId: string): string =>
  `/tables?${new URLSearchParams({ circle: circleId })}`

/** The circles you run: the ones you are the GM of, which are the ones you own. */
export function useCirclesIRun(): { circles: Circle[]; loaded: boolean } {
  const circles = useCircles()
  return {
    circles: (circles.data ?? []).filter(c => c.role !== 'member'),
    loaded: !circles.isPending
  }
}

/** `/circles`: straight to the one circle you run, or a pick of them, and a new one (`?new`). */
export function Circles() {
  const { circles, loaded } = useCirclesIRun()
  const starting =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('new')
  const expired =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('connect') === 'expired'
  if (circles.length === 1 && !starting && !expired)
    return <Navigate to="/circles/$id" params={{ id: circles[0]!.id }} replace />
  return (
    <main className="page dash-page">
      <div className="page-head">
        <div className="stack" style={{ gap: 4 }}>
          <h1>Circles</h1>
        </div>
      </div>
      {expired ? (
        <p className="notice error" role="alert">
          That server link expired, or it was somebody else’s. Start again from the circle’s
          Settings.
        </p>
      ) : null}
      {loaded && circles.length === 0 ? <p className="empty">You don’t run a circle yet.</p> : null}
      {circles.length ? (
        <ul className="table-list">
          {circles.map(circle => (
            <li key={circle.id}>
              <Link to="/circles/$id" params={{ id: circle.id }}>
                <span className="table-list-name">{circle.name}</span>
                <span className="muted">
                  {circle.role === 'owner' ? 'Yours' : 'You organise it'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {loaded ? <StartCircle /> : null}
    </main>
  )
}

/**
 * Start a circle: a name now, then its first campaign; a Discord server whenever, from its Settings.
 * Anybody signed in may; a circle is one server's space, owned by whoever
 * started it.
 */
function StartCircle() {
  const make = useMakeCircle()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    make.mutate(
      { name: name.trim(), timezone: browserZone() },
      {
        onSuccess: circle => void navigate({ to: '/circles/$id', params: { id: circle.id } })
      }
    )
  }
  return (
    <section className="panel">
      <div className="panel-head label">
        <span>Start a circle</span>
      </div>
      <form className="panel-body stack" style={{ gap: 8 }} onSubmit={submit}>
        <p className="muted">
          A circle is your group: its campaigns and the people in them. You can connect a Discord
          server whenever you like.
        </p>
        <div className="row">
          <input
            value={name}
            maxLength={80}
            placeholder="Your group’s name"
            aria-label="Circle name"
            onChange={e => setName(e.currentTarget.value)}
          />
          <SubmitButton variant="primary" disabled={make.isPending || !name.trim()}>
            Start it
          </SubmitButton>
        </div>
        {make.error ? (
          <p className="notice error" role="alert">
            {make.error.message}
          </p>
        ) : null}
      </form>
    </section>
  )
}

/** One circle you run: its GM (you, its owner), and its games. */
export function CirclePage() {
  const { id } = useParams({ from: '/shell/dashboard/circles/$id' })
  // Keyed by the circle, so moving to another one starts afresh: no pick, typed id or error carried over.
  return <CircleBody key={id} id={id} />
}

/** A circle's head (its picker and name) and its tabs, around one tab's body. */
export function CircleFrame({ id, children }: { id: string; children: ReactNode }) {
  const { circles, loaded } = useCirclesIRun()
  const circle = circles.find(c => c.id === id)
  usePageTitle(circle?.name)
  // The head keeps its lines while the circles load: the picker's place is held for whoever runs more than one.
  const me = useMe().data
  const several = loaded ? circles.length > 1 : me?.signedIn === true && me.circlesRun > 1
  const hasCampaign = useMyTables().data?.some(table => table.circleId === id)
  const navigate = useNavigate()
  return (
    <main className="page dash-page">
      <div className="page-head">
        <div className="stack" style={{ gap: 4 }}>
          {several ? (
            <label className="muted" style={{ fontSize: 13 }}>
              Circle{' '}
              <select
                value={id}
                onChange={e =>
                  void navigate({ to: '/circles/$id', params: { id: e.target.value } })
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
          <h1>{circle?.name ?? (loaded ? 'A circle' : '\u00a0')}</h1>
        </div>
        <div className="row">
          {circle && !circle.staging ? (
            <Button href={`/c/${encodeURIComponent(circle.slug)}`}>Its public page</Button>
          ) : null}
          {/* The first one has its own panel below. */}
          {hasCampaign ? <Button href={makeCampaignHref(id)}>Make a campaign</Button> : null}
          {/* One circle per Discord server (MAX_OWNED_CIRCLES each): /circles?new is where another one starts. */}
          <Button href="/circles?new">Start a circle</Button>
        </div>
      </div>
      <LinkRow aria-label="Circle" className="table-tabs">
        <Link
          to="/circles/$id"
          params={{ id }}
          activeOptions={{ exact: true }}
          activeProps={{ 'aria-current': 'page' }}
        >
          People and games
        </Link>
        <Link to="/circles/$id/settings" params={{ id }} activeProps={{ 'aria-current': 'page' }}>
          Settings
        </Link>
        <Link to="/circles/$id/changes" params={{ id }} activeProps={{ 'aria-current': 'page' }}>
          Changes
        </Link>
        <Link to="/circles/$id/signups" params={{ id }} activeProps={{ 'aria-current': 'page' }}>
          Sign-ups
        </Link>
      </LinkRow>
      {children}
    </main>
  )
}

function CircleBody({ id }: { id: string }) {
  const people = useCirclePeople(id)
  const data = people.data
  const tables = useMyTables().data
  // Only a circle you run: the form makes a campaign in no other.
  const circle = useCirclesIRun().circles.find(c => c.id === id)
  const connected = circle?.connected

  return (
    <CircleFrame id={id}>
      {people.isError ? (
        <div className="notice error">
          <p>{people.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {circle && tables && !tables.some(table => table.circleId === id) ? (
        <section className="panel">
          <h2 className="panel-head label">Make your first campaign</h2>
          <div className="panel-body stack" style={{ gap: 12 }}>
            <p className="muted">
              {circle.staging
                ? 'Give it a name. In a test circle only you see it.'
                : 'Give it a name, and you’ll get a link to send your players.'}
            </p>
            <div className="row">
              <Button variant="primary" href={makeCampaignHref(id)}>
                Make a campaign
              </Button>
              {connected === false ? (
                <Button href={`/circles/${encodeURIComponent(id)}/settings`}>
                  Connect a Discord server
                </Button>
              ) : null}
            </div>
            {connected === false ? (
              <p className="muted" style={{ fontSize: 13 }}>
                With a server, Kith.town’s bot posts sessions and reminders there. You can do that
                later.
              </p>
            ) : null}
          </div>
        </section>
      ) : null}
      {data ? (
        <section className="panel">
          <div className="panel-head label">
            <span>Its GM</span>
          </div>
          <div className="panel-body stack" style={{ gap: 16 }}>
            <p className="muted" style={{ fontSize: 13 }}>
              A circle’s GM adds its games, changes its settings and answers for any of its
              campaigns. Each campaign’s own GMs run that campaign too.
            </p>
            <ul className="people-list">
              {data.owner ? (
                <li>
                  <Face person={data.owner} />
                  <span className="gm-word">GM</span>
                </li>
              ) : null}
            </ul>
          </div>
        </section>
      ) : null}
      {data ? <CircleGames circleId={id} /> : null}
    </CircleFrame>
  )
}

function Face({ person }: { person: Person }) {
  return (
    <span className="person">
      {person.avatarUrl ? <img src={person.avatarUrl} alt="" width={28} height={28} /> : null}
      <span>{person.name}</span>
    </span>
  )
}
