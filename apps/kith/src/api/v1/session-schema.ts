import { z } from '@hono/zod-openapi'
import { Person } from './schemas.ts'

/** Who is looking, for the site's chrome: signed in or not, and where they stand at the server's door. */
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
          'The zone Kith.town last heard their browser keep. Only while it emails them reminders and they have chosen none. kith.town only.'
      }),
      organiser: z.boolean(),
      server: z.enum(['member', 'pending', 'approved', 'declined']),
      invite: z.string().nullable(),
      runsTable: z.boolean().openapi({
        description: 'Whether they may run a table: one they GM, or any in a circle they run.'
      }),
      circlesRun: z.number().int().openapi({ description: 'How many circles they run.' })
    })
  ])
  .openapi('SiteSession')
