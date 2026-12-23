export type CampaignState = 'FORMING' | 'RUNNING' | 'HIATUS' | 'CONCLUDED'

/** A table's plan, for its Sessions and Settings tabs. Mirrors `CampaignPlan` in src/api/v1/schemas.ts. */
export interface CampaignPlan {
  id: string
  circleId: string
  name: string
  kind: 'run' | 'play' | 'tracked'
  state: CampaignState
  nextStates: CampaignState[]
  gameId: string | null
  gameName: string | null
  quorum: number | null
  capacity: number | null
  maxSessions: number | null
  firstSessionNumber: number
  remaining: number | null
  cadence: { anchor: number | null; intervalWeeks: number | null; stated: boolean }
  /** How long its sessions run: its own hours, its game's usual length, or four hours. */
  usualMinutes: number
  /** Its regular sessions: those a new regular day would move, and the rest that stand. */
  regular: {
    made: { sessionId: string; number: number; startsAt: number }[]
    others: { number: number; startsAt: number }[]
    off: { number: number; startsAt: number }[]
    highest: number
    byHand: number[]
  }
  /** Its own time zone, or null for its circle's. */
  timezone: string | null
  circleTimezone: string
  autoResolvePolls: boolean
  /** The day-of reminder's hour, or null for its circle's (`circleDayOfHour`). */
  dayOfHour: number | null
  circleDayOfHour: number
  playerDms: boolean
  /** People may ask to join from its page. */
  acceptingSignups: boolean
  /** Its public calendar feed: null unless it is public and not a test table. */
  publicFeed: string | null
  locationType: 'external' | 'voice'
  /** Where its sessions meet unless one says otherwise, in words. Not used by a voice campaign. */
  usualPlace: string | null
  colour: number | null
  discordChannelId: string | null
  discordRoleId: string | null
  discordVoiceChannelId: string | null
  channelUrl: string | null
  staging: boolean
  /** You are its GM and it is on no game site: you may make it on one. */
  canMakeOn: boolean
  /** The game site it is being made on just now. */
  makingOn: 'salvageunion' | 'duality-town' | null
  runsCircle: boolean
  games: { id: string; name: string }[]
  upcoming: {
    sessionId: string
    title: string
    startsAt: number
    endsAt: number
    state: string
    inJeopardy: boolean
  }[]
  calledOff: { sessionId: string; title: string; startsAt: number }[]
  upcomingNote: string | null
}

/** What the Settings tab may change. Discord ids and `staging` only for whoever runs its circle. */
export type CampaignEdit = Partial<
  Pick<
    CampaignPlan,
    | 'name'
    | 'kind'
    | 'gameId'
    | 'quorum'
    | 'capacity'
    | 'maxSessions'
    | 'firstSessionNumber'
    | 'autoResolvePolls'
    | 'dayOfHour'
    | 'timezone'
    | 'playerDms'
    | 'locationType'
    | 'usualPlace'
    | 'colour'
    | 'discordChannelId'
    | 'discordRoleId'
    | 'discordVoiceChannelId'
    | 'staging'
  > & {
    recurrenceAnchor: number | null
    intervalWeeks: number | null
    durationMinutes: number | null
    /** With a new regular day: what the sessions already made do. */
    sessionsMade: 'move' | 'move-after-next' | 'leave'
  }
>
