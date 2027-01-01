import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAvailability } from './availability.ts'
import { api, type Me } from './api.ts'
import { useBlocked } from './blocks.ts'
import { useYourConduct } from './conduct.ts'

/** What the Account page reads: one query a panel, and whether they have all answered. */

/** Whether the bot may DM you about the tables you play at (`/me/dms`), and whatever their GMs chose. */
interface DmChoice {
  botDms: boolean
  always: boolean
}

export const useBotDms = (enabled = true) =>
  useQuery({
    queryKey: ['bot-dms'],
    enabled,
    queryFn: () => api<DmChoice>('/api/v1/me/dms'),
    retry: false
  })

/** Email reminders: on or off (off unless turned on), the address they go to, and whether they ever said. */
interface EmailChoice {
  emailReminders: boolean
  address: string | null
  answered: boolean
}

export const useEmailReminders = () =>
  useQuery({
    queryKey: ['email-reminders'],
    queryFn: () => api<EmailChoice>('/api/v1/me/email-reminders'),
    retry: false
  })

/** Choose the zone you see times in, or null for wherever you are. */
export function useSetTimezone() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (timezone: string | null) =>
      api<{ timezone: string | null }>('/api/v1/me/timezone', {
        method: 'PUT',
        body: { timezone }
      }),
    onSuccess: () => {
      // Your days and away dates are in it too.
      void client.invalidateQueries({ queryKey: ['availability'] })
      return client.invalidateQueries({ queryKey: ['me'] })
    }
  })
}

/** Tell Kith the zone this browser keeps, for the times in your reminder emails. */
export function useTellZone() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (timezone: string) =>
      api<{ ok: true }>('/api/v1/me/timezone/seen', { method: 'PUT', body: { timezone } }),
    onSuccess: (_, timezone) =>
      client.setQueryData<Me>(['me'], me =>
        me?.signedIn && me.emailTimezone !== undefined ? { ...me, emailTimezone: timezone } : me
      )
  })
}

const putDms = (body: DmChoice & { answers?: boolean }) =>
  api<DmChoice>('/api/v1/me/dms', { method: 'PUT', body })
const putEmail = (emailReminders: boolean) =>
  api<EmailChoice>('/api/v1/me/email-reminders', { method: 'PUT', body: { emailReminders } })

export type HearBy = 'email' | 'discord' | 'here'

/**
 * Which of the three they are on, as the settings behind it stand. Null for any other mix, kept from
 * when each was a setting of its own: email and DMs both, or DMs only where a GM turned them on.
 */
export function hearsBy(email: EmailChoice, dms: DmChoice | undefined): HearBy | null {
  if (email.emailReminders) return dms?.botDms ? null : 'email'
  if (!dms?.botDms) return 'here'
  return dms.always ? 'discord' : null
}

/** The one answer to how you want to hear about sessions (`HearHow`, and Account). */
export function useHearBy(discord: boolean) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (by: HearBy) => {
      const emails = client.getQueryData<EmailChoice>(['email-reminders'])?.emailReminders === true
      // What is asked for goes on before the other goes off, so nothing half kept leaves them unreminded.
      if (by === 'email') await putEmail(true)
      if (discord) {
        const on = by === 'discord'
        // Kept off, nor does a GM's choice send any.
        await putDms({ botDms: on, always: on, ...(by === 'here' ? { answers: true } : {}) })
      }
      if (by !== 'email' && (emails || !discord)) await putEmail(false)
      return by
    },
    onSettled: () =>
      Promise.all(
        // Turned on, the emails need this browser's time zone (`TellZone`).
        ['email-reminders', 'bot-dms', 'me'].map(key =>
          client.invalidateQueries({ queryKey: [key] })
        )
      )
  })
}

/** Your calendar feeds, from `/console/me/feeds`: one for everything, one per table. */
export interface FeedsPanel {
  links: { label: string; url: string }[]
  lag: string
}

export const useFeeds = () =>
  useQuery({
    queryKey: ['feeds'],
    queryFn: () => api<FeedsPanel>('/console/me/feeds'),
    retry: false
  })

/** One game site, as `/console/me/sites` answers it (`src/sites/index.ts`, `SiteAccount`). */
type SiteRow =
  | { site: string; name: string; held: boolean; url: string }
  | { site: string; name: string; unreachable: true }

export const useSiteAccounts = () =>
  useQuery({
    queryKey: ['site-accounts'],
    queryFn: () => api<{ sites: SiteRow[] }>('/console/me/sites'),
    retry: false
  })

export type SignInMethod = 'discord' | 'google'

/** `/console/me/sign-ins` (`signInsOf` in src/console/attach.ts). */
interface SignIns {
  /** What can come off. */
  attached: SignInMethod[]
  /** Their Discord is linked to another account of theirs too, whose ways in are changed there. */
  elsewhere: boolean
  has: { discord: boolean; google: boolean; email: string | null }
  /** The ways in that may change the others, for signing in again. */
  own: string
  /** Signed in within ten minutes, as changing any asks for. */
  fresh: boolean
  /** Whether Google can be linked here. */
  google: boolean
}

export const useSignIns = () =>
  useQuery({
    queryKey: ['sign-ins'],
    queryFn: () => api<SignIns>('/console/me/sign-ins'),
    retry: false
  })

/**
 * Whether every panel's query has answered or failed, so the page draws them
 * all at once and none pushes another down. `discord` is undefined until Kith
 * knows who is looking. Once true it stays true: a failed query asked again
 * must not take the page, and what is typed in it, away.
 */
export function useAccountSettled(discord: boolean | undefined): boolean {
  const [settled, setSettled] = useState(false)
  const loading = [
    useSignIns(),
    useAvailability(),
    useEmailReminders(),
    useBotDms(discord === true),
    useFeeds(),
    useYourConduct(),
    useBlocked(),
    useSiteAccounts()
  ].some(query => query.isLoading)
  if (!settled && discord !== undefined && !loading) setSettled(true)
  return settled
}
