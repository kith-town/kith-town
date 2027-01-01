import { Navigate, Outlet, useRouterState } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useMe } from '../api.ts'
import { farewell } from '../farewell.ts'
import { signInHref } from '../signin.ts'
import { Header } from './Header.tsx'
import { Missed } from './Missed.tsx'
import { Unreached } from './Unreached.tsx'

/** The pages anybody may open, which show somebody signed out what is theirs to see. */
const OPEN: readonly string[] = [
  '/shell/',
  '/shell/campaigns/$slug/',
  '/shell/campaigns/$slug/party',
  '/shell/campaigns/$slug/sessions'
]

/**
 * Every page here wears the site header, and is for people who have signed in. Signed out, the
 * only ones are the front page and each campaign's own, as somebody not in it sees it (`OPEN`),
 * which bring a header of their own. A page under a campaign goes to the campaign's own, the list
 * of campaigns to the front page, and anything else asks them to sign in and comes back to it.
 */
export function Shell() {
  const me = useMe()
  // The page that is drawn, not the address: that changes first, with the last page still up.
  const route = useRouterState({ select: state => state.matches.at(-1)?.routeId ?? '' })
  const path = useRouterState({ select: state => state.matches.at(-1)?.pathname ?? '' })
  // A GM looking at their campaign as a stranger sees all of a stranger's page.
  const poster = useRouterState({
    select: state =>
      state.matches.some(m => m.routeId === '/shell/campaigns/$slug' && m.search.as === 'stranger')
  })
  // Not known is not signed out: it keeps the address.
  if (!me.data) return <Unreached me={me} />
  if (!me.data.signedIn) return OPEN.includes(route) ? <Outlet /> : <PublicOnly key={path} />
  return (
    <>
      {poster ? null : <Header coal />}
      <Missed />
      <Outlet />
    </>
  )
}

function PublicOnly() {
  // Read once: while the redirect below is under way the router's location is
  // already the target, and reading it again would send it on to "/".
  const [[path, search]] = useState((): [string, string] => [
    window.location.pathname,
    window.location.search
  ])
  // What only its GM opens is asked for by its GM: they sign in and are back at it.
  const gms =
    /^\/campaigns\/[^/]+\/(?:surveys(?:\/[^/]+)?|settings(?:\/[^/]+)?|sessions\/[^/]+)\/?$/.test(
      path
    )
  const game = gms ? null : path.match(/^\/(?:campaigns|table\/campaign)\/([^/]+)/)
  if (game)
    return (
      <Navigate to="/campaigns/$slug" params={{ slug: decodeURIComponent(game[1]!) }} replace />
    )
  // So is the list of those you run.
  const run = new URLSearchParams(search).get('show') === 'run' && farewell() === null
  if (run) return <AskToSignIn />
  // Deleting one's data signs out on the spot: the front page says goodbye.
  if (/^\/(?:campaigns|find)\/?$/.test(path) || farewell() !== null)
    return <Navigate to="/" replace />
  return <AskToSignIn />
}

/** A page for people who have signed in, opened signed out: sign in, then back to it. */
function AskToSignIn() {
  useEffect(() => window.location.replace(signInHref()), [])
  return <main className="page" aria-busy="true" />
}
