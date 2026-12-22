import type { Person } from './api.ts'

/**
 * `server` is where they stand with the Kith Discord server: somebody who
 * signed up from the site without being in it waits to be let in, and their
 * signups are held until then. `invite` is theirs once they're let in.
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
      server: 'member' | 'pending' | 'approved' | 'declined'
      invite: string | null
      /** What the dashboard's menu is drawn from before the lists themselves arrive. */
      runsTable: boolean
      circlesRun: number
    }
