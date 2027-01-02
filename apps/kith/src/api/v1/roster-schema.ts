import { z } from '@hono/zod-openapi'
import { Person } from './schemas.ts'

/** Who somebody plays, as the campaign's game site says now, or as written on Kith. */
const Playing = {
  characterName: z.string().nullable(),
  characterSite: z.string().optional().openapi({
    description: 'The game site it is from, by its name: it is changed there.'
  }),
  characterAway: z.string().optional().openapi({
    description:
      'The game site that couldn’t say whom they play just now, by its name: `characterName` is null, and not because there is none.'
  })
}

/** A table's roster, for its Party tab. */
export const RosterMembers = z
  .object({
    members: z.array(
      z.object({
        person: Person,
        role: z.enum(['gm', 'player']),
        ...Playing,
        ghost: z.boolean().openapi({
          description:
            'Holds the seat but no longer plays: left out of attendance, DMs, recaps, reminders, surveys and polls.'
        }),
        bot: z.boolean().openapi({ description: 'Whether Discord says this account is a bot.' })
      })
    ),
    asks: z.string().nullable().openapi({
      description:
        'Which of its GMs Kith.town asks when a player can’t make it: the first whose account is on. Null with none.'
    }),
    signups: z
      .array(
        z.object({
          person: Person,
          ...Playing,
          state: z.enum(['in', 'waitlisted', 'interested', 'held']).openapi({
            description:
              'in: joins the roster when it starts; waitlisted: behind its full seats; interested: holds no seat. Never held any more.'
          })
        })
      )
      .openapi({
        description:
          'Who has signed up and isn’t on the roster yet, while it is forming. Empty once it starts.'
      }),
    joining: z
      .array(
        z.object({
          id: z.string(),
          person: Person,
          askedAt: z.number().int(),
          message: z.string().nullable().openapi({ description: 'What they said as they asked.' })
        })
      )
      .openapi({ description: 'Who asks to join it and waits for an answer: `PUT /asks/{id}`.' }),
    invited: z
      .array(
        z.object({
          person: Person,
          declined: z.boolean().openapi({ description: 'They said not this time.' })
        })
      )
      .openapi({ description: 'Whom its GM invited by name, and who isn’t in it.' }),
    full: z.boolean().openapi({ description: 'Every seat is taken.' }),
    acceptingSignups: z.boolean().openapi({
      description: 'People may ask to join from its page. An invite link works either way.'
    })
  })
  .openapi('RosterMembers')
export type RosterMembers = z.infer<typeof RosterMembers>
