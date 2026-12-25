import { z } from '@hono/zod-openapi'
import { Person, orNull } from './schemas.ts'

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
    ),
    asks: z.string().nullable().openapi({
      description:
        'Which of its GMs Kith.town asks when a player can’t make it: the first whose account is on. Null with none.'
    }),
    signups: z
      .array(
        z.object({
          person: Person,
          characterName: z.string().nullable(),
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
    full: z.boolean().openapi({ description: 'Every seat is taken.' }),
    acceptingSignups: z.boolean().openapi({
      description: 'People may ask to join from its page. An invite link works either way.'
    })
  })
  .openapi('RosterMembers')
export type RosterMembers = z.infer<typeof RosterMembers>
