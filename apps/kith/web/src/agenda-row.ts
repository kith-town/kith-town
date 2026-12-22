import type { Intent } from './api.ts'

/** One session on the agenda. Mirrors `AgendaEntry` in src/api/v1/agenda-schema.ts. */
export interface AgendaRow {
  sessionId: string
  title: string
  startsAt: number
  endsAt: number
  state: string
  location: string | null
  campaignId: string | null
  campaignName: string | null
  rosterSize: number
  tally: { in: number; out: number; maybe: number; noReply: number }
  quorum: {
    rule: string
    required: number | null
    saidIn: number
    /** How many of its own people can't make it. */
    saidOut: number
    roster: number
    met: boolean
    confirmed: boolean
  }
  inJeopardy: boolean
  /** A date poll is open to move it. */
  moving: boolean
  mine: boolean
  canAnswer: boolean
  /** You keep a seat but aren't down to play, so your answer isn't taken. */
  ghost: boolean
  myIntent: Intent | null
  /** You're out, and the GM already plays without you. */
  excused: boolean
  /** The circle the table belongs to. */
  circleId: string
  /** Your seat at the table: running it, playing, or none (a row you only see). */
  role: 'gm' | 'player' | null
}
