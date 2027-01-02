import { z } from '@hono/zod-openapi'
import { Quorum } from './agenda-schema.ts'
import { Person } from './schemas.ts'

/** Who is looking, for the site's chrome: signed in or not, and whether they are in the first circle's server. */
export const SiteSession = z
  .discriminatedUnion('signedIn', [
    z.object({ signedIn: z.literal(false) }),
    z.object({
      signedIn: z.literal(true),
      user: Person,
      discord: z.boolean().openapi({
        description: 'Whether they have a Discord: one they signed up with, or attached since.'
      }),
      timezone: z.string().nullable().optional().openapi({
        description:
          'The IANA zone they chose to see times in; null for their browser’s own. kith.town only.'
      }),
      emailTimezone: z.string().nullable().optional().openapi({
        description:
          'The zone Kith.town last heard their browser keep. Only while it emails them reminders, or notifies their devices, and they have chosen none. kith.town only.'
      }),
      organiser: z.boolean(),
      server: z.enum(['member', 'pending', 'approved', 'declined']),
      invite: z.string().nullable(),
      runsTable: z.boolean().openapi({
        description: 'Whether they may run a table: one they GM, or any in a circle they run.'
      }),
      circlesRun: z.number().int().openapi({ description: 'How many circles they run.' }),
      placed: z.boolean().openapi({
        description: 'Whether they are in any campaign, signed up for one or waiting on one.'
      })
    })
  ])
  .openapi('SiteSession')

/** A session, for whoever runs its table. Mirrors `SessionDetail` in src/console/session-detail.ts, with what they can do. */
export const SessionPlan = z
  .object({
    sessionId: z.string(),
    title: z.string(),
    name: z.string().openapi({ description: 'Its title without its campaign: “Session 4”.' }),
    startsAt: z.number().int(),
    endsAt: z.number().int(),
    state: z.string(),
    location: z.string().nullable(),
    note: z.string().nullable().openapi({
      description: 'Your word to the party, shown with it and sent with its reminder.'
    }),
    placeSaid: z.boolean().openapi({
      description: 'It has a place of its own, rather than its campaign’s usual one.'
    }),
    voiceChannelId: z.string().nullable().openapi({
      description: 'The voice channel it meets in, where it has one of its own.'
    }),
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
        ghost: z.boolean().openapi({ description: 'Keeps a seat, but isn’t counted.' }),
        onRoster: z.boolean().openapi({ description: 'False for a passer-by who left a note.' }),
        excused: z
          .boolean()
          .openapi({ description: 'Out, and the GM plays without them: they don’t hold it up.' }),
        attended: z.boolean().nullable(),
        corrected: z.boolean(),
        note: z.string().nullable()
      })
    ),
    threadUrl: z.string().nullable(),
    eventUrl: z.string().nullable(),
    logs: z.array(
      z.object({
        id: z.number().int(),
        author: z.string(),
        authorName: z.string(),
        body: z.string(),
        createdAt: z.number().int(),
        mine: z.boolean().openapi({ description: 'You wrote it, so you can change it.' }),
        byPlayer: z.boolean().openapi({ description: 'A player’s own, not its GM’s.' })
      })
    ),
    can: z.object({
      poll: z.boolean(),
      lock: z.boolean(),
      unlock: z.boolean().openapi({
        description: 'It is locked, and still to come: it can take answers again.'
      }),
      playWithout: z.boolean().openapi({
        description:
          'Somebody is out and holds it up, or was and it still waits on a date poll: it can go ahead anyway.'
      }),
      change: z.boolean().openapi({
        description:
          'Its time and place can change: it is to come. Locked, only its closing time and place.'
      }),
      note: z.boolean().openapi({ description: 'It is still to come: its note can change.' }),
      cancel: z.boolean(),
      restore: z.boolean().openapi({ description: 'It was called off, and its time is to come.' }),
      neverHappened: z.boolean(),
      recap: z.boolean().openapi({ description: 'It was played, and you GM it: write it up.' })
    }),
    tellsDiscord: z.boolean().openapi({
      description: 'Whether what happens to it is posted in Discord: there is a channel to post in.'
    }),
    outKey: z.string().openapi({
      description: 'Marks exactly who holds it up now, to play without them and nobody else.'
    }),
    openPollIds: z.array(z.string()).openapi({ description: 'The date polls open on it now.' })
  })
  .openapi('SessionPlan')
