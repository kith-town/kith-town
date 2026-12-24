import type { Schemas } from './schemas.ts'

/** A table's plan, for its Sessions and Settings tabs. */
export type CampaignPlan = Schemas['CampaignPlan']
export type CampaignState = CampaignPlan['state']

/** What the Settings tab may change. Discord ids and `staging` only for whoever runs its circle. */
export type CampaignEdit = Partial<
  Pick<
    CampaignPlan,
    | 'name'
    | 'kind'
    | 'gameId'
    | 'quorum'
    | 'capacity'
    | 'maxSessions'
    | 'firstSessionNumber'
    | 'autoResolvePolls'
    | 'dayOfHour'
    | 'timezone'
    | 'playerDms'
    | 'locationType'
    | 'usualPlace'
    | 'colour'
    | 'discordChannelId'
    | 'discordRoleId'
    | 'discordVoiceChannelId'
    | 'staging'
  > & {
    recurrenceAnchor: number | null
    intervalWeeks: number | null
    durationMinutes: number | null
    /** With a new regular day: what the sessions already made do. */
    sessionsMade: 'move' | 'move-after-next' | 'leave'
  }
>
