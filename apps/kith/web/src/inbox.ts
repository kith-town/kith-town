import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { waitsIn } from '../../src/api/v1/inbox-heading.ts'
import { api } from './api.ts'
import { useWaiting } from './in-turn.ts'
import { ROSTER, type RosterList } from './roster.ts'
import type { Schemas } from './schemas.ts'

/** One thing waiting on you. */
export type InboxItem = Schemas['InboxItem']

export const useInbox = (enabled = true) =>
  useQuery({
    queryKey: ['inbox'],
    queryFn: () => api<{ asOf: number; items: InboxItem[] }>('/api/v1/me/inbox'),
    enabled
  })

/** How many still wait on you, for the count in the menu. */
export const waitingIn = (items: readonly InboxItem[]): number => items.filter(waitsIn).length

function useInboxRefresh() {
  const client = useQueryClient()
  return () => {
    void client.invalidateQueries({ queryKey: ['inbox'] })
    void client.invalidateQueries({ queryKey: ['agenda'] })
    void client.invalidateQueries({ queryKey: ['home'] })
    void client.invalidateQueries({ queryKey: ['people'] })
  }
}

/** The days to ask the table about, and what else you have on. */
export type DaysToOffer = Schemas['DaysToOffer']

export const useDaysToOffer = (sessionId: string, startsAt: number) =>
  useQuery({
    queryKey: ['days-to-offer', sessionId, startsAt],
    queryFn: () => api<DaysToOffer>(`/api/v1/sessions/${encodeURIComponent(sessionId)}/days`),
    retry: false,
    // Picked from while it is open, so it doesn't change under them.
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false
  })

/** An evening on hold: play without them, find another date, or call it off. The DM's own buttons. */
export function useGmCall() {
  const refresh = useInboxRefresh()
  return useMutation({
    mutationFn: ({
      sessionId,
      choice,
      startsAt,
      out,
      slots
    }: {
      sessionId: string
      choice: 'cancel' | 'move' | 'play'
      startsAt: number
      /** Who you were told is out, to play without them. */
      out: string
      /** The days to ask the table about, to find another date. */
      slots?: { startsAt: number; endsAt: number }[]
    }) =>
      api<{ outcome: 'cancelled' | 'moving' | 'asking' | 'playing'; message: string }>(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/gm-call`,
        {
          method: 'POST',
          body: { choice, startsAt, out, slots }
        }
      ),
    onSettled: refresh
  })
}

/** The dates you can make on a poll, all of them at once. None is an answer too. */
export function usePollAnswer() {
  const refresh = useInboxRefresh()
  return useMutation({
    mutationFn: ({ pollId, dates }: { pollId: string; dates: string[] }) =>
      api(`/api/v1/polls/${encodeURIComponent(pollId)}/response`, {
        method: 'PUT',
        body: { dates }
      }),
    onSettled: refresh
  })
}

/** Settle a poll of a campaign you run: its date, or null for none of them. */
export function usePollSettle() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ pollId, dateId }: { pollId: string; dateId: string | null }) =>
      api<{ outcome: 'picked' | 'kept' }>(`/api/v1/polls/${encodeURIComponent(pollId)}/settle`, {
        method: 'POST',
        body: { dateId }
      }),
    // A session moves or a campaign gets its first day: every page that shows a date.
    // Not waited for: the item can leave the inbox first, and take its own message with it.
    onSettled: () => {
      void client.invalidateQueries()
    }
  })
}

interface AskAnswer {
  askId: string
  answer: 'let-in' | 'decline'
}

const ASKS = ['ask-answer']

/** The answers still being saved. */
export const useAskAnswers = () => useWaiting<AskAnswer>(ASKS)

/** Somebody asking to join a campaign you run: let them in, or not this time. */
export function useAskAnswer() {
  const client = useQueryClient()
  return useMutation({
    mutationKey: ASKS,
    scope: ROSTER,
    mutationFn: ({ askId, answer }: AskAnswer) =>
      api<{ outcome: 'let-in' | 'declined'; message: string }>(
        `/api/v1/asks/${encodeURIComponent(askId)}`,
        { method: 'PUT', body: { answer } }
      ),
    onSuccess: (_said, { askId }) =>
      client.setQueriesData<RosterList>(
        { queryKey: ['roster-members'] },
        now => now && { ...now, joining: now.joining.filter(ask => ask.id !== askId) }
      ),
    // A new player changes the roster, its sessions' counts and its page: all of it again.
    onSettled: () => {
      void client.invalidateQueries()
    }
  })
}

/** An invite by name: join, or not this time. */
export function useInvitation() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ campaignId, answer }: { campaignId: string; answer: 'join' | 'decline' }) =>
      api<{ place: 'in' | 'waitlisted' | 'declined' }>(
        `/api/v1/campaigns/${encodeURIComponent(campaignId)}/invitation`,
        { method: 'PUT', body: { answer } }
      ),
    // A new campaign of theirs is on every page that lists them.
    onSettled: () => {
      void client.invalidateQueries()
    }
  })
}

/** "Got it", to a place you were given. */
export function usePlaceSeen() {
  const refresh = useInboxRefresh()
  return useMutation({
    mutationFn: (askId: string) =>
      api<{ seen: true }>(`/api/v1/asks/${encodeURIComponent(askId)}/seen`, {
        method: 'POST',
        body: {}
      }),
    onSettled: refresh
  })
}

/** The recap of a session you ran, posted in its thread; with `logId`, one you wrote put right. */
export function useRecap() {
  const refresh = useInboxRefresh()
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ sessionId, body, logId }: { sessionId: string; body: string; logId?: number }) =>
      api<{ body: string }>(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/recap${logId === undefined ? '' : `/${logId}`}`,
        { method: logId === undefined ? 'POST' : 'PUT', body: { body } }
      ),
    // Refused too: written already, or no longer theirs, it may have left the inbox.
    onSettled: (_said, _error, { sessionId }) => {
      void client.invalidateQueries({ queryKey: ['session-plan', sessionId] })
      void client.invalidateQueries({ queryKey: ['home'] })
      return refresh()
    }
  })
}

/** There won't be a recap of this one: the Inbox stops asking. */
export function useNoRecap() {
  const refresh = useInboxRefresh()
  return useMutation({
    mutationFn: (sessionId: string) =>
      api(`/api/v1/sessions/${encodeURIComponent(sessionId)}/no-recap`, {
        method: 'PUT',
        body: {}
      }),
    onSettled: refresh
  })
}

/** Open a date poll to find a campaign its first date. */
export function useFindDate(campaignId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (slots: { startsAt: number; endsAt: number }[]) =>
      api<{ id: string }>(`/api/v1/campaigns/${encodeURIComponent(campaignId)}/poll`, {
        method: 'POST',
        body: { slots }
      }),
    // The poll takes the form's place once the record names it, and refused, somebody else's may be there.
    onSettled: () =>
      Promise.all(
        [['campaign-record', campaignId], ['inbox']].map(queryKey =>
          client.invalidateQueries({ queryKey })
        )
      )
  })
}

/** Not now: the Inbox stops offering to find this campaign a date. */
export function useNoDate() {
  const refresh = useInboxRefresh()
  return useMutation({
    mutationFn: (campaignId: string) =>
      api(`/api/v1/campaigns/${encodeURIComponent(campaignId)}/no-date`, {
        method: 'POST',
        body: {}
      }),
    onSettled: refresh
  })
}

/** Got it: a session's move, or its being off, leaves the inbox. */
export function useNewsRead() {
  const refresh = useInboxRefresh()
  return useMutation({
    mutationFn: ({ sessionId, newsId }: { sessionId: string; newsId: string }) =>
      api(`/api/v1/sessions/${encodeURIComponent(sessionId)}/news-read`, {
        method: 'POST',
        body: { newsId }
      }),
    onSettled: refresh
  })
}

/** Got it: a new recap leaves the inbox. */
export function useRecapRead() {
  const refresh = useInboxRefresh()
  return useMutation({
    mutationFn: (recapId: number) =>
      api(`/api/v1/recaps/${recapId}/read`, {
        method: 'POST',
        body: {},
        // "Read it" leaves the page as it asks.
        keepalive: true
      }),
    onSettled: refresh
  })
}

/** Mark a suggestion read: it leaves the inbox. */
export function useSuggestionRead() {
  const refresh = useInboxRefresh()
  return useMutation({
    mutationFn: ({ suggestionId, read }: { suggestionId: string; read: boolean }) =>
      api<{ read: boolean }>(`/api/v1/suggestions/${encodeURIComponent(suggestionId)}`, {
        method: 'PUT',
        body: { read }
      }),
    onSettled: refresh
  })
}
