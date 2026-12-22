/**
 * Exactly one parent, and the one its `kind` names.
 *
 * The campaign half is a CHECK; this is the whole rule, including the half
 * SQLite will not let Kith add without deleting the attendance history to do
 * it. Every path that writes a session goes through this.
 */
export function hasExactlyOneParent(session: {
  kind: string
  campaignId: string | null
  gameDayId: string | null
}): boolean {
  return session.kind === 'campaign_session'
    ? session.campaignId !== null && session.gameDayId === null
    : session.campaignId === null && session.gameDayId !== null
}
