import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Me } from './api.ts'
import type { Schemas } from './schemas.ts'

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

export function useSetEmailReminders() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (emailReminders: boolean) => putEmail(emailReminders),
    onSuccess: now => {
      client.setQueryData(['email-reminders'], now)
      // Turned on, the emails need this browser's time zone (`TellZone`).
      return client.invalidateQueries({ queryKey: ['me'] })
    }
  })
}

/** Choose the zone you see times in, or null for wherever you are. */
export function useSetTimezone() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (timezone: string | null) =>
      api<{ timezone: string | null }>('/api/v1/me/timezone', {
        method: 'PUT',
        body: { timezone }
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['me'] })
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

/** The one answer to how you want to hear about sessions (`HearHow`), kept as the settings on Account. */
export function useHearBy(discord: boolean) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (by: HearBy) => {
      // One write each, so none is half kept. Email is off until asked for.
      if (by === 'email') await putEmail(true)
      else if (by === 'discord') await putDms({ botDms: true, always: true })
      // Kept on Kith.town, nor does a GM's choice send any.
      else if (discord) await putDms({ botDms: false, always: false, answers: true })
      else await putEmail(false)
      return by
    },
    onSettled: () =>
      Promise.all(
        ['email-reminders', 'bot-dms', 'me'].map(key =>
          client.invalidateQueries({ queryKey: [key] })
        )
      )
  })
}

export function useSetBotDms() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (choice: DmChoice) => putDms(choice),
    onSuccess: now => client.setQueryData(['bot-dms'], now)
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

export type ApiToken = Schemas['ApiToken']

export const useTokens = () =>
  useQuery({
    queryKey: ['tokens'],
    queryFn: () => api<{ tokens: ApiToken[] }>('/api/v1/me/tokens'),
    retry: false
  })

/** One game site, as `/console/me/sites` answers it (`src/sites.ts`, `SiteAccount`). */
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
    useEmailReminders(),
    useBotDms(discord === true),
    useFeeds(),
    useTokens(),
    useSiteAccounts()
  ].some(query => query.isLoading)
  if (!settled && discord !== undefined && !loading) setSettled(true)
  return settled
}
