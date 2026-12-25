import { z } from '@hono/zod-openapi'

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
export const Quorum = z
  .object({
    rule: z.enum(['quorum', 'unanimous']),
    required: z.number().int().nullable(),
    saidIn: z.number().int(),
    saidOut: z.number().int().openapi({
      description: 'How many people on its roster can’t make it. Never who.'
    }),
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
    day: z.string().openapi({ description: 'YYYY-MM-DD in the circle’s zone.' }),
    dayLabel: z.string(),
    state: z.string(),
    location: z.string().nullable(),
    note: z.string().nullable().optional().openapi({
      description: 'Its GM’s word to the party. Null when there is none, or it isn’t yours to read.'
    }),
    campaignId: z.string().nullable(),
    campaignName: z.string().nullable(),
    rosterSize: z.number().int(),
    tally: Tally,
    quorum: Quorum,
    inJeopardy: z.boolean(),
    moving: z.boolean().openapi({ description: 'A date poll is open to move it.' }),
    mine: z.boolean(),
    canAnswer: z.boolean(),
    ghost: z.boolean().openapi({
      description: 'You keep a seat here but aren’t down to play, so your answer isn’t taken.'
    }),
    myIntent: z.enum(['in', 'out', 'maybe']).nullable(),
    excused: z
      .boolean()
      .openapi({ description: 'You’re out, and the GM already plays without you.' }),
    circleId: z.string().openapi({ description: 'The circle the campaign belongs to.' }),
    role: z
      .enum(['gm', 'player'])
      .nullable()
      .openapi({ description: 'Your seat in the campaign; null on a row you only see.' }),
    out: z.array(z.string()).optional().openapi({
      description:
        'The names of the others who can’t make it, on a campaign you run. Left out elsewhere.'
    })
  })
  .openapi('AgendaEntry')

export type AgendaEntry = z.infer<typeof AgendaEntry>

/** One session already played, on the calendar of somebody in its campaign. */
export const PastEntry = z
  .object({
    sessionId: z.string(),
    title: z.string(),
    startsAt: z.number().int(),
    campaignId: z.string(),
    campaignName: z.string(),
    role: z.enum(['gm', 'player']),
    recap: z.boolean().openapi({ description: 'Somebody wrote it up.' })
  })
  .openapi('PastEntry')

export const PastAgenda = z
  .object({
    asOf: z.number().int(),
    rows: z.array(PastEntry),
    earlier: z.boolean().openapi({ description: 'Something was played before these, too.' })
  })
  .openapi('PastAgenda')
