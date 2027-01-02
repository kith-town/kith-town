import { z } from '@hono/zod-openapi'
import { AgendaEntry } from './agenda-schema.ts'
import { Campaign, PastSession } from './schemas.ts'

export const CampaignSessions = z
  .object({
    upcoming: z.array(AgendaEntry),
    /** Begun and not over yet. */
    underway: z.union([AgendaEntry, z.null()]),
    /** Begun and not over yet, but on hold when its time came: somebody was out and nobody settled it. */
    held: z.union([AgendaEntry, z.null()]).optional(),
    past: z.array(PastSession)
  })
  .openapi('CampaignSessions')

/** A campaign and its sessions, as a game site shows them beside its own game. */
export const CampaignTable = z
  .object({ campaign: Campaign, sessions: CampaignSessions })
  .openapi('CampaignTable')
