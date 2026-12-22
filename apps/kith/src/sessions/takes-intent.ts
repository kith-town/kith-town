/** Whether a click may still change what somebody said. */
export function takesIntent(session: { state: string }): boolean {
  return session.state !== 'LOCKED' && session.state !== 'CANCELLED' && session.state !== 'PLAYED'
}

/** Why the click did nothing, in the words that say what happened. */
export function intentClosed(state: string): string {
  switch (state) {
    case 'LOCKED':
      return 'This session’s settled. Talk to whoever’s running it.'
    case 'CANCELLED':
      return 'This session was called off.'
    default:
      return 'This session has already been played.'
  }
}
