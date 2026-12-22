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
  })
}
