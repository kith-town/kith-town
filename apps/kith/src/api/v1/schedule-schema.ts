import { z } from '@hono/zod-openapi'

/** When a campaign plays: the part of `CampaignPlan` its regular sessions are made from. */
export const schedule = {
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
  usualMinutes: z.number().int().openapi({
    description: 'How long its sessions run: its own hours, its game’s usual length, or four hours.'
  }),
  timezone: z.string().nullable().openapi({
    description: 'The IANA zone its GM picked, or null for its circle’s (`circleTimezone`).'
  }),
  circleTimezone: z.string(),
  usualPlace: z.string().nullable().openapi({
    description:
      'Where its sessions meet unless one says otherwise, in words. Null when nobody has said; not used by a voice campaign.'
  }),
  regular: z
    .object({
      made: z
        .array(
          z.object({
            sessionId: z.string(),
            number: z.number().int(),
            startsAt: z.number().int()
          })
        )
        .openapi({
          description: 'Made for its regular day and still to come: a new one can move them.'
        }),
      others: z.array(z.object({ number: z.number().int(), startsAt: z.number().int() })).openapi({
        description:
          'The last one played, and any on a day of its own: put off for long, by the day it was due.'
      }),
      off: z
        .array(z.object({ number: z.number().int(), startsAt: z.number().int() }))
        .openapi({ description: 'Called off, and still to come.' }),
      highest: z.number().int().openapi({ description: 'The highest number used.' }),
      byHand: z.array(z.number().int()).openapi({
        description: 'The numbers its GM’s own sessions have, added by hand.'
      })
    })
    .openapi({
      description: 'Its regular sessions, to say what a new regular day would do to them.'
    })
}

/** What a campaign's plan says is coming up. */
export const comingUp = {
  upcoming: z.array(
    z.object({
      sessionId: z.string(),
      title: z.string(),
      startsAt: z.number().int(),
      endsAt: z.number().int(),
      day: z.string(),
      dayLabel: z.string(),
      state: z.string(),
      note: z.string().nullable().optional(),
      inJeopardy: z.boolean()
    })
  ),
  calledOff: z
    .array(z.object({ sessionId: z.string(), title: z.string(), startsAt: z.number().int() }))
    .openapi({ description: 'Sessions to come that were called off, which can go back on.' }),
  upcomingNote: z
    .string()
    .nullable()
    .openapi({ description: 'Why nothing is coming up, in words, or null when something is.' })
}

/** Whether it can go on a game site too: the part of `CampaignPlan` the Settings tab offers that from. */
export const makeOn = {
  makingOn: z.string().nullable().openapi({
    description: 'The game site it is being made on just now: `salvageunion` or `duality-town`.'
  }),
  canMakeOn: z.boolean().openapi({
    description:
      'Whether you may make it on a game site too: you are its GM, and Kith.town knows of no game site it is on.'
  })
}
