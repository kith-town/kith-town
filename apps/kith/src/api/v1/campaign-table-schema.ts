import { z } from '@hono/zod-openapi'
import { AgendaEntry } from './agenda-schema.ts'
import { AfterSession, Campaign, PastSession } from './schemas.ts'

export const CampaignSessions = z
  .object({
    upcoming: z.array(AgendaEntry),
    /** Begun and not over yet. */
    underway: z.union([AgendaEntry, z.null()]),
    /** Begun and not over yet, but on hold when its time came: somebody was out and nobody settled it. */
    held: z.union([AgendaEntry, z.null()]).optional(),
    past: z.array(PastSession),
    /** The last one, two weeks long or until another is being played, for the people in the campaign. */
    after: z.union([AfterSession, z.null()]).optional()
  })
  .openapi('CampaignSessions')

/** A campaign and its sessions, as a game site shows them beside its own game. */
export const CampaignTable = z
  .object({ campaign: Campaign, sessions: CampaignSessions })
  .openapi('CampaignTable')
