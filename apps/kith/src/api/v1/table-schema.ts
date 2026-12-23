import { z } from '@hono/zod-openapi'

/** A table you may run: you GM it, or you run its circle. */
export const TableToRun = z
  .object({
    id: z.string(),
    circleId: z.string(),
    name: z.string(),
    state: z.enum(['FORMING', 'RUNNING', 'HIATUS', 'CONCLUDED']),
    role: z
      .enum(['gm', 'organiser'])
      .openapi({ description: 'Why you may: you GM it, or you run its circle.' }),
    runs: z.boolean().openapi({ description: 'You are its GM, whatever else lets you.' })
  })
  .openapi('TableToRun')

export type TableToRun = z.infer<typeof TableToRun>
