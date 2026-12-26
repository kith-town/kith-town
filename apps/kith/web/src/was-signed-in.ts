/**
 * What the last visit left to draw the next one's first frame from, before Kith answers: whether
 * somebody was signed in, kept as the width their account button took, how tall the name
 * and the side of a page stood, with the rest under them, which campaigns they run, whose pages have
 * two tabs more, and whether Home had a session to lead with. Only shapes, so nothing moves when the answers land.
 * Who is here is only ever Kith's answer.
 */
const KEY = 'kith.account-width'
const HEIGHTS_KEY = 'kith.heights'
const RUNS_KEY = 'kith.runs'
const SITES_KEY = 'kith.on-sites'
const FREE_KEY = 'kith.free'

/** The width to hold for the account button, or null where nobody was signed in. */
export function accountWidth(): number | null {
  try {
    const kept = Number(localStorage.getItem(KEY))
    return kept > 0 ? kept : null
  } catch {
    return null
  }
}

/** Null once nobody is signed in here: the rest goes with it. */
export function keepAccountWidth(width: number | null): void {
  try {
    if (width) localStorage.setItem(KEY, String(Math.round(width)))
    else {
      localStorage.removeItem(KEY)
      localStorage.removeItem(HEIGHTS_KEY)
      localStorage.removeItem(RUNS_KEY)
      localStorage.removeItem(SITES_KEY)
      localStorage.removeItem(FREE_KEY)
    }
  } catch {
    // Storage is off: the header fills in once Kith answers.
  }
}

/** The parts that have others under them: a side that holds what is next, a name. A campaign's name has its own. */
export type HeldPart =
  'home' | 'home-free' | 'home-name' | 'home-over' | `name:${string}` | `row:${string}`

/** Newest last; the oldest go once there are more than this. */
const HEIGHTS_KEPT = 60

/** Beside the page a part is as narrow as the side, so it has a height of its own there. */
const at = (part: HeldPart): string =>
  matchMedia('(max-width: 959.98px)').matches ? part : `${part}@wide`

function heights(): Record<string, unknown> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(HEIGHTS_KEY) ?? '{}')
    return kept && typeof kept === 'object' ? { ...kept } : {}
  } catch {
    return {}
  }
}

/** The height to hold for a part, or undefined where it was never seen. */
export function heightOf(part: HeldPart): number | undefined {
  const kept = heights()[at(part)]
  return typeof kept === 'number' && kept > 0 ? kept : undefined
}

export function keepHeight(part: HeldPart, height: number): void {
  try {
    const { [at(part)]: _, ...rest } = heights()
    const kept = [...Object.entries(rest), [at(part), Math.round(height * 100) / 100]].slice(
      -HEIGHTS_KEPT
    )
    localStorage.setItem(HEIGHTS_KEY, JSON.stringify(Object.fromEntries(kept)))
  } catch {
    // Storage is off: the usual height is held instead.
  }
}

/** Whether a campaign had nothing to list over its Overview last time, where that row is one of its own. */
export const wasRowless = (slug: string): boolean => heightOf(`row:${slug}`) === NO_ROW

export const keepRow = (slug: string, there: boolean): void =>
  keepHeight(`row:${slug}`, there ? NO_ROW + 1 : NO_ROW)

/** Kept with the heights, which leave out a nought. */
const NO_ROW = 1

/** Whether Home had no session to lead with last time, so it is only called Home. */
export function wasFree(): boolean {
  try {
    return localStorage.getItem(FREE_KEY) === 'yes'
  } catch {
    return false
  }
}

export function keepFree(free: boolean): void {
  try {
    if (free) localStorage.setItem(FREE_KEY, 'yes')
    else localStorage.removeItem(FREE_KEY)
  } catch {
    // Storage is off: a session's room is held.
  }
}

/** Newest last, as with the heights. */
const RUNS_KEPT = 60

function runs(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(RUNS_KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter(id => typeof id === 'string') : []
  } catch {
    // Not a list: it was one word before each campaign had one page.
    return []
  }
}

/** Whether they ran this campaign last time, so its page is drawn with a GM's tabs from the first frame. */
export const ranBefore = (campaign: string): boolean => runs().includes(campaign)

export function keepRan(campaign: string, ran: boolean): void {
  try {
    const kept = runs()
    if (kept.includes(campaign) === ran) return
    const rest = kept.filter(id => id !== campaign)
    localStorage.setItem(
      RUNS_KEY,
      JSON.stringify((ran ? [...rest, campaign] : rest).slice(-RUNS_KEPT))
    )
  } catch {
    // Storage is off: the last two tabs come in with the name.
  }
}

/** The game sites this campaign was on last time (`Sites`), so their buttons have their room from the first frame. */
export function sitesBefore(campaign: string): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(SITES_KEY) ?? '{}')
    const sites = (kept as Record<string, unknown> | null)?.[campaign]
    return Array.isArray(sites) ? sites.filter(site => typeof site === 'string') : []
  } catch {
    return []
  }
}

export function keepSites(campaign: string, sites: readonly string[]): void {
  if (sitesBefore(campaign).join() === sites.join()) return
  try {
    const kept = Object.entries(JSON.parse(localStorage.getItem(SITES_KEY) ?? '{}') as object)
    const rest = kept.filter(([id]) => id !== campaign).slice(1 - RUNS_KEPT)
    localStorage.setItem(
      SITES_KEY,
      JSON.stringify(Object.fromEntries(sites.length ? [...rest, [campaign, sites]] : rest))
    )
  } catch {
    // Storage is off: the buttons come in with the name.
  }
}
