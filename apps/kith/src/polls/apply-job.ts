/** What closing a poll sets in motion, once the close itself has committed. */
export const APPLY_JOB = 'poll.apply'
export type ApplyPayload = {
  pollId?: string
  sessionId?: string
  wasStartsAt?: number
  wasEndsAt?: number
  /** Its move is over, and only the answers it settled are still to be put right (`changeSession`). */
  moved?: number
}
