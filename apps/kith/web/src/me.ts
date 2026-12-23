import type { Person } from './api.ts'

/**
 * `server` is where they stand with the first circle's Discord server: `approved`
 * is invited and not in it yet, with the invite in `invite`.
 */
export type Me =
  | { signedIn: false }
  | {
      signedIn: true
      user: Person
      /** Whether they have a Discord: one they signed up with, or attached since. */
      discord: boolean
      /** The zone they chose to see times in, or null for their browser's. */
      timezone?: string | null
      /** Only while Kith needs this browser's zone, for reminder emails: the one it has. */
      emailTimezone?: string | null
      organiser: boolean
      server: 'member' | 'approved'
      invite: string | null
      /** What the dashboard's menu is drawn from before the lists themselves arrive. */
      runsTable: boolean
      circlesRun: number
      /** In any campaign, signed up for one or waiting on one. */
      placed: boolean
    }
