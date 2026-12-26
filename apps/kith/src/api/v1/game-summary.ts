import { z } from '@hono/zod-openapi'
import { Person, orNull } from './schemas.ts'

/** A campaign as the lists of them show it. */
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
    played: z.number().int().nullable().openapi({
      description: 'How many sessions a concluded campaign of yours played.'
    }),
    mine: z.boolean(),
    askedAt: z.number().int().nullable().openapi({
      description: 'When you asked to join it, while its GM has yet to answer.'
    }),
    runs: z.boolean(),
    open: z.boolean()
  })
  .openapi('GameSummary')
