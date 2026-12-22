import { z } from '@hono/zod-openapi'

/**
 * The `/v1` contract: what each resource returns. `scripts/contract.ts` turns
 * them into `@kithtown/client`'s OpenAPI file and types, so the sites and the
 * dashboard compile against the same shapes Kith answers with. Once that is
 * on npm, `/v1` changes only by addition.
 */

/**
 * A named schema or null. `.nullable()` on a named schema renders as
 * `allOf: [$ref, {type: [object, null]}]`, which no null can match; a union
 * renders as `anyOf: [$ref, {type: null}]`, which says what is meant.
 */
export const orNull = <T extends z.ZodTypeAny>(schema: T) => z.union([schema, z.null()])

/** Every refusal: a stable code to branch on and a sentence to show. */
export const ErrorBody = z
  .object({
    error: z.object({
      code: z.enum([
        'invalid',
        'unauthenticated',
        'forbidden',
        'not_found',
        'conflict',
        'unsupported',
        'rate_limited',
        'internal'
      ]),
      message: z.string()
    })
  })
  .openapi('Error')

/** A person as Kith shows them: a name and maybe a picture, never more. */
export const Person = z
  .object({
    id: z.string().openapi({ description: 'Their Discord id.' }),
    name: z.string(),
    avatarUrl: z.string().nullable()
  })
  .openapi('Person')

/**
 * What the viewer is in a circle. `owner` connected its server; `organiser`
 * runs it (stored by Kith, or by the server's organiser role); `member` sits
 * at, or is signed up to, one of its tables. A campaign's GMs are `member`
 * here: their say is over that campaign, not the circle.
 */
export const CircleRole = z.enum(['owner', 'organiser', 'member']).openapi('CircleRole')

export const Circle = z
  .object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    timezone: z.string().openapi({ description: "An IANA zone, the circle's clock." }),
    role: CircleRole,
    staging: z.boolean().openapi({
      description:
        'A test circle: everything made in it is a test, kept off the site, Google and the real server.'
    }),
    connected: z.boolean().openapi({
      description: "Whether its Discord server is connected (Kith.town's bot added there)."
    })
  })
  .openapi('Circle')

export const Me = z
  .object({
    user: Person,
    circles: z.array(Circle)
  })
  .openapi('Me')

export type Person = z.infer<typeof Person>
export type CircleRole = z.infer<typeof CircleRole>
export type Circle = z.infer<typeof Circle>
export type Me = z.infer<typeof Me>

const Visibility = z.enum(['public', 'members', 'organisers']).openapi('Visibility')

/** A table people can join or sit at: a campaign (a one-shot is a campaign of one session). */
export const Listing = z
  .object({
    kind: z.enum(['campaign']),
    id: z.string(),
    name: z.string(),
    state: z.string(),
    visibility: Visibility,
    open: z.boolean().openapi({ description: 'Takes signups: a FORMING campaign.' }),
    game: z
      .object({ id: z.string(), name: z.string(), category: z.enum(['ttrpg', 'board']) })
      .nullable(),
    tagline: z.string().nullable(),
    pitch: z.string().nullable().openapi({ description: 'Markdown.' }),
    heroUrl: z.string().nullable(),
    logoUrl: z.string().nullable(),
    system: z.string().nullable(),
    soundUrl: z.string().nullable(),
    lead: orNull(Person).openapi({ description: "The campaign's GM." }),
    capacity: z.number().int().nullable(),
    taken: z.number().int(),
    waitlist: z.number().int(),
    interested: z.number().int(),
    when: z.object({
      startsAt: z.number().int().nullable(),
      endsAt: z.number().int().nullable(),
      intervalWeeks: z.number().int().nullable()
    }),
    where: z.string().nullable(),
    mine: z.enum(['in', 'waitlisted', 'interested']).nullable(),
    held: z
      .boolean()
      .openapi({ description: "Your signup waits until you're let into the server." }),
    invite: z.string().nullable().openapi({
      description: "Your invite to the table's server: signed up, let in, and not there yet."
    }),
    channelUrl: z.string().nullable(),
    circle: z
      .object({ id: z.string(), name: z.string() })
      .openapi({ description: 'The circle whose table it is: the group that runs it.' })
  })
  .openapi('Listing')

const Tally = z.object({
  in: z.number().int(),
  out: z.number().int(),
  maybe: z.number().int(),
  noReply: z.number().int()
})

/**
 * Whether a session runs, by its rule. Who is holding it up (the vetoes) is
 * left out: it names who said they can't make it, which is the table's
 * business, and an agenda row is shown to anybody who can see the table.
 */
const Quorum = z
  .object({
    rule: z.enum(['quorum', 'unanimous']),
    required: z.number().int().nullable(),
    saidIn: z.number().int(),
    roster: z.number().int(),
    met: z.boolean(),
    confirmed: z.boolean(),
    state: z.string(),
    slipped: z.boolean()
  })
  .openapi('Quorum')

/** One session on somebody's calendar, with the table's answers and their own. Times are unix seconds. */
export const AgendaEntry = z
  .object({
    sessionId: z.string(),
    title: z.string(),
    startsAt: z.number().int(),
    endsAt: z.number().int(),
    day: z.string().openapi({ description: "YYYY-MM-DD in the circle's zone." }),
    dayLabel: z.string(),
    state: z.string(),
    location: z.string().nullable(),
    campaignId: z.string().nullable(),
    rosterSize: z.number().int(),
    tally: Tally,
    quorum: Quorum,
    inJeopardy: z.boolean(),
    mine: z.boolean(),
    canAnswer: z.boolean(),
    myIntent: z.enum(['in', 'out', 'maybe']).nullable(),
    circleId: z.string().openapi({ description: 'The circle the table belongs to.' }),
    role: z
      .enum(['gm', 'player'])
      .nullable()
      .openapi({ description: 'Your seat at the table; null on a row you only see.' })
  })
  .openapi('AgendaEntry')

export const Agenda = z
  .object({ asOf: z.number().int(), rows: z.array(AgendaEntry) })
  .openapi('Agenda')

const InboxTable = orNull(z.object({ id: z.string(), name: z.string() }))
const InboxSession = z.object({ id: z.string(), title: z.string(), startsAt: z.number().int() })
const inboxBase = {
  id: z
    .string()
    .openapi({ description: 'Stable for as long as the item waits: kind and what it is about.' }),
  at: z.number().int().openapi({ description: 'When it started waiting, unix seconds.' }),
  circleId: z.string(),
  table: InboxTable
}

/**
 * One thing waiting on you. Each kind is asked of the people the bot DMs about
 * it, and leaves the inbox once it is dealt with, wherever that happened.
 */
export const InboxItem = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('on-hold'),
      ...inboxBase,
      session: InboxSession,
      out: z.array(z.string()).openapi({ description: "Who can't make it." }),
      saidIn: z.number().int(),
      roster: z.number().int()
    }),
    z.object({
      kind: z.literal('door'),
      ...inboxBase,
      person: Person,
      tables: z.array(z.string()).openapi({ description: 'The tables they signed up to.' })
    }),
    z.object({ kind: z.literal('recap'), ...inboxBase, session: InboxSession }),
    z
      .object({
        kind: z.literal('answer'),
        ...inboxBase,
        session: InboxSession,
        intent: z.enum(['in', 'maybe']).nullable().openapi({ description: 'Your answer so far.' }),
        countedIn: z.boolean().openapi({
          description:
            "You are counted in (you said so, or the table's veto rule counts silence as in): only Can't make it is offered."
        })
      })
      .openapi({
        description:
          "A running table's session today, from its day-of reminder on, that you haven't said you can't make: the reminder, here."
      }),
    z
      .object({
        kind: z.literal('survey'),
        ...inboxBase,
        surveyId: z.string(),
        title: z.string()
      })
      .openapi({
        description:
          'A survey of a table you play at, waiting on your answers. Only its GMs read them.'
      }),
    z.object({
      kind: z.literal('stop-sign'),
      ...inboxBase,
      game: z.string(),
      person: orNull(Person),
      delivery: z
        .object({
          posted: z
            .boolean()
            .openapi({ description: "The alert is up in the game's Discord channel." }),
          unconfirmed: z
            .boolean()
            .openapi({ description: 'Kith.town asked Discord to post it and never heard back.' }),
          emailed: z.boolean().openapi({ description: 'The stop-sign email went out.' }),
          lastError: orNull(z.string()).openapi({
            description: 'The last thing that went wrong delivering it.'
          })
        })
        .openapi({ description: 'Whether the alert reached anybody.' })
    }),
    z.object({
      kind: z.literal('suggestion'),
      ...inboxBase,
      game: z.string(),
      suggestionId: z.string(),
      body: z.string(),
      author: orNull(Person).openapi({ description: 'Null when it was left anonymously.' }),
      dayOnly: z.boolean().openapi({ description: 'Only the day is known: an anonymous one.' })
    })
  ])
  .openapi('InboxItem')

export const Inbox = z
  .object({ asOf: z.number().int(), items: z.array(InboxItem) })
  .openapi('Inbox')

export const TableLink = z
  .object({
    id: z.string(),
    label: z.string(),
    url: z.string(),
    kind: z.string(),
    visibility: Visibility
  })
  .openapi('TableLink')

export const PageSummary = z
  .object({
    slug: z.string(),
    title: z.string(),
    visibility: Visibility,
    updatedAt: z.number().int()
  })
  .openapi('PageSummary')

/** A campaign you can see, and what you may do at it. */
export const Campaign = z
  .object({
    id: z.string(),
    listing: Listing,
    member: z.boolean(),
    canEdit: z.boolean(),
    canName: z.boolean().openapi({ description: 'May give past sessions their episode names.' }),
    calendarUrl: z
      .string()
      .nullable()
      .openapi({ description: 'Your own feed of it; only for its players.' }),
    links: z.array(TableLink),
    pages: z.array(PageSummary)
  })
  .openapi('Campaign')

/** One of your tables, as a list shows it. */
export const CampaignSummary = z
  .object({
    id: z.string(),
    circleId: z.string(),
    name: z.string(),
    state: z.enum(['FORMING', 'RUNNING', 'HIATUS', 'CONCLUDED']),
    role: z.enum(['gm', 'player'])
  })
  .openapi('CampaignSummary')

/** A seat: the person only for those at the table, the character for all. */
export const Seat = z
  .object({
    person: orNull(Person),
    character: z.string().nullable(),
    sheetUrl: z.string().nullable(),
    description: z.string().nullable(),
    mine: z.boolean(),
    role: z.enum(['gm', 'player']),
    state: z.enum(['in', 'waitlisted'])
  })
  .openapi('Seat')

export const Recap = z
  .object({
    author: Person,
    body: z.string(),
    writtenAt: z.number().int().openapi({ description: 'Unix seconds.' })
  })
  .openapi('Recap')

export const PastSession = z
  .object({
    sessionId: z.string(),
    number: z.number().int().nullable(),
    startsAt: z.number().int(),
    title: z.string().nullable(),
    recaps: z.array(Recap).openapi({
      description:
        'What was written about it, oldest first; empty unless you sit at the table or run its circle.'
    })
  })
  .openapi('PastSession')

export const CampaignSessions = z
  .object({ upcoming: z.array(AgendaEntry), past: z.array(PastSession) })
  .openapi('CampaignSessions')

/** One session and who has answered, for the people at its table. */
export const Session = z
  .object({
    id: z.string(),
    campaignId: z.string().nullable(),
    number: z.number().int().nullable(),
    title: z.string().nullable(),
    startsAt: z.number().int(),
    endsAt: z.number().int(),
    state: z.string(),
    location: z.string().nullable(),
    attendance: z.array(
      z.object({ person: Person, intent: z.enum(['in', 'out', 'maybe']).nullable() })
    )
  })
  .openapi('Session')

export type Listing = z.infer<typeof Listing>
export type AgendaEntry = z.infer<typeof AgendaEntry>
export type Campaign = z.infer<typeof Campaign>
export type CampaignSummary = z.infer<typeof CampaignSummary>
export type Seat = z.infer<typeof Seat>
export type Session = z.infer<typeof Session>

/** One date a poll offers, and who can make it. */
export const PollDate = z
  .object({
    id: z.string(),
    startsAt: z.number().int(),
    endsAt: z.number().int(),
    outcome: z.enum(['open', 'won', 'lost', 'withdrawn']),
    available: z.number().int().openapi({ description: 'How many can make it.' }),
    people: z.array(Person).nullable().openapi({
      description:
        "Who can make it. A campaign's poll names them only to its players and GMs (null for anybody else)."
    }),
    mine: z.boolean().nullable().openapi({
      description: "Whether you picked it; null when you haven't answered the poll at all."
    })
  })
  .openapi('PollDate')

export const Poll = z
  .object({
    id: z.string(),
    circleId: z.string(),
    campaignId: z.string().nullable(),
    gameId: z.string().nullable(),
    status: z.enum(['open', 'closed']),
    closesAt: z.number().int().nullable(),
    dates: z.array(PollDate)
  })
  .openapi('Poll')

export type Poll = z.infer<typeof Poll>

/*
 * The site's own views (p10/5). They are what kith.town's pages read, in the
 * shapes those pages already render, so moving the site onto `/v1` changes
 * nothing anybody sees.
 */

export const CatalogEntry = z
  .object({
    id: z.string(),
    name: z.string(),
    category: z.enum(['ttrpg', 'board']),
    summary: z.string().nullable(),
    coverUrl: z.string().nullable(),
    minPlayers: z.number().int().nullable(),
    maxPlayers: z.number().int().nullable(),
    defaultDurationMinutes: z.number().int().nullable(),
    circleId: z.string().openapi({ description: 'The circle that keeps it.' })
  })
  .openapi('CatalogEntry')

export const Page = PageSummary.extend({
  body: z.string().openapi({ description: 'Markdown.' }),
  updatedBy: orNull(Person),
  source: z.enum(['cms', 'kith'])
}).openapi('Page')

export const TableView = z
  .object({
    listing: Listing,
    member: z.boolean(),
    canEdit: z.boolean(),
    links: z.array(TableLink),
    pages: z.array(PageSummary)
  })
  .openapi('TableView')

export const Copy = z
  .object({
    title: z.string().nullable(),
    kicker: z.string().nullable(),
    body: z.string().nullable()
  })
  .openapi('Copy')

export const GameSummary = z
  .object({
    kind: z.enum(['campaign']),
    slug: z.string(),
    name: z.string(),
    state: z.string(),
    label: z.string().nullable(),
    tagline: z.string().nullable(),
    pitch: z.string().nullable(),
    imageUrl: z.string().nullable(),
    logoUrl: z.string().nullable(),
    lead: orNull(Person),
    soundUrl: z.string().nullable(),
    players: z.number().int(),
    capacity: z.number().int().nullable(),
    next: z.number().int().nullable(),
    mine: z.boolean(),
    open: z.boolean()
  })
  .openapi('GameSummary')

const CampaignHome = z
  .object({
    kind: z.literal('campaign'),
    slug: z.string(),
    listing: Listing,
    member: z.boolean(),
    canEdit: z.boolean(),
    roster: z.array(Seat),
    upcoming: z.array(AgendaEntry),
    past: z.array(PastSession),
    canName: z.boolean(),
    calendarUrl: z.string().nullable(),
    links: z.array(TableLink),
    pages: z.array(PageSummary)
  })
  .openapi('CampaignHome')

/** A game's home base: a campaign's roster and sessions. */
export const HomeBase = z.discriminatedUnion('kind', [CampaignHome]).openapi('HomeBase')

export const PublicCampaign = z
  .object({
    slug: z.string(),
    name: z.string(),
    state: z.enum(['RUNNING', 'FORMING']),
    open: z.boolean(),
    system: z.string().nullable(),
    tagline: z.string().nullable(),
    description: z.string().nullable(),
    url: z.string(),
    imageUrl: z.string().nullable(),
    logoUrl: z.string().nullable(),
    next: z.number().int().nullable(),
    players: z.number().int(),
    capacity: z.number().int().nullable()
  })
  .openapi('PublicCampaign')

/** Who is looking, for the site's chrome: signed in or not, and where they stand at the server's door. */
export const SiteSession = z
  .discriminatedUnion('signedIn', [
    z.object({ signedIn: z.literal(false) }),
    z.object({
      signedIn: z.literal(true),
      user: Person,
      organiser: z.boolean(),
      server: z.enum(['member', 'pending', 'approved', 'declined']),
      invite: z.string().nullable()
    })
  ])
  .openapi('SiteSession')

/** A table you may run: you GM it, or you run its circle. */
export const TableToRun = z
  .object({
    id: z.string(),
    circleId: z.string(),
    name: z.string(),
    state: z.enum(['FORMING', 'RUNNING', 'HIATUS', 'CONCLUDED']),
    role: z
      .enum(['gm', 'organiser'])
      .openapi({ description: 'Why you may: you GM it, or you run its circle.' })
  })
  .openapi('TableToRun')

const wordLink = z.string().nullable()

/**
 * A table's own words, as its page shows them: written by whoever runs it, in
 * the dashboard's Page tab. Never the site's own copy.
 */
export const GameWords = z
  .object({
    tagline: z.string().nullable(),
    system: z
      .string()
      .nullable()
      .openapi({ description: 'The game it plays, as its page names it: "Daggerheart".' }),
    pitch: z.string().nullable().openapi({ description: 'Markdown.' }),
    heroUrl: wordLink.openapi({
      description: "Its page's image: `/media/<key>` on Kith.town, or an https link."
    }),
    logoUrl: wordLink.openapi({ description: 'Its crest, beside its name.' }),
    soundUrl: wordLink.openapi({
      description: 'What its page plays: an uploaded file, or a SoundCloud or YouTube link.'
    })
  })
  .openapi('GameWords')
export type GameWords = z.infer<typeof GameWords>
export type TableToRun = z.infer<typeof TableToRun>

/** Who runs a circle beside its owner, for its Circle page. */
export const CirclePeople = z
  .object({
    owner: orNull(Person).openapi({
      description: 'Its GM: who made it and runs it. Kith.town has no role between GM and player.'
    }),
    people: z.array(Person).openapi({ description: 'Everybody else seated at its tables.' })
  })
  .openapi('CirclePeople')

/** Deprecated: the old shape of a circle's runners, kept for old clients. Read `CirclePeople`. */
export const CircleOrganisers = z
  .object({
    owner: orNull(Person).openapi({ description: 'Its GM.' }),
    organisers: z
      .array(Person)
      .openapi({ description: 'Always empty: Kith.town has no role between GM and player.' }),
    candidates: z.array(Person).openapi({ description: 'Everybody else seated at its tables.' }),
    role: z.boolean().openapi({ description: 'Always false: no Discord role runs a circle.' })
  })
  .openapi('CircleOrganisers')

const CampaignStateEnum = z.enum(['FORMING', 'RUNNING', 'HIATUS', 'CONCLUDED'])

/** A table's plan, for its Sessions and Settings tabs: where it is in its life, how it runs, what is coming. */
export const CampaignPlan = z
  .object({
    id: z.string(),
    circleId: z.string(),
    name: z.string(),
    kind: z.enum(['run', 'play', 'tracked']),
    state: CampaignStateEnum,
    nextStates: z
      .array(CampaignStateEnum)
      .openapi({ description: 'Where it may go from here. Empty once concluded.' }),
    gameId: z.string().nullable(),
    gameName: z.string().nullable(),
    quorum: z.number().int().nullable(),
    capacity: z.number().int().nullable(),
    maxSessions: z.number().int().nullable(),
    firstSessionNumber: z.number().int(),
    remaining: z
      .number()
      .int()
      .nullable()
      .openapi({ description: 'Sessions left to play, or null when it is open-ended.' }),
    cadence: z.object({
      anchor: z
        .number()
        .int()
        .nullable()
        .openapi({ description: 'Unix seconds of a session the cadence counts from.' }),
      intervalWeeks: z.number().int().nullable(),
      stated: z
        .boolean()
        .openapi({ description: 'Both halves are set, so Kith.town makes its sessions.' })
    }),
    autoResolvePolls: z.boolean(),
    dayOfHour: z
      .number()
      .int()
      .nullable()
      .openapi({ description: "The day-of reminder's hour; null for its circle's." }),
    circleDayOfHour: z.number().int().openapi({
      description: "Its circle's day-of hour, which it uses while `dayOfHour` is null."
    }),
    playerDms: z.boolean().openapi({
      description: 'Its players are DMed the day-of reminder, a date poll and a recap.'
    }),
    publicFeed: z
      .string()
      .nullable()
      .openapi({ description: 'Its public calendar feed, for a public table that is not a test.' }),
    locationType: z.enum(['external', 'voice']),
    colour: z.number().int().nullable(),
    discordChannelId: z.string().nullable(),
    discordRoleId: z.string().nullable(),
    discordVoiceChannelId: z.string().nullable(),
    channelUrl: z.string().nullable(),
    staging: z
      .boolean()
      .openapi({ description: 'A test table: it posts only to the Staging channels.' }),
    runsCircle: z.boolean().openapi({
      description:
        'Whether you run its circle, and so may change its Discord channels, role and test flag.'
    }),
    games: z
      .array(z.object({ id: z.string(), name: z.string() }))
      .openapi({ description: "Its circle's games, to pick from." }),
    upcoming: z.array(
      z.object({
        sessionId: z.string(),
        title: z.string(),
        startsAt: z.number().int(),
        endsAt: z.number().int(),
        day: z.string(),
        dayLabel: z.string(),
        state: z.string(),
        inJeopardy: z.boolean()
      })
    ),
    upcomingNote: z
      .string()
      .nullable()
      .openapi({ description: 'Why nothing is coming up, in words, or null when something is.' })
  })
  .openapi('CampaignPlan')
export type CampaignPlan = z.infer<typeof CampaignPlan>

/** A table's roster, for its Party tab. */
export const RosterMembers = z
  .object({
    members: z.array(
      z.object({
        person: Person,
        role: z.enum(['gm', 'player']),
        characterName: z.string().nullable(),
        ghost: z.boolean().openapi({
          description:
            'Holds the seat but no longer plays: left out of attendance, DMs, recaps, reminders, surveys and polls.'
        }),
        bot: z.boolean().openapi({ description: 'Whether Discord says this account is a bot.' })
      })
    )
  })
  .openapi('RosterMembers')
export type RosterMembers = z.infer<typeof RosterMembers>

/** A table's record, for its Record tab: what it has played, who keeps coming, its open polls. */
export const CampaignRecord = z
  .object({
    sessions: z.array(
      z.object({
        sessionId: z.string(),
        number: z.number().int().nullable(),
        title: z.string().nullable().openapi({ description: 'Its name, if it has one.' }),
        startsAt: z.number().int(),
        came: z.number().int(),
        missed: z.number().int(),
        unrecorded: z
          .number()
          .int()
          .openapi({ description: 'Seats nobody wrote the register for: counted neither way.' })
      })
    ),
    members: z.array(
      z.object({
        userId: z.string(),
        name: z.string(),
        played: z.number().int(),
        attended: z.number().int(),
        rate: z.number().nullable().openapi({ description: 'Null until enough are played.' }),
        noShowStreak: z
          .number()
          .int()
          .openapi({ description: 'The current run of saying in and not coming.' })
      })
    ),
    note: z
      .string()
      .nullable()
      .openapi({ description: 'Why there is nothing to show yet, in words.' }),
    polls: z.array(
      z.object({
        pollId: z.string(),
        closesAt: z.number().int().nullable(),
        postUrl: z.string().nullable(),
        rosterSize: z.number().int(),
        waitingOn: z.enum(['responses', 'gm', 'organiser']),
        dates: z.array(
          z.object({
            startsAt: z.number().int(),
            yes: z.number().int(),
            gmAvailable: z.boolean().nullable(),
            proposed: z.boolean()
          })
        )
      })
    ),
    autoResolvePolls: z.boolean(),
    schedule: z
      .object({
        mostRescheduled: z
          .object({
            sessionId: z.string(),
            number: z.number().int().nullable(),
            moves: z.number().int()
          })
          .nullable()
          .openapi({ description: 'The session that moved most; null when nothing ever has.' }),
        averageLeadSeconds: z.number().nullable().openapi({
          description:
            'Mean seconds from a session being made to its confirming; null when none has confirmed.'
        }),
        confirmed: z
          .number()
          .int()
          .openapi({ description: 'How many confirmed sessions the average is over.' })
      })
      .openapi({ description: 'How its sessions have moved and confirmed.' })
  })
  .openapi('CampaignRecord')
export type CampaignRecord = z.infer<typeof CampaignRecord>

/** One of a circle's games, with the tables that play it, for its Games page. */
export const CircleGame = z
  .object({
    id: z.string(),
    name: z.string(),
    minPlayers: z.number().int().nullable(),
    maxPlayers: z.number().int().nullable(),
    defaultDurationMinutes: z.number().int().nullable(),
    staging: z.boolean(),
    tables: z
      .array(z.object({ id: z.string(), name: z.string() }))
      .openapi({ description: "The tables that play it: it can't be deleted while any do." })
  })
  .openapi('CircleGame')

/** One of a circle's settings, for its Circle page. Mirrors `SettingField` in src/console/settings.ts. */
export const CircleSetting = z
  .object({
    key: z.string(),
    label: z.string(),
    kind: z.enum(['text', 'number', 'list', 'zone', 'channel', 'role', 'person']),
    help: z.string(),
    caveat: z.string().optional(),
    value: z.unknown(),
    fallback: z.unknown(),
    max: z.number().optional(),
    writable: z.boolean()
  })
  .openapi('CircleSetting')

/** One change in a circle, newest first. Mirrors `AuditRow` in src/console/audit.ts, with its line. */
export const CircleChange = z
  .object({
    id: z.string(),
    actorUserId: z
      .string()
      .nullable()
      .openapi({ description: 'Null is Kith.town itself: the clock.' }),
    actorName: z.string().nullable(),
    action: z.string(),
    targetType: z.string(),
    targetId: z.string(),
    detail: z.unknown(),
    createdAt: z.number().int(),
    line: z.string().openapi({ description: "The change in one line, in the circle's time." })
  })
  .openapi('CircleChange')

const Held = z.object({
  kind: z.literal('campaign'),
  id: z.string(),
  name: z.string(),
  state: z.enum(['in', 'waitlisted', 'interested'])
})

/** Somebody at a circle's door. Mirrors `DoorRow` in src/hub/server-door.ts. */
export const DoorEntry = z
  .object({
    person: Person,
    state: z.enum(['pending', 'approved', 'declined']),
    askedAt: z.number().int(),
    decidedAt: z.number().int().nullable(),
    invite: z.string().nullable(),
    signups: z.array(Held)
  })
  .openapi('DoorEntry')

/** Where people get stuck on the way in. Mirrors `FunnelView` in src/obs/funnel.ts, with views by page. */
export const SignupFunnel = z
  .object({
    counts: z.array(z.object({ step: z.string(), n: z.number().int() })),
    notJoined: z.array(
      z.object({
        person: Person,
        letInAt: z.number().int().nullable(),
        inviteExpiresAt: z.number().int().nullable()
      })
    ),
    failures: z.array(
      z.object({
        at: z.number().int(),
        step: z.string(),
        person: Person.nullable(),
        target: z.string().nullable(),
        detail: z.string().nullable()
      })
    ),
    unconfirmed: z.array(
      z.object({ username: z.string(), target: z.string(), at: z.number().int() })
    ),
    pages: z.array(
      z.object({
        target: z.string(),
        signedOut: z.number(),
        signedIn: z.number(),
        signups: z.number()
      })
    )
  })
  .openapi('SignupFunnel')

/** A session, for whoever runs its table. Mirrors `SessionDetail` in src/console/session-detail.ts, with what they can do. */
export const SessionPlan = z
  .object({
    sessionId: z.string(),
    title: z.string(),
    startsAt: z.number().int(),
    endsAt: z.number().int(),
    state: z.string(),
    location: z.string().nullable(),
    campaignId: z.string().nullable(),
    quorum: Quorum,
    roster: z.array(
      z.object({
        userId: z.string(),
        name: z.string(),
        intent: z
          .enum(['in', 'out', 'maybe'])
          .nullable()
          .openapi({ description: 'Null is not heard from, never the same as out.' }),
        attended: z.boolean().nullable(),
        corrected: z.boolean(),
        note: z.string().nullable()
      })
    ),
    threadUrl: z.string().nullable(),
    eventUrl: z.string().nullable(),
    sync: z.object({
      state: z.enum(['not-projected', 'synced', 'failing']),
      syncedAt: z.number().int().nullable(),
      lastError: z.string().nullable()
    }),
    logs: z.array(
      z.object({
        id: z.number().int(),
        author: z.string(),
        authorName: z.string(),
        body: z.string(),
        createdAt: z.number().int()
      })
    ),
    can: z.object({
      poll: z.boolean(),
      lock: z.boolean(),
      cancel: z.boolean(),
      neverHappened: z.boolean()
    }),
    openPollIds: z.array(z.string()).openapi({ description: 'The date polls open on it now.' })
  })
  .openapi('SessionPlan')

export const ApiToken = z
  .object({
    id: z.string(),
    name: z.string(),
    createdAt: z.number().int().openapi({ description: 'Unix seconds.' }),
    lastUsedAt: z
      .number()
      .int()
      .nullable()
      .openapi({ description: 'Unix seconds, to the hour; null if never used.' })
  })
  .openapi('ApiToken')

export const ApiTokens = z.object({ tokens: z.array(ApiToken) }).openapi('ApiTokens')

export const MadeToken = ApiToken.extend({
  token: z
    .string()
    .openapi({ description: 'The token itself, shown this once. Kith.town keeps only its hash.' })
}).openapi('MadeToken')
