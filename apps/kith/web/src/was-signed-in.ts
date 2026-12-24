/**
 * What the last visit left to draw the next one's first frame from, before Kith answers: whether
 * somebody was signed in, kept as the width their account button took, how tall the name
 * and the side of a page stood, with the rest under them, which tabs their dashboard had, and
 * whether Home had a session to lead with. Only shapes, so nothing moves when the answers land.
 * Who is here is only ever Kith's answer.
 */
const KEY = 'kith.account-width'
const HEIGHTS_KEY = 'kith.heights'
const RUNS_KEY = 'kith.runs'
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
      localStorage.removeItem(FREE_KEY)
    }
  } catch {
    // Storage is off: the header fills in once Kith answers.
  }
}

/** The parts that have others under them: a side that holds what is next, a name. A campaign has its own. */
export type HeldPart =
  'home' | 'home-free' | 'home-name' | 'dashboard' | `campaign:${string}` | `name:${string}`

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

/** What somebody runs, which is what their dashboard's tabs depend on. */
export type Runs = 'nothing' | 'circle' | 'table'

/** What they ran last time, or undefined where their dashboard was never seen. */
export function ranBefore(): Runs | undefined {
  try {
    const kept = localStorage.getItem(RUNS_KEY)
    return kept === 'nothing' || kept === 'circle' || kept === 'table' ? kept : undefined
  } catch {
    return undefined
  }
}

export function keepRuns(runs: Runs): void {
  try {
    localStorage.setItem(RUNS_KEY, runs)
  } catch {
    // Storage is off: the row's height is held instead.
  }
}
