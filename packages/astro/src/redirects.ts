/**
 * Redirects: an old address to its new one, handed to Astro's `redirects`
 * after a check that each is one hop to a real address.
 */

import { withoutBase } from './refusals'

/** Astro's redirect value: a destination, or one with its status. */
export type Redirect =
  string | { status: 300 | 301 | 302 | 303 | 304 | 307 | 308; destination: string }

const destinationOf = (redirect: Redirect): string =>
  typeof redirect === 'string' ? redirect : redirect.destination

const trim = (path: string): string => `/${path.replace(/^\/+|\/+$/g, '')}`

/**
 * Every problem with a redirect table: a source that is not a path, a
 * destination that is neither a path nor an http(s) URL, a redirect to
 * itself, and a chain (a destination that redirects again), which costs a
 * reader a second hop and a search engine its patience.
 */
export function redirectProblems(
  redirects: Readonly<Record<string, Redirect>>,
  base = ''
): string[] {
  const problems: string[] = []
  const sources = new Map<string, string>()
  for (const source of Object.keys(redirects)) {
    const route = trim(source)
    const other = sources.get(route)
    if (other !== undefined) problems.push(`redirects ${other} and ${source} are the same route`)
    else sources.set(route, source)
  }
  for (const [source, redirect] of Object.entries(redirects)) {
    const destination = destinationOf(redirect)
    if (!source.startsWith('/')) problems.push(`redirect source "${source}" does not start with /`)
    // `//host/x` leaves the site, as an http(s) URL does.
    const local = destination.startsWith('/') && !destination.startsWith('//')
    if (!local && !/^(?:https?:)?\/\//.test(destination)) {
      problems.push(
        `redirect ${source} → "${destination}" goes neither to a path nor to an http(s) URL`
      )
      continue
    }
    if (!local) continue
    // A destination may carry Astro's `base` (`/srd/b`); sources never do.
    const bare = destination.split(/[?#]/)[0] ?? destination
    const target = trim(withoutBase(bare, base) ?? bare)
    if (target === trim(source)) problems.push(`redirect ${source} goes to itself`)
    else if (sources.has(target))
      problems.push(
        `redirect chain: ${source} → ${destination} → ${destinationOf(redirects[sources.get(target) ?? ''] ?? '')}`
      )
  }
  return problems
}
