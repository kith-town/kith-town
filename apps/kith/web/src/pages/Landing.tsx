import { Link } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useHomes, useMe, type GameSummary } from '../api.ts'
import { inDays, leadChip, stamp } from '../format.ts'
import { Markdown } from '../markdown.tsx'
import { signInHref } from '../signin.ts'
import { Header } from '../components/Header.tsx'
import { GameMarks } from '../components/GameMarks.tsx'
import { LIT_TABLE_COAL } from '../components/TableMotif.tsx'
import { Button } from '@kithtown/ui/react/button'
import { JrvsWorksStamp } from '@kithtown/ui/react/jrvs-works-stamp'
import { KithTownStamp } from '@kithtown/ui/react/kithtown-stamp'

/** How long each game holds the screen before the next one comes in. */
const HOLD_MS = 7000

/**
 * The front door for someone who has not signed in: one screen,
 * each game in turn with its own art, and a way in at the bottom.
 *
 * It shows what the hub shows a stranger, nothing more: the games are read
 * from `/api/v1/homes`, where visibility is already decided, so a test game
 * or a members-only one never reaches this page. Running games come first and
 * finished ones after, so the slideshow is both what is on now and what has
 * been played.
 */
export function Landing() {
  const homes = useHomes()
  const all = homes.data?.games ?? []
  const slides = [
    ...all.filter(g => g.state !== 'CONCLUDED'),
    ...all.filter(g => g.state === 'CONCLUDED')
  ]

  useNoScroll()

  return (
    <div className="show" data-st-mode="dark">
      <Top about={!homes.isPending && slides.length > 0} />
      {homes.isPending ? null : slides.length === 0 ? (
        <Empty loaded={homes.data !== undefined} />
      ) : (
        <Slides slides={slides} />
      )}
    </div>
  )
}

/**
 * Signed out: the name, and on the slides what Kith is (the empty room says it
 * larger). Signed in, the slideshow is one more page of the site, so it wears
 * the site header, floating over the art as text.
 */
function Top({ about }: { about: boolean }) {
  const signedIn = useMe().data?.signedIn === true
  if (signedIn) return <Header over />
  return (
    <header className="show-top">
      <Link to="/" className="wordmark words-card" aria-label="Kith.town">
        <img src="/brand/kith-wordmark-small-line-coal.svg" alt="" height="30" />
      </Link>
      {about ? <p className="show-about words-card">Campaigns on Kith.town</p> : null}
    </header>
  )
}

/** With no games anyone may see, the lit table holds the room. */
function Empty({ loaded }: { loaded: boolean }) {
  return (
    <>
      <main>
        <img className="show-mark" src={LIT_TABLE_COAL} alt="" aria-hidden="true" />
        <div className="show-slide-words" style={{ position: 'relative' }}>
          <h1>Campaigns on Kith.town</h1>
          <p className="show-tagline">
            {loaded ? 'No public campaigns right now.' : 'They didn’t load. Try again.'}
          </p>
        </div>
      </main>
      <Footer />
    </>
  )
}

function Slides({ slides }: { slides: GameSummary[] }) {
  // Where the show is, where it came from, and which way it moved, so the
  // incoming game slides in from that side and the outgoing one slides away.
  const [turn, setTurn] = useState<{ at: number; from: number | null; dir: 1 | -1 }>({
    at: 0,
    from: null,
    dir: 1
  })
  const [held, setHeld] = useState(false)
  const [paused, setPaused] = useState(false)
  const calm = useReducedMotion()
  const count = slides.length
  const at = turn.at
  const index = at % count

  const go = useCallback(
    (step: number) =>
      setTurn(t => ({
        at: (((t.at + step) % count) + count) % count,
        from: t.at,
        dir: step < 0 ? -1 : 1
      })),
    [count]
  )
  const jump = (i: number) => {
    if (i !== at) setTurn({ at: i, from: at, dir: i < at ? -1 : 1 })
  }

  // Moving on until somebody presses Pause: a press on a dot, a swipe or a key
  // restarts the count, and it holds while a keyboard user is on a slide's
  // link, until they move off it. (A hover pause would stop it for good: the slide fills
  // the screen, so the pointer is always over it.) Hidden tabs skip a turn.
  // Someone who asked their system for less motion moves it themselves.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `at` restarts the timer, so a slide moved by hand gets its full turn
  useEffect(() => {
    if (held || paused || calm || count < 2) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') go(1)
    }, HOLD_MS)
    return () => window.clearInterval(timer)
  }, [at, held, paused, calm, count, go])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') go(1)
      if (event.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go])

  const touch = useRef<number | null>(null)

  return (
    <>
      <main className="show-main">
        <section
          className="show-slides"
          aria-roledescription="carousel"
          aria-label="Campaigns"
          onFocus={e => {
            // Keyboard focus only: a click focuses too, and would hold it for good.
            if (e.target instanceof HTMLElement && e.target.matches(':focus-visible')) setHeld(true)
          }}
          onBlur={e => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(false)
          }}
          onTouchStart={e => {
            touch.current = e.touches[0]?.clientX ?? null
          }}
          onTouchEnd={e => {
            const from = touch.current
            const to = e.changedTouches[0]?.clientX
            touch.current = null
            if (from === null || to === undefined || Math.abs(to - from) < 40) return
            go(to < from ? 1 : -1)
          }}
        >
          {slides.map((game, i) => (
            <Slide
              key={`${game.kind}:${game.slug}`}
              game={game}
              current={i === index}
              motion={
                i === index && turn.from !== null
                  ? turn.dir > 0
                    ? 'in-next'
                    : 'in-prev'
                  : i === turn.from
                    ? turn.dir > 0
                      ? 'out-next'
                      : 'out-prev'
                    : undefined
              }
              position={`${i + 1} of ${count}`}
            />
          ))}
        </section>
      </main>
      <Footer
        marks={
          slides[index] ? (
            <GameChips key={`${slides[index].kind}:${slides[index].slug}`} game={slides[index]} />
          ) : null
        }
      >
        {count > 1 ? (
          <div className="show-turns">
            {/* biome-ignore lint/a11y/useSemanticElements: a row of dot buttons; a fieldset would add a legend and its own box */}
            <div className="show-dots" role="group" aria-label="Choose a campaign">
              {slides.map((game, i) => (
                <button
                  key={`${game.kind}:${game.slug}`}
                  type="button"
                  aria-label={game.name}
                  aria-current={i === index ? 'true' : undefined}
                  onClick={() => jump(i)}
                >
                  {i === index && !held && !paused && !calm ? (
                    <span key={at} className="fill" style={{ animationDuration: `${HOLD_MS}ms` }} />
                  ) : null}
                </button>
              ))}
            </div>
            {/* Asked for less motion, it never moves by itself. */}
            {calm ? null : (
              <button
                type="button"
                className="show-pause"
                aria-label={paused ? 'Play the slideshow' : 'Pause the slideshow'}
                onClick={() => setPaused(!paused)}
              >
                {paused ? 'Play' : 'Pause'}
              </button>
            )}
          </div>
        ) : null}
      </Footer>
    </>
  )
}

type Motion = 'in-next' | 'in-prev' | 'out-next' | 'out-prev'

function Slide({
  game,
  current,
  position,
  motion
}: {
  game: GameSummary
  current: boolean
  position: string
  /** How this slide is moving: coming in, or going out, and from which side. */
  motion?: Motion | undefined
}) {
  return (
    <article
      className="show-slide"
      aria-roledescription="slide"
      aria-label={`${game.name}, ${position}`}
      aria-hidden={current ? undefined : true}
      data-current={current ? '' : undefined}
      data-motion={motion}
      inert={current ? undefined : true}
    >
      {game.imageUrl ? (
        <div
          className="show-art"
          style={{ backgroundImage: `url("${encodeURI(game.imageUrl)}")` }}
        />
      ) : (
        <img className="show-mark" src={LIT_TABLE_COAL} alt="" aria-hidden="true" />
      )}
      {/* Over a picture the words sit on a soft frosted card, so bright art can't wash them out. */}
      <div className={game.imageUrl ? 'show-slide-words words-card' : 'show-slide-words'}>
        <h1>
          {game.state === 'CONCLUDED' ? game.name : <GameLink game={game}>{game.name}</GameLink>}
        </h1>
        {game.tagline ? <p className="show-tagline">{game.tagline}</p> : null}
        {game.pitch ? (
          <div className="show-pitch">
            <Markdown source={game.pitch} />
          </div>
        ) : null}
        <div className="row gap-16">
          {game.next ? (
            <span className="num">
              Next session {inDays(game.next)}, {stamp(game.next)}
            </span>
          ) : null}
          {game.open ? <span className="pill accent">Accepting signups</span> : null}
        </div>
      </div>
    </article>
  )
}

function GameLink({ game, children }: { game: GameSummary; children: ReactNode }) {
  return (
    <Link to="/games/$slug" params={{ slug: game.slug }}>
      {children}
    </Link>
  )
}

/** A game's line on its slide: its system, who runs it, and its theme (played only on a press). */
function GameChips({ game }: { game: GameSummary }) {
  return <GameMarks system={game.label} lead={leadChip(game)} soundUrl={game.soundUrl} />
}

/** The bottom of the slideshow: the dots on the left, the game's chips just above the way in. */
function Footer({ children, marks }: { children?: ReactNode; marks?: ReactNode }) {
  // Signed in, the slideshow is at /slideshow, and the way out is back to Kith.
  const signedIn = useMe().data?.signedIn === true
  return (
    <footer className="show-bottom">
      {children ?? <span />}
      <div className="show-way-in">
        {marks}
        <div className="row gap-12">
          {/* The Kith.town and JRVS.works stamps, on the way-in row so the bar grows no taller. */}
          {/* On a phone the row has room for the Kith.town mark only (styles.css). */}
          <KithTownStamp className="show-made show-made-wide" />
          <KithTownStamp className="show-made show-made-narrow" markOnly />
          <JrvsWorksStamp className="show-made" />
          {/* The site footer's one link this bar needs: signed out, nothing else here reaches it. */}
          {signedIn ? null : (
            <a className="show-privacy" href="/privacy">
              Privacy
            </a>
          )}
          {signedIn ? (
            <Link to="/" className="btn">
              Back to Kith.town
            </Link>
          ) : (
            <>
              <span className="muted show-hint">Playing in one of these?</span>
              <Button variant="primary" href={signInHref()}>
                Sign in
              </Button>
            </>
          )}
        </div>
      </div>
    </footer>
  )
}

/** The landing is one screen: the page under it doesn't scroll while it is up, unless the window is too short for it (styles.css). */
function useNoScroll() {
  useEffect(() => {
    const root = document.documentElement
    root.classList.add('no-scroll')
    return () => root.classList.remove('no-scroll')
  }, [])
}

const REDUCE = '(prefers-reduced-motion: reduce)'

function useReducedMotion(): boolean {
  const [calm, setCalm] = useState(() => window.matchMedia(REDUCE).matches)
  useEffect(() => {
    const query = window.matchMedia(REDUCE)
    const update = () => setCalm(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return calm
}
