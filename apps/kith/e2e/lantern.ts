import { SIGNED_IN } from './stand-in'

/** One campaign, The Lantern Road, as `/api/v1` answers for it to whoever runs it. */
export const DAY = 86_400
export const NOW = Math.floor(Date.now() / 1000)
export const WEEK = NOW + 7 * DAY
export const me = {
  user: SIGNED_IN.user,
  circles: [{ id: 'a', name: 'The Attic', slug: 'a', role: 'member', timezone: 'Europe/London' }]
}

export const row = (number: number, startsAt: number, over: Record<string, unknown> = {}) => ({
  sessionId: `s${number}`,
  title: `The Lantern Road — Session ${number}`,
  startsAt,
  endsAt: startsAt + 14_400,
  day: new Date(startsAt * 1000).toISOString().slice(0, 10),
  dayLabel: '',
  state: 'SCHEDULED',
  location: null,
  campaignId: 'lantern',
  campaignName: 'The Lantern Road',
  rosterSize: 4,
  tally: { in: 0, out: 0, maybe: 0, noReply: 4 },
  inJeopardy: false,
  moving: false,
  mine: true,
  canAnswer: true,
  ghost: false,
  myIntent: null,
  circleId: 'a',
  role: 'player',
  quorum: {
    rule: 'unanimous',
    required: null,
    saidIn: 0,
    saidOut: 0,
    roster: 4,
    met: true,
    confirmed: false,
    state: 'SCHEDULED',
    slipped: false
  },
  ...over
})
export const session = (number: number, startsAt: number, over: Record<string, unknown> = {}) => ({
  sessionId: `s${number}`,
  title: `The Lantern Road — Session ${number}`,
  name: `Session ${number}`,
  startsAt,
  endsAt: startsAt + 14_400,
  state: 'SCHEDULED',
  location: null,
  placeSaid: false,
  voiceChannelId: null,
  campaignId: 'lantern',
  quorum: { ...row(number, startsAt).quorum },
  roster: [
    {
      userId: 'p-1',
      name: 'Cleo',
      intent: null,
      ghost: false,
      onRoster: true,
      attended: null,
      corrected: false,
      note: null
    }
  ],
  threadUrl: null,
  eventUrl: null,
  sync: { state: 'synced', syncedAt: null, lastError: null },
  logs: [],
  can: {
    poll: true,
    lock: true,
    unlock: false,
    playWithout: false,
    change: true,
    cancel: true,
    restore: false,
    neverHappened: false
  },
  tellsDiscord: true,
  outKey: 'k',
  openPollIds: [],
  ...over
})
export const upcoming = (number: number, startsAt: number) => ({
  sessionId: `s${number}`,
  title: `The Lantern Road — Session ${number}`,
  startsAt,
  endsAt: startsAt + 14_400,
  state: 'SCHEDULED',
  inJeopardy: false
})
export const plan = (sessions: object[], calledOff: object[] = []) => ({
  id: 'lantern',
  circleId: 'a',
  name: 'The Lantern Road',
  kind: 'run',
  state: 'RUNNING',
  nextStates: [],
  gameId: null,
  gameName: null,
  quorum: null,
  capacity: null,
  maxSessions: null,
  firstSessionNumber: 1,
  remaining: null,
  cadence: { anchor: null, intervalWeeks: null, stated: false },
  usualMinutes: 240,
  timezone: null,
  circleTimezone: 'Europe/London',
  autoResolvePolls: false,
  dayOfHour: null,
  circleDayOfHour: 9,
  playerDms: false,
  publicFeed: null,
  locationType: 'external',
  usualPlace: null,
  colour: null,
  discordChannelId: null,
  discordRoleId: null,
  discordVoiceChannelId: null,
  channelUrl: null,
  staging: false,
  runsCircle: false,
  games: [],
  regular: { made: [], others: [], off: [], highest: 0, byHand: [] },
  upcoming: sessions,
  calledOff,
  upcomingNote: null
})
export const tables = {
  tables: [{ id: 'lantern', circleId: 'a', name: 'The Lantern Road', state: 'RUNNING', role: 'gm' }]
}
