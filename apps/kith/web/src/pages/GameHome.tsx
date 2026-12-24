import { useState, type ReactNode } from 'react'
import { Link, Navigate, useParams } from '@tanstack/react-router'
import { throughHandOff } from '../../../src/hand-off-sites.ts'
import {
  ApiError,
  useHome,
  useMe,
  useMyTables,
  type CampaignHome,
  type GameSummary,
  type HomeBase,
  type Listing,
  type AgendaRow as Row,
  type TableLink
} from '../api.ts'
import type { Seat } from '../api.ts'
import { AgendaRow, CalledOff, nextOn } from '../components/AgendaRow.tsx'
import { CampaignConduct } from '../components/CampaignConduct.tsx'
import { CalendarLink } from '../components/CalendarLink.tsx'
import { CancelSession } from '../components/CancelSession.tsx'
import { SignupButtons } from '../components/SignupButtons.tsx'
import { ToPage } from '../components/To.tsx'
import { cadence, zoneShort, dayHeading, dayOf, inDays } from '../format.ts'
import { LinkRow, NewLink, NewPage, VIS_LABEL } from './Table.tsx'
import { Markdown } from '../markdown.tsx'
import { NextUp } from '../components/NextSession.tsx'
import { SplitBlank, SplitPage } from '../components/SplitPage.tsx'
import { GameMarks } from '../components/GameMarks.tsx'
import { StillSlide } from './Landing.tsx'
import { Header } from '../components/Header.tsx'
import { Unreached, unreached } from '../components/Unreached.tsx'
import { useGameApp } from '../pwa.ts'
import { usePageTitle } from '../title.ts'
import { accountWidth } from '../was-signed-in.ts'
import { LinesAndVeils } from '../components/LinesAndVeils.tsx'
import { SuggestionBox } from '../components/Safety.tsx'
import { PastSessions } from '../components/PastSessions.tsx'
import { Button } from '@kithtown/ui/react/button'
import { LeaveCampaign } from '../components/LeaveCampaign.tsx'
import { MembersOnly } from '../components/MembersOnly.tsx'
import { YourCharacter } from '../components/YourCharacter.tsx'
import { Unloaded } from '../components/Notice.tsx'

const STATE_EYEBROW: Record<string, string> = {
  FORMING: 'New campaign',
  RUNNING: 'Campaign',
  HIATUS: 'On a break',
  CONCLUDED: 'Played to the end'
}

/** A game's home base: `/games/<slug>`, a campaign. */
export function GameHome() {
  const { slug } = useParams({ from: '/games/$slug' })
  const home = useHome(slug)
  const me = useMe()
  const signedIn = me.data?.signedIn === true
  useGameApp(home.data ? slug : undefined)
  usePageTitle(home.data?.home.listing.name)

  if (unreached(me)) return <Unreached me={me} />
  // An old address must never dead-end (Jrvs): a board game's page (retired
  // with game days) or a campaign this person cannot see goes to the list of
  // games, or signed out is asked to sign in. Any other failure says so.
  if (home.error instanceof ApiError && home.error.status === 404 && !me.isPending)
    return signedIn ? (
      // Seen a moment ago, they have just left it: nothing to explain.
      <Navigate to="/games" search={home.data ? {} : { gone: true }} replace />
    ) : (
      <MembersOnly />
    )
  const missing = home.error instanceof ApiError && home.error.status === 404
  if (!home.data && home.errorUpdateCount > 0 && !missing)
    return (
      <>
        <Header coal />
        <SplitPage name="Kith.town couldn’t load this campaign">
          <div className="stack halves-main">
            <Unloaded what="This campaign" query={home} />
          </div>
        </SplitPage>
      </>
    )
  if (!home.data || me.isPending)
    return signedIn || (me.isPending && accountWidth() !== null) ? (
      <>
        <Header coal />
        <SplitBlank beside />
      </>
    ) : (
      <div className="show" data-st-mode="dark" aria-busy="true" />
    )
  const data = home.data.home
  if (!signedIn) return <PublicGame home={data} />
  return <CampaignBase home={data} />
}

/** What a slide says about nobody but its organiser: no seats, no next session. */
const BLANK = {
  pitch: null,
  logoUrl: null,
  soundUrl: null,
  players: 0,
  capacity: null,
  next: null,
  mine: false
} as const

/**
 * Signed out, a home base is the game's slide from the front page, standing
 * still: what the game is, who runs it, when a public one meets, and the way
 * in, nothing about who plays or where.
 * This is also what a game's join link shows: there is no separate splash. If
 * the game is accepting signups, "I Want To Play" is on it; if not, nothing is.
 */
function PublicGame({ home }: { home: HomeBase }) {
  return <PublicSlide listing={home.listing} />
}

/** A listing as a slide: what it is and who runs it, with nothing about who plays. */
function listingSlide(listing: Listing): GameSummary {
  return {
    ...BLANK,
    kind: 'campaign',
    slug: listing.id,
    name: listing.name,
    state: listing.state,
    label: listing.system ?? listing.game?.name ?? null,
    tagline: listing.tagline,
    pitch: listing.pitch,
    imageUrl: listing.heroUrl ?? listing.logoUrl,
    lead: listing.lead,
    soundUrl: listing.soundUrl,
    open: listing.open
  }
}

/** Its regular day and time, or the day it is set to begin, with the zone that is in: somebody may keep other hours than it does. */
function meets(listing: Listing): string[] {
  const { startsAt, intervalWeeks } = listing.when
  // Its old schedule outlives it, and a break.
  if (!startsAt || listing.state === 'CONCLUDED' || listing.state === 'HIATUS') return []
  // One that never repeats has a day set to begin with; once started, it meets when its sessions say.
  if (!intervalWeeks && (listing.state !== 'FORMING' || startsAt * 1000 < Date.now())) return []
  const chips = cadence(listing)
  return [...chips.slice(0, -1), `${chips.at(-1)} ${zoneShort(startsAt)}`.trim()]
}

/** Whose campaign it is and, when anyone may see it, its regular day and time. Never where. */
function Facts({ listing }: { listing: Listing }) {
  const when = listing.visibility === 'public' ? meets(listing).join(', ') : ''
  return (
    <p className="row" style={{ gap: '4px 18px', fontSize: 14 }}>
      {when ? <span className="num">{when}</span> : null}
      <RunBy listing={listing} />
    </p>
  )
}

/** A slide standing still, with the listing's signup when it is open. */
function PublicSlide({
  listing,
  game = listing ? listingSlide(listing) : undefined
}: {
  listing: Listing | undefined
  game?: GameSummary | undefined
}) {
  if (!game) return null
  return (
    <StillSlide
      game={game}
      facts={listing ? <Facts listing={listing} /> : undefined}
      action={listing?.open ? <SignupButtons listing={listing} /> : undefined}
    />
  )
}

function CampaignBase({ home }: { home: CampaignHome }) {
  const { listing, roster, upcoming, links, pages, canEdit, member } = home
  const { next, off, later } = nextOn(upcoming)
  const viewer = useMe().data
  const me = viewer?.signedIn ? viewer.user.id : undefined
  // Its GM has no seat to ask for: theirs is the way to run it. A seat's own mark is a player's only.
  const runs = roster.some(seat => seat.role === 'gm' && seat.person?.id === me)
  // Its GM, or whoever runs its circle, as the server lets them.
  const writes = canEdit || runs
  const forming = listing.state === 'FORMING'
  // In the game, a place in one still forming too: whose lines and veils they are (`isPlayingIn`).
  const plays = runs || roster.some(seat => seat.mine && !seat.signup) || listing.mine === 'in'
  // Once it runs, a player has their seat on the roster: here is only what is left to do.
  const wayIn =
    listing.state === 'CONCLUDED'
      ? false
      : listing.mine === 'in' && !forming
        ? listing.invite !== null
        : listing.mine !== null || listing.open
  const kind = 'campaign'
  const id = listing.id
  const when = meets(listing)
  const days = new Map<string, Row[]>()
  // The next one is in the side, with your answer to it.
  for (const row of later) {
    const day = dayOf(row.startsAt)
    days.set(day, [...(days.get(day) ?? []), row])
  }

  const where = listing.where === 'voice' ? 'Voice' : listing.where
  const state = STATE_EYEBROW[listing.state]

  return (
    <>
      <Header coal />
      <SplitPage
        name={listing.name}
        over={
          listing.logoUrl ? <img className="base-logo" src={listing.logoUrl} alt="" /> : undefined
        }
        sideLabel="The campaign"
        actions={
          runs ? (
            <Button variant="primary" href={`/tables/${encodeURIComponent(id)}`}>
              Run it
            </Button>
          ) : wayIn ? (
            <SignupButtons listing={listing} />
          ) : null
        }
        side={
          <>
            {listing.heroUrl ? <img className="side-art" src={listing.heroUrl} alt="" /> : null}
            {listing.tagline ? <p className="side-tagline">{listing.tagline}</p> : null}
            <GameMarks
              kind={state ?? null}
              system={listing.system ?? listing.game?.name ?? null}
              lead={listing.lead ? `GM: ${listing.lead.name}` : null}
              soundUrl={listing.soundUrl}
            >
              {home.calendarUrl ? <CalendarLink url={home.calendarUrl} /> : null}
            </GameMarks>
            {when.length > 0 || where ? (
              <p className="side-line">{[when.join(', '), where].filter(Boolean).join(' · ')}</p>
            ) : null}
            <RunBy listing={listing} />
            <CalledOff off={off} last={!next} />
            {next ? (
              <NextUp key={next.sessionId} row={next} within={listing.name}>
                {canEdit ? <CancelSession row={next} /> : null}
              </NextUp>
            ) : null}
            <Roster
              slug={home.slug}
              seats={roster}
              links={links}
              over={listing.state === 'CONCLUDED'}
              title={listing.state === 'FORMING' ? 'Signed up so far' : 'Party'}
              empty={
                !forming
                  ? 'Nobody’s in the party yet.'
                  : canEdit || runs || !listing.open
                    ? 'Nobody’s signed up yet.'
                    : 'Nobody’s signed up yet. Be the first.'
              }
            >
              <LeaveCampaign home={home} />
            </Roster>
          </>
        }
      >
        <div className="stack halves-main">
          <section className="panel">
            <div className="panel-head label">
              <h2>{next ? 'After that' : 'Coming up'}</h2>
              <Link to="/agenda">Full agenda</Link>
            </div>
            {later.length === 0 ? (
              <p className="panel-body muted">
                {next
                  ? 'Nothing else on the calendar yet.'
                  : listing.state === 'FORMING'
                    ? 'Sessions go on the calendar once the table is set.'
                    : 'Nothing on the calendar. Yet.'}
              </p>
            ) : (
              [...days.entries()].map(([day, list]) => (
                <div key={day}>
                  <div className="label" style={{ padding: '10px 16px 0' }}>
                    {dayHeading(day)}, {inDays(list[0]!.startsAt)}
                  </div>
                  {list.map(row => (
                    <div key={row.sessionId}>
                      <AgendaRow row={row} within={listing.name} tally={false} />
                      {canEdit ? <CancelSession row={row} /> : null}
                    </div>
                  ))}
                </div>
              ))
            )}
          </section>

          <PastSessions past={home.past ?? []} canName={home.canName} />

          {listing.pitch ? (
            <section className="stack">
              <h2 className="label">The pitch</h2>
              <div className="prose">
                <Markdown source={listing.pitch} />
              </div>
            </section>
          ) : null}

          {pages.length > 0 || writes ? (
            <section className="panel">
              <div className="panel-head label">
                <h2>Pages</h2>
              </div>
              {pages.length === 0 ? (
                <p className="panel-body muted">
                  House rules, a recap of the world, anything your players should find again.
                </p>
              ) : null}
              {pages.map(page => (
                <div key={page.slug} className="link-row">
                  <ToPage kind={kind} id={id} slug={page.slug}>
                    {page.title}
                  </ToPage>
                  {writes ? <span className="pill">{VIS_LABEL[page.visibility]}</span> : null}
                </div>
              ))}
              {writes ? <NewPage kind={kind} id={id} /> : null}
            </section>
          ) : null}

          {links.length > 0 || writes ? (
            <section className="panel">
              <h2 className="panel-head label">Links</h2>
              {links.length === 0 ? (
                <p className="panel-body muted">Your map, your rules, wherever you play.</p>
              ) : null}
              {links.map(link => (
                <LinkRow
                  key={link.id}
                  link={link}
                  canEdit={writes}
                  removable={!link.id.startsWith('cms:')}
                  kind={kind}
                  id={id}
                />
              ))}
              {writes ? <NewLink kind={kind} id={id} runsCircle={canEdit} /> : null}
            </section>
          ) : null}
          {plays ? <LinesAndVeils slug={home.slug} /> : null}
          <SuggestionBox slug={home.slug} />
          {/* Last, so nothing above it moves when it arrives. */}
          <CampaignConduct slug={home.slug} />
          <EditPageLink id={listing.id} maybe={canEdit || member} />
        </div>
      </SplitPage>
    </>
  )
}

/** The roster as a table in the sidebar: Discord faces, characters, the GM lit. */
function Roster({
  slug,
  seats,
  links,
  over,
  title,
  empty,
  children
}: {
  slug: string
  seats: Seat[]
  links: TableLink[]
  over: boolean
  title: string
  empty: string
  children?: ReactNode
}) {
  const mine = seats.find(seat => seat.mine)
  return (
    <section className="panel" id="roster">
      <h2 className="panel-head label">{title}</h2>
      <RosterRows seats={seats} empty={empty} />
      {mine ? <YourCharacter slug={slug} seat={mine} links={links} over={over} /> : null}
      {children}
    </section>
  )
}

/** Discord's own default face, for a seat whose person is kept to the table. */
const ANONYMOUS_AVATAR = 'https://cdn.discordapp.com/embed/avatars/0.png'

function RosterRows({
  seats,
  empty,
  characters = true
}: {
  seats: Seat[]
  empty: string
  characters?: boolean
}) {
  if (seats.length === 0) return <p className="panel-body muted">{empty}</p>
  return (
    <table className="roster">
      <thead className="visually-hidden">
        <tr>
          <th>Avatar</th>
          <th>Player</th>
          {characters ? <th>Character</th> : null}
        </tr>
      </thead>
      <tbody>
        {seats.map((seat, i) => (
          <tr
            key={`${seat.role}-${seat.person?.id ?? i}`}
            className={seat.role === 'gm' ? 'gm' : undefined}
          >
            <td className="roster-face">
              <img
                className="discord-avatar"
                src={seat.person?.avatarUrl ?? ANONYMOUS_AVATAR}
                alt=""
                width="28"
                height="28"
                // A blocked CDN leaves the round placeholder, not a broken-image glyph.
                onError={e => {
                  e.currentTarget.style.visibility = 'hidden'
                }}
              />
            </td>
            <td className="roster-user">
              {seat.person?.name ?? <span className="muted">Kept to the table</span>}
              {seat.state === 'waitlisted' ? <span className="muted"> (waitlist)</span> : null}
            </td>
            {characters ? (
              <td className="roster-character">
                {seat.role === 'gm' ? (
                  <span className="gm-word">GM</span>
                ) : (
                  <>
                    {seat.character && seat.sheetUrl ? (
                      <a
                        // Through the hand-off only your own: it would make you an account there.
                        href={seat.mine ? throughHandOff(seat.sheetUrl) : seat.sheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {seat.character}
                      </a>
                    ) : (
                      (seat.character ?? <span className="muted">—</span>)
                    )}
                  </>
                )}
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/**
 * For whoever runs this table: the way to what its page says. Asked of the
 * dashboard's list (canAct), and only by somebody who could be on it: an
 * organiser, or somebody at the table, where its GMs are.
 */
function EditPageLink({ id, maybe }: { id: string; maybe: boolean }) {
  const runs = (useMyTables(maybe).data ?? []).some(t => t.id === id)
  return runs ? (
    <p className="muted" style={{ fontSize: 13 }}>
      You run this campaign.{' '}
      <Link to="/tables/$id/page" params={{ id }}>
        Change what its page says
      </Link>
    </p>
  ) : null
}

/** The circle whose campaign it is, linked to its page, when it isn't Kith's own: the hub lists every circle's. */
function RunBy({ listing, className }: { listing: Listing; className?: string }) {
  const { id, name, slug } = listing.circle
  if (id === 'kith' || !name) return null
  return slug === null ? (
    <span className={className}>Run by {name}</span>
  ) : (
    <Link to="/c/$slug" params={{ slug }} className={className}>
      Run by {name}
    </Link>
  )
}
