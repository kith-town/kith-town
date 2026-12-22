import { useState, type ReactNode } from 'react'
import { Link, Navigate, useParams } from '@tanstack/react-router'
import { throughHandOff } from '../../../src/hand-off-sites.ts'
import {
  ApiError,
  useCancelSession,
  useCharacter,
  useHome,
  useMe,
  useMyTables,
  type CampaignHome,
  type GameSummary,
  type HomeBase,
  type Listing,
  type AgendaRow as Row,
  type Seat
} from '../api.ts'
import { AgendaRow } from '../components/AgendaRow.tsx'
import { SignupButtons } from '../components/SignupButtons.tsx'
import { ToPage } from '../components/To.tsx'
import { cadence, inDays, stamp } from '../format.ts'
import { LinkRow, VIS_LABEL } from './Table.tsx'
import { Markdown } from '../markdown.tsx'
import { TableMotif } from '../components/TableMotif.tsx'
import { ListingEditor } from '../components/ListingEditor.tsx'
import { GameMarks } from '../components/GameMarks.tsx'
import { StillSlide } from './Landing.tsx'
import { Header } from '../components/Header.tsx'
import { useGameApp } from '../pwa.ts'
import { StopSign, SuggestionBox } from '../components/Safety.tsx'
import { PastSessions } from '../components/PastSessions.tsx'
import { Button } from '@kithtown/ui/react/button'
import { SubmitButton } from '../components/SubmitButton.tsx'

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

  // Wait for both: which page this is depends on who is looking.
  if (home.isPending || me.isPending)
    return (
      <div className={signedIn ? 'splash base' : 'show'} data-st-mode="dark" aria-busy="true" />
    )
  // An old address must never dead-end (Jrvs): a board game's page (retired
  // with game days) or a campaign this person cannot see goes to the list of
  // games, which the signed-out shell turns into the front page. Any other
  // failure says so, and keeps the address to try again.
  if (home.error instanceof ApiError && home.error.status === 404)
    return <Navigate to="/games" replace />
  if (home.isError) {
    return (
      <>
        <Header />
        <main className="page">
          <h1>Kith.town couldn't load this game</h1>
          <p className="muted">{home.error.message}</p>
          <p className="muted">Give it a sec and try again.</p>
        </main>
      </>
    )
  }
  const data = home.data.home
  if (!signedIn) return <PublicGame home={data} />
  return <CampaignBase home={data} />
}

/** What a slide says about nobody but its organiser: no seats, no dates. */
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
 * still: what the game is, who runs it, and the way in, nothing about who
 * plays or when.
 * This is also what a game's join link shows: there is no separate splash. If
 * the game is taking signups, "I Want To Play" is on it; if not, nothing is.
 */
function PublicGame({ home }: { home: HomeBase }) {
  return <PublicSlide listing={home.listing} />
}

/** A listing as a slide: what it is and who runs it, with nothing about who plays or when. */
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
      action={listing?.open ? <SignupButtons listing={listing} /> : undefined}
    />
  )
}

/**
 * The top of a home base: the hero image behind,
 * the round table, a big title. A home base is the game's own front door, so it
 * reads like one rather than like a settings page.
 */
function BaseHero({
  kind,
  lead,
  title,
  tagline,
  heroUrl,
  logoUrl = null,
  soundUrl,
  calendarUrl,
  chips,
  system = null,
  actions,
  children
}: {
  /** What kind of game it is, the first of its chips. */
  kind: string
  /** Who runs it ("GM: Jrvs"), its own chip after the system. */
  lead: string | null
  title: string
  tagline: string | null
  heroUrl: string | null
  /** The game's logo, worn above its title. */
  logoUrl?: string | null
  soundUrl: string | null
  /** The game's calendar feed, offered beside the system and the sound. */
  calendarUrl: string | null
  chips: string[]
  /** The game system, as its own chip: people look for it first. */
  system?: string | null
  /** The way in ("I Want To Play"), set in one row after the game's chips. */
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="splash base" data-st-mode="dark">
      {heroUrl ? (
        <div className="hero" style={{ backgroundImage: `url("${encodeURI(heroUrl)}")` }} />
      ) : null}
      {heroUrl ? null : <TableMotif />}
      <Header over={Boolean(heroUrl)} coal />
      <main>
        {/* Over a picture the words sit on a soft frosted card, so bright art can't wash them out. */}
        <div className={heroUrl ? 'hero-words words-card' : 'hero-words'}>
          {logoUrl ? <img className="base-logo" src={logoUrl} alt="" /> : null}
          <h1>{title}</h1>
          {tagline ? <p className="tagline">{tagline}</p> : null}
          {chips.length > 0 ? (
            <div className="row" style={{ gap: 6 }}>
              {chips.map(chip => (
                <span key={chip} className="chip">
                  {chip}
                </span>
              ))}
            </div>
          ) : null}
          {children}
        </div>
        {/* The game's chips on the left, the way in on the right, in one row. */}
        <div className="row hero-actions">
          <GameMarks kind={kind} system={system} lead={lead} soundUrl={soundUrl}>
            {calendarUrl ? <CalendarLink url={calendarUrl} /> : null}
          </GameMarks>
          {actions ? <div className="row hero-way-in">{actions}</div> : null}
        </div>
      </main>
    </div>
  )
}

/** The next session, big, where the eye lands first. */
function NextUp({ row }: { row: Row }) {
  return (
    <div className="next-up">
      <span className="label">Next up {inDays(row.startsAt)}</span>
      <span className="num next-stamp">{stamp(row.startsAt)}</span>
      <div className="panel" style={{ marginTop: 4 }}>
        <AgendaRow row={row} tally={false} simple={row.quorum.rule === 'unanimous'} />
      </div>
    </div>
  )
}

function CampaignBase({ home }: { home: CampaignHome }) {
  const { listing, roster, upcoming, links, pages, canEdit, member } = home
  const kind = 'campaign'
  const id = listing.id
  const days = new Map<string, Row[]>()
  for (const row of upcoming) days.set(row.day, [...(days.get(row.day) ?? []), row])

  return (
    <>
      <BaseHero
        kind={STATE_EYEBROW[listing.state] ?? 'Campaign'}
        lead={listing.lead ? `GM: ${listing.lead.name}` : null}
        title={listing.name}
        tagline={listing.tagline}
        heroUrl={listing.heroUrl}
        logoUrl={listing.logoUrl}
        soundUrl={listing.soundUrl}
        calendarUrl={home.calendarUrl}
        system={listing.system ?? listing.game?.name ?? null}
        chips={[
          ...cadence(listing),
          listing.where === 'voice' ? 'Voice' : listing.where,
          groupChip(listing)
        ].filter((c): c is string => Boolean(c))}
        actions={listing.open ? <SignupButtons listing={listing} big /> : null}
      >
        {upcoming[0] ? <NextUp row={upcoming[0]} /> : null}
      </BaseHero>
      <main className="page">
        <div className="split">
          <div className="main">
            <section className="panel">
              <h2 className="panel-head label">
                <span>Coming up</span>
                <Link to="/agenda">Full agenda</Link>
              </h2>
              {upcoming.length === 0 ? (
                <p className="panel-body muted">
                  {listing.state === 'FORMING'
                    ? 'Sessions go on the calendar once the table is set.'
                    : 'Nothing on the calendar. Yet.'}
                </p>
              ) : (
                [...days.entries()].map(([day, list]) => (
                  <div key={day}>
                    <div className="label" style={{ padding: '10px 16px 0' }}>
                      {list[0]!.dayLabel}, {inDays(list[0]!.startsAt)}
                    </div>
                    {list.map(row => (
                      <div key={row.sessionId}>
                        <AgendaRow
                          row={row}
                          tally={false}
                          simple={row.quorum.rule === 'unanimous'}
                        />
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

            <section className="panel">
              <h2 className="panel-head label">
                <span>Knowledge</span>
              </h2>
              {pages.length === 0 ? (
                <p className="panel-body muted">
                  {member || canEdit
                    ? 'No pages yet.'
                    : "Nothing public yet. Pull up a chair and you'll see more."}
                </p>
              ) : (
                pages.map(page => (
                  <div key={page.slug} className="link-row">
                    <ToPage kind={kind} id={id} slug={page.slug}>
                      {page.title}
                    </ToPage>
                    <span className="pill">{VIS_LABEL[page.visibility]}</span>
                  </div>
                ))
              )}
            </section>
          </div>

          <aside>
            <Roster
              slug={home.slug}
              seats={roster}
              title={listing.state === 'FORMING' ? 'Signed up so far' : 'Roster'}
              empty={
                listing.state === 'FORMING'
                  ? "Nobody's signed up yet. Be the first."
                  : 'No roster yet.'
              }
            />
            <section className="panel">
              <h2 className="panel-head label">Links</h2>
              {links.length === 0 ? <p className="panel-body muted">No links yet.</p> : null}
              {links.map(link => (
                <LinkRow
                  key={link.id}
                  link={link}
                  canEdit={canEdit}
                  removable={!link.id.startsWith('cms:')}
                  kind={kind}
                  id={id}
                />
              ))}
            </section>
            <SuggestionBox slug={home.slug} />
          </aside>
        </div>
        <EditPageLink id={listing.id} maybe={canEdit || member} />
        {canEdit ? <ListingEditor listing={listing} /> : null}
      </main>
      <StopSign slug={home.slug} game={listing.name} />
    </>
  )
}

/** The roster as a table in the sidebar: Discord faces, characters, the GM lit. */
function Roster({
  slug,
  seats,
  title,
  empty
}: {
  slug: string
  seats: Seat[]
  title: string
  empty: string
}) {
  const mine = seats.find(seat => seat.mine)
  return (
    <section className="panel" id="roster">
      <h2 className="panel-head label">{title}</h2>
      <RosterRows seats={seats} empty={empty} />
      {mine ? <YourCharacter slug={slug} seat={mine} /> : null}
    </section>
  )
}

/**
 * A player's own character: a name and a link to their sheet. Shut
 * until they open it, so the roster stays a roster.
 */
function YourCharacter({ slug, seat }: { slug: string; seat: Seat }) {
  const save = useCharacter(slug)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(seat.character ?? '')
  const [sheetUrl, setSheetUrl] = useState(seat.sheetUrl ?? '')
  const [saved, setSaved] = useState(false)

  if (!open) {
    return (
      <div className="panel-body character-ask">
        {saved ? <p className="notice">Saved. Your character's on the roster.</p> : null}
        <div className="row">
          <Button
            onClick={() => {
              setName(seat.character ?? '')
              setSheetUrl(seat.sheetUrl ?? '')
              setSaved(false)
              setOpen(true)
            }}
          >
            {seat.character ? 'Edit your character' : 'Add your character'}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <form
      className="panel-body character-form"
      onSubmit={e => {
        e.preventDefault()
        if (!name.trim()) return
        save.mutate(
          { name: name.trim(), sheetUrl: sheetUrl.trim() },
          {
            onSuccess: () => {
              setOpen(false)
              setSaved(true)
            }
          }
        )
      }}
    >
      <h3 className="label">Your character</h3>
      <div className="field">
        <label htmlFor="character-name">Name</label>
        <input
          id="character-name"
          value={name}
          maxLength={80}
          required
          autoComplete="off"
          onChange={e => setName(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="character-sheet">Link to your character sheet (optional)</label>
        <input
          id="character-sheet"
          type="url"
          inputMode="url"
          placeholder="https://"
          value={sheetUrl}
          maxLength={500}
          autoComplete="off"
          onChange={e => setSheetUrl(e.target.value)}
        />
      </div>
      {save.error ? <p className="notice error">{save.error.message}</p> : null}
      <div className="row">
        <SubmitButton variant="primary" disabled={save.isPending || !name.trim()}>
          {save.isPending ? 'Saving…' : 'Save character'}
        </SubmitButton>
        <Button onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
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
                  <span className="muted">GM</span>
                ) : (
                  <>
                    {seat.character && seat.sheetUrl ? (
                      <a
                        href={throughHandOff(seat.sheetUrl)}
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
 * Subscribe to this one game, as one calendar icon. `webcal:` hands the feed to
 * the calendar app; for Google, copy the link address and paste it in.
 */
function CalendarLink({ url }: { url: string }) {
  return (
    <a
      className="btn calendar"
      href={url.replace(/^https?:/, 'webcal:')}
      title="Subscribe in your calendar"
    >
      <span className="visually-hidden">Subscribe in your calendar</span>
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" />
      </svg>
    </a>
  )
}

/** Organisers only: call off one session, the same cancel the console makes. */
function CancelSession({ row }: { row: Row }) {
  const cancel = useCancelSession()
  const [asking, setAsking] = useState(false)
  if (row.state === 'CANCELLED' || row.state === 'PLAYED') return null
  return (
    <div className="row" style={{ gap: 10, padding: '0 16px 12px', justifyContent: 'flex-end' }}>
      {asking ? (
        <>
          <span className="muted" style={{ fontSize: 13 }}>
            Call off {stamp(row.startsAt)}? Discord and everyone's calendars hear about it.
          </span>
          <Button
            variant="danger"
            size="sm"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate(row.sessionId, { onSuccess: () => setAsking(false) })}
          >
            Yes, cancel it
          </Button>
          <Button size="sm" onClick={() => setAsking(false)}>
            Keep it
          </Button>
        </>
      ) : (
        <Button size="sm" onClick={() => setAsking(true)}>
          Cancel this session
        </Button>
      )}
      {cancel.error ? (
        <p className="notice error" style={{ flex: '1 1 100%' }}>
          {cancel.error.message}
        </p>
      ) : null}
    </div>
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

/** The group whose table it is, named when it isn't Kith's own: the hub lists every circle's tables. */
function groupChip(listing: Listing): string | null {
  return listing.circle.id === 'kith' || !listing.circle.name
    ? null
    : `Run by ${listing.circle.name}`
}
