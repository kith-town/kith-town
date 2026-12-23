/** A campaign's home base, as a player on its roster hears it. */
const PERSON = { id: 'person-1', name: 'Ada', avatarUrl: null }
export const CAMPAIGN_HOME = {
  kind: 'campaign',
  slug: 'lantern-road',
  listing: {
    kind: 'campaign',
    id: 'lantern-road',
    name: 'The Lantern Road',
    state: 'RUNNING',
    visibility: 'public',
    open: false,
    game: null,
    tagline: 'Walk softly, carry a lamp.',
    pitch: 'A road, a lamp, and whatever keeps its distance from it.',
    heroUrl: null,
    logoUrl: null,
    system: 'Lanternfall',
    soundUrl: null,
    lead: { id: 'gm-1', name: 'Rowan', avatarUrl: null },
    capacity: 5,
    taken: 2,
    waitlist: 0,
    interested: 0,
    when: { startsAt: null, endsAt: null, intervalWeeks: null },
    where: null,
    mine: 'in',
    held: false,
    invite: null,
    channelUrl: null,
    circle: { id: 'a', name: 'Circle a', slug: 'circle-a' }
  },
  next: null,
  upcoming: [],
  past: [],
  roster: [
    { person: { id: 'gm-1', name: 'Rowan', avatarUrl: null }, role: 'gm', character: null },
    { person: PERSON, role: 'player', character: null, mine: true }
  ],
  links: [],
  pages: [],
  member: true,
  canEdit: false,
  canName: false,
  calendarUrl: null
}
