import { useParams } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import type { Schemas } from './schemas.ts'
import { api, useMe, type Listing } from './api.ts'
import { cadence, zoneShort } from './format.ts'

type HomeBase = Schemas['HomeBase']

export const useHome = (slug: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: ['home', slug],
    queryFn: () =>
      api<{ asOf: number; home: HomeBase }>(`/api/v1/homes/${encodeURIComponent(slug)}`),
    retry: false,
    // Each part of the page reads it: one that mounts just after a refusal doesn't ask again.
    retryOnMount: query => Date.now() - query.state.errorUpdatedAt > 30_000
  })

/** The campaign whose page this is, for what is on its tabs. */
export function useCampaign() {
  const { slug } = useParams({ from: '/shell/games/$slug' })
  const home = useHome(slug).data?.home
  const me = useMe().data
  const myId = me?.signedIn ? me.user.id : undefined
  // Has the GM's own seat, so has none to ask for.
  const gm = home?.roster.some(seat => seat.role === 'gm' && seat.person?.id === myId) ?? true
  return {
    slug,
    /** Undefined for a GM whose campaign only its circle's GM may see: the page has no Overview then. */
    home,
    /** Its GM, or whoever runs its circle, as the server lets them. A page whose home they can't read is only up for them. */
    runs: home?.canName ?? true,
    gm,
    /**
     * In the game, a place in one still forming too: whose lines and veils they are (`hasLines`).
     * Whoever runs one with no GM of its own is in it as its GM.
     */
    plays:
      gm ||
      (home?.canName === true && !home.roster.some(seat => seat.role === 'gm')) ||
      home?.listing.mine === 'in' ||
      (home?.roster.some(seat => seat.mine && !seat.signup) ?? false)
  }
}

/** Its regular day and time, or the day it is set to begin, with the zone that is in: somebody may keep other hours than it does. */
export function meets(listing: Listing): string[] {
  const { startsAt, intervalWeeks } = listing.when
  // Its old schedule outlives it, and a break.
  if (!startsAt || listing.state === 'CONCLUDED' || listing.state === 'HIATUS') return []
  // One that never repeats has a day set to begin with; once started, it meets when its sessions say.
  if (!intervalWeeks && (listing.state !== 'FORMING' || startsAt * 1000 < Date.now())) return []
  const chips = cadence(listing)
  return [...chips.slice(0, -1), `${chips.at(-1)} ${zoneShort(startsAt)}`.trim()]
}
