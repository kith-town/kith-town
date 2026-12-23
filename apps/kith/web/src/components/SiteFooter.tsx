import { Link } from '@tanstack/react-router'
import { Footer } from '@kithtown/ui/react/footer'

/**
 * The foot of every scrolling page: Kith's own links on the left and the
 * Kith.town and JRVS.works stamps on the right, on one slim line. The one-screen
 * slideshow and a game's signed-out page show the stamps in their own bottom bar instead
 * (Landing.tsx), so the footer stays hidden under them.
 */
export function SiteFooter({
  signedIn,
  waiting = false
}: {
  signedIn: boolean
  /** Who is looking isn't known yet, so neither are its links: its room is kept, unseen. */
  waiting?: boolean
}) {
  return (
    <Footer className={waiting ? 'site-footer waiting' : 'site-footer'} label="Kith.town">
      {/* The code of conduct is behind sign-in, like the rest of the app. */}
      {signedIn ? <Link to="/coc">Code of conduct</Link> : null}
      <Link to="/how-to-use">How to use</Link>
      {/* Open to everyone: its page asks a signed-out reader to sign in there. */}
      <Link to="/feedback">Suggest or report</Link>
      {/* What's new lives in the signed-in shell, like the rest of the app. */}
      {signedIn ? <Link to="/changelog">What’s new</Link> : null}
      <Link to="/about">About</Link>
      <Link to="/privacy">Privacy</Link>
    </Footer>
  )
}
