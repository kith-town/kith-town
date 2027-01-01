import { Navigate, useParams } from '@tanstack/react-router'

/**
 * `/join/<kind>/<id>`, the address of the old splash page, which links in
 * Discord still use. A game has one page and a join link is just that page: a
 * campaign's home base, which shows "Ask to join" when it is taking
 * signups. Kith runs campaigns only, so an old game day's link goes to the list
 * of games (the front page for somebody signed out).
 */
export function Join() {
  const { kind, id } = useParams({ from: '/join/$kind/$id' })
  if (kind === 'campaign') return <Navigate to="/campaigns/$slug" params={{ slug: id }} replace />
  return <Navigate to="/campaigns" replace />
}
