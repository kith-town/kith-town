/**
 * Whether somebody was signed in here the last time Kith said, kept as the width their account
 * button took. The header is drawn from it until Kith answers, so it is right from the first
 * frame and its links never move. Nothing else reads it: who is here is only ever Kith's answer.
 */
const KEY = 'kith.account-width'

/** The width to hold for the account button, or null where nobody was signed in. */
export function accountWidth(): number | null {
  try {
    const kept = Number(localStorage.getItem(KEY))
    return kept > 0 ? kept : null
  } catch {
    return null
  }
}

export function keepAccountWidth(width: number | null): void {
  try {
    if (width) localStorage.setItem(KEY, String(Math.round(width)))
    else localStorage.removeItem(KEY)
  } catch {
    // Storage is off: the header fills in once Kith answers.
  }
}
