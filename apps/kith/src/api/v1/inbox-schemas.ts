import { z } from '@hono/zod-openapi'
import { Person, orNull } from './schemas.ts'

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
      out: z.array(z.string()).openapi({ description: 'Who can’t make it.' }),
      outKey: z.string().openapi({ description: 'Marks exactly those people.' }),
      saidIn: z.number().int(),
      roster: z.number().int(),
      tellsDiscord: z.boolean().openapi({
        description: 'What you decide is said in the campaign’s Discord channel, as it has one.'
      })
    }),
    z.object({
      kind: z.literal('short'),
      ...inboxBase,
      session: InboxSession,
      silent: z.array(z.string()).openapi({ description: 'Who hasn’t answered.' }),
      saidIn: z.number().int(),
      required: z.number().int().openapi({ description: 'How many it needs to run.' })
    }),
    z.object({
      kind: z.literal('ask'),
      ...inboxBase,
      askId: z.string(),
      person: Person.openapi({ description: 'Who asks to join the campaign.' }),
      message: z.string().nullable().openapi({ description: 'What they said as they asked.' }),
      full: z.boolean().openapi({
        description:
          'Every seat is taken: let in, they go on the waitlist of a forming one; a running one can’t let them in.'
      })
    }),
    z
      .object({
        kind: z.literal('invited'),
        ...inboxBase,
        gm: z.string().openapi({ description: 'Who invited you.' })
      })
      .openapi({
        description:
          'A GM invites you by name to play again with the same group: `PUT /campaigns/{id}/invitation`.'
      }),
    z
      .object({
        kind: z.literal('place'),
        ...inboxBase,
        askId: z.string(),
        place: z.enum(['in', 'waitlisted', 'declined', 'left-out'])
      })
      .openapi({
        description:
          'Whoever runs a campaign answered your ask to join, a seat came up for you on its waitlist, or it started without one for you (`left-out`).'
      }),
    z
      .object({
        kind: z.literal('server-invite'),
        ...inboxBase,
        circle: z.string(),
        url: z.string()
      })
      .openapi({
        description: 'Your invite to the Discord server of a campaign you’re in, until you use it.'
      }),
    z
      .object({
        kind: z.literal('poll'),
        ...inboxBase,
        pollId: z.string(),
        session: orNull(InboxSession).openapi({
          description: 'The session it would move; null when it finds the campaign its first day.'
        }),
        closesAt: z.number().int().nullable(),
        roster: z.number().int().openapi({ description: 'How many people it asks.' }),
        dates: z.array(
          z.object({
            id: z.string(),
            startsAt: z.number().int(),
            yes: z.number().int(),
            mine: z.boolean().openapi({ description: 'You said you can make it.' }),
            proposed: z.boolean().openapi({ description: 'The poll’s own rule picks it so far.' })
          })
        ),
        answered: z
          .boolean()
          .openapi({ description: 'You have answered, with dates or with none of them.' }),
        over: z.boolean().openapi({ description: 'It has stopped taking answers, from anybody.' }),
        asks: z.boolean().openapi({ description: 'It still takes your dates.' }),
        settles: z.boolean().openapi({
          description: 'It is yours to settle, and a date leads or it has stopped taking answers.'
        }),
        closeOnly: z.boolean().openapi({
          description:
            'No date can win any more (its session was played, called off or locked, or its campaign has started), so settling it only closes it.'
        })
      })
      .openapi({ description: 'An open date poll of a campaign you play at or run.' }),
    z
      .object({
        kind: z.literal('find-date'),
        ...inboxBase,
        players: z.number().int().openapi({ description: 'How many have joined.' })
      })
      .openapi({
        description:
          'Players have joined a campaign you GM, and it has never had a session or a date poll. Offered once.'
      }),
    z.object({
      kind: z.literal('recap'),
      ...inboxBase,
      session: InboxSession,
      dateUrl: z.string().nullable().openapi({
        description:
          'Where on Kith to find the campaign’s next date. Null with one on the calendar or being asked about.'
      })
    }),
    z
      .object({
        kind: z.literal('new-recap'),
        ...inboxBase,
        session: InboxSession,
        recapId: z.number().int().openapi({ description: 'What to send back once it is read.' })
      })
      .openapi({
        description:
          'A GM has written up a session of a campaign you play in, until you’ve read it.'
      }),
    z
      .object({
        kind: z.literal('news'),
        ...inboxBase,
        what: z.enum(['moved', 'changed', 'called-off', 'back-on']),
        newsId: z.string().openapi({ description: 'What to send back once it is read.' }),
        session: InboxSession,
        from: z.number().int().nullable().openapi({
          description:
            'When it was, before what you haven’t read; null when it is that date again, or still.'
        }),
        endsAt: z
          .number()
          .int()
          .nullable()
          .openapi({ description: 'When it ends, if it is longer or shorter than you knew.' }),
        place: z
          .string()
          .nullable()
          .openapi({ description: 'Where it is, if that is new to you.' }),
        canAnswer: z.boolean()
      })
      .openapi({
        description:
          'A session still ahead that moved, has another closing time or place (`changed`), is off, or is back on, until you’ve read it.'
      }),
    z.object({ kind: z.literal('site-gone'), ...inboxBase, site: z.string() }),
    z
      .object({
        kind: z.literal('account-off'),
        ...inboxBase,
        who: z.string(),
        signedUp: z.boolean().openapi({
          description: 'It is still forming, and they are signed up to it: not on its roster yet.'
        })
      })
      .openapi({
        description:
          'A player of a campaign you run deactivated their Kith.town account lately, and still has their seat.'
      }),
    z
      .object({
        kind: z.literal('answer'),
        ...inboxBase,
        session: InboxSession,
        intent: z.enum(['in', 'maybe']).nullable().openapi({ description: 'Your answer so far.' }),
        countedIn: z.boolean().openapi({
          description:
            'You are counted in (you said so, or the campaign’s veto rule counts silence as in): only Can’t make it is offered.'
        })
      })
      .openapi({
        description:
          'A running campaign’s session today, from its day-of reminder on, that you haven’t said you can’t make: the reminder, here.'
      }),
    z
      .object({
        kind: z.literal('survey'),
        ...inboxBase,
        surveyId: z.string(),
        title: z.string()
      })
      .openapi({ description: 'A survey of a campaign you play at. Only its GMs read answers.' }),
    z.object({
      kind: z.literal('stop-sign'),
      ...inboxBase,
      game: z.string(),
      person: orNull(Person),
      delivery: z
        .object({
          channel: z.boolean().openapi({
            description: 'The game has a Discord channel for the alert. It doesn’t need one.'
          }),
          posted: z
            .boolean()
            .openapi({ description: 'The alert is up in the game’s Discord channel.' }),
          unconfirmed: z
            .boolean()
            .openapi({ description: 'Kith.town asked Discord to post it and never heard back.' }),
          emailed: z.boolean().openapi({
            description: 'The GM was emailed.'
          }),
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
    }),
    z
      .object({
        kind: z.literal('lines'),
        ...inboxBase,
        game: z.string(),
        suggestionId: z
          .string()
          .openapi({ description: 'Marked read as a suggestion is, with any others like it.' })
      })
      .openapi({
        description:
          'A campaign you run has a new line or veil. Never who added it, or what it says, and only its day is known.'
      })
  ])
  .openapi('InboxItem')
export type InboxItem = z.infer<typeof InboxItem>

export const Inbox = z
  .object({ asOf: z.number().int(), items: z.array(InboxItem) })
  .openapi('Inbox')
