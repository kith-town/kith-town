import { useEffect } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Link, useRouterState } from '@tanstack/react-router'
import { useMe } from '../api.ts'
import { useInbox, waitingIn } from '../inbox.ts'
import { useOnlyYours } from '../account.ts'
import { signOut } from '../sign-out.ts'
import { signInHref, signUpHref } from '../signin.ts'
import { AccountMenu } from '@kithtown/ui/react/account-menu'
import { Button } from '@kithtown/ui/react/button'
import { ThemeToggle } from '@kithtown/ui/react/theme-toggle'
import { MODE } from '../mode-options.ts'
import { accountWidth, keepAccountWidth } from '../was-signed-in.ts'
import { FillZones, TellZone } from './FillZones.tsx'
import { InboxCount } from './InboxCount.tsx'
import { ModeArt } from './ModeArt.tsx'
import { Failed } from './Notice.tsx'

/** The menu, and the addresses each of its pages stands over. */
const MENU = [
  { to: '/', label: 'Home', over: /^\/$/ },
  { to: '/agenda', label: 'Agenda', over: /^\/agenda/ },
  // A GM's old addresses are under /tables: the menu is right on the way to the new one.
  {
    to: '/campaigns',
    label: 'Campaigns',
    over: /^\/(?:campaigns|people|circles|tables|table)(?:\/|$)/
  },
  { to: '/inbox', label: 'Inbox', over: /^\/(?:inbox|surveys)/ }
] as const

let watching: ResizeObserver | undefined
/** Keeps the account button's width as it changes: its picture and a longer name land late. */
function watchWidth(menu: HTMLElement | null): void {
  watching?.disconnect()
  watching = undefined
  if (!menu) return
  watching = new ResizeObserver(() => {
    // One taken off the page has no width, which says nothing of who is here.
    if (menu.offsetWidth > 0) keepAccountWidth(menu.offsetWidth)
  })
  watching.observe(menu)
}

/**
 * The one site header. Every signed-in page wears this same header, with the
 * same links in the same places, so moving around Kith never changes the top
 * of the screen.
 *
 * `over` is for a page whose top is a hero image (a home base, a splash, the
 * slideshow): the header floats above the picture as text only, with no bar
 * behind it. Same words, same sizes, only the background goes, and signed out the page's own button
 * is the only filled one. `coal` is for a
 * header on a surface that stays coal in light mode too (a game's splash).
 * `wayIn` is false where the page itself is the way in: signing in, and making an account.
 */
export function Header({
  over = false,
  coal = false,
  wayIn = true
}: {
  over?: boolean
  coal?: boolean
  wayIn?: boolean
}) {
  const me = useMe().data
  // Until Kith says who is here, the header is drawn for whoever was here last, their own part of it unseen.
  const held = me ? null : accountWidth()
  const signedIn = me ? me.signedIn : held !== null
  const inbox = useInbox(me?.signedIn === true)
  useOnlyYours(me?.signedIn ? me.user.id : undefined)
  const leave = useMutation({ mutationFn: () => signOut('/console/logout') })
  const waiting = waitingIn(inbox.data?.items ?? [])
  // The page that is drawn, not the address: that changes first, with the last page still up.
  const page = useRouterState({ select: state => state.matches.at(-1)?.pathname ?? '' })
  const path = useRouterState({ select: state => state.resolvedLocation?.pathname })
  const nobody = me?.signedIn === false
  useEffect(() => {
    if (nobody) keepAccountWidth(null)
  }, [nobody])
  return (
    <header
      className={over ? 'site-header over' : 'site-header'}
      data-st-bar
      data-st-mode={over || coal ? 'dark' : undefined}
    >
      <Link to="/" className={over ? 'wordmark words-card' : 'wordmark'} aria-label="Kith.town">
        {/* Over a picture, or on a surface that stays coal (a game's splash), the art keeps its coal colours. */}
        {over || coal ? (
          <img src="/brand/kith-wordmark-small-line-coal.svg" alt="" width="157" height="30" />
        ) : (
          <ModeArt name="kith-wordmark-small-line" width="157" height="30" />
        )}
      </Link>
      {me?.signedIn ? <FillZones /> : null}
      {me?.signedIn && me.emailTimezone !== undefined ? (
        <TellZone known={me.emailTimezone} />
      ) : null}
      {/* Signed out, there is no app to get around: only the front page and the game pages. */}
      {signedIn ? (
        <nav aria-label="Main" className="site-nav">
          {MENU.map(({ to, label, over: mine }) => (
            <Link
              key={to}
              to={to}
              activeOptions={{ exact: true }}
              {...(mine.test(page) ? { 'aria-current': 'page' as const } : {})}
            >
              {label}
              {to === '/inbox' ? <InboxCount waiting={waiting} /> : null}
            </Link>
          ))}
        </nav>
      ) : (
        // Holds the room the links would, so sign-in sits at the far end.
        <span className="header-room" style={{ flexGrow: 1 }} />
      )}
      {/* Where the row is full (styles.css) it is in the account menu instead, and always in the footer. */}
      <Link to="/how-to-use" className="header-how-to" activeProps={{ 'aria-current': 'page' }}>
        How to use
      </Link>
      {/* Over a picture the page is dark in either mode: there is nothing it would change. */}
      {over ? null : <ThemeToggle className="mode-toggle" {...MODE} />}
      {me?.signedIn ? (
        // Keyed by the page, so choosing a link in it closes it.
        <AccountMenu
          key={path}
          ref={watchWidth}
          className="account-menu"
          name={me.user.name}
          {...(me.user.avatarUrl ? { avatar: me.user.avatarUrl } : {})}
          onStSignOut={event => {
            event.preventDefault()
            leave.mutate()
          }}
        >
          <Link to="/account">Your account</Link>
          <Link to="/how-to-use" className="menu-how-to">
            How to use
          </Link>
          <Link to="/feedback">Suggest or report</Link>
        </AccountMenu>
      ) : held !== null ? (
        <span className="account-menu" style={{ width: held, minHeight: 44 }} />
      ) : wayIn ? (
        <span className="header-sign-in" style={me ? undefined : { visibility: 'hidden' }}>
          <Button variant={over ? 'secondary' : 'primary'} size="sm" href={signInHref()}>
            Sign in
          </Button>
          {over ? null : (
            <Button size="sm" href={signUpHref()}>
              Create account
            </Button>
          )}
        </span>
      ) : null}
      {leave.error ? <Failed style={{ flexBasis: '100%' }}>{leave.error.message}</Failed> : null}
    </header>
  )
}
