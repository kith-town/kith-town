import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Person } from './api.ts'

interface InboxSession {
  id: string
  title: string
  startsAt: number
}

interface InboxBase {
  /** Stable for as long as the item waits. */
  id: string
  /** When it started waiting, unix seconds. */
  at: number
  circleId: string
  table: { id: string; name: string } | null
}

/** One thing waiting on you. Mirrors `InboxItem` in src/api/v1/inbox-schemas.ts. */
export type InboxItem =
  | (InboxBase & {
      kind: 'on-hold'
      session: InboxSession
      out: string[]
      outKey: string
      saidIn: number
      roster: number
    })
  | (InboxBase & {
      /** Too few have said yes for it to run, under a campaign's own number. */
      kind: 'short'
      session: InboxSession
      silent: string[]
      saidIn: number
      required: number
    })
  | (InboxBase & { kind: 'door'; person: Person; tables: string[] })
  | (InboxBase & {
      kind: 'poll'
      pollId: string
      /** The session it would move; null when it finds the campaign its first day. */
      session: InboxSession | null
      closesAt: number | null
      roster: number
      dates: { id: string; startsAt: number; yes: number; mine: boolean; proposed: boolean }[]
      /** You have answered, with dates or with none of them. */
      answered: boolean
      /** It has stopped taking answers, from anybody. */
      over: boolean
      /** It still takes your dates. */
      asks: boolean
      /** It is yours to settle, and a date leads or the answering is over. */
      settles: boolean
      /** No date can win any more, so settling it only closes it. */
      closeOnly: boolean
    })
  | (InboxBase & { kind: 'recap'; session: InboxSession })
  | (InboxBase & {
      kind: 'answer'
      session: InboxSession
      intent: 'in' | 'maybe' | null
      countedIn: boolean
    })
  | (InboxBase & {
      /** A session still ahead moved, has another closing time or place, is off, or is back on. */
      kind: 'news'
      what: 'moved' | 'changed' | 'called-off' | 'back-on'
      newsId: string
      session: InboxSession
      /** When it was, as you last knew it. */
      from: number | null
      /** When it ends and where it is, if that is new to you. */
      endsAt: number | null
      place: string | null
      canAnswer: boolean
    })
  | (InboxBase & { kind: 'survey'; surveyId: string; title: string })
  | (InboxBase & { kind: 'site-gone'; site: string })
  | (InboxBase & {
      kind: 'stop-sign'
      game: string
      person: Person | null
      delivery: {
        channel: boolean
        posted: boolean
        unconfirmed: boolean
        emailed: boolean
        lastError: string | null
      }
    })
  | (InboxBase & {
      kind: 'suggestion'
      game: string
      suggestionId: string
      body: string
      author: Person | null
      dayOnly: boolean
    })

export const useInbox = (enabled = true) =>
  useQuery({
    queryKey: ['inbox'],
    queryFn: () => api<{ asOf: number; items: InboxItem[] }>('/api/v1/me/inbox'),
    enabled
  })

/**
 * How many still wait on you, for the count in the menu: a poll you have
 * answered stays in the list to change, but asks nothing more.
 */
export const waitingIn = (items: readonly InboxItem[]): number =>
  items.filter(item => item.kind !== 'poll' || item.settles || !item.answered).length

function useInboxRefresh() {
  const client = useQueryClient()
  return () => {
    void client.invalidateQueries({ queryKey: ['inbox'] })
    void client.invalidateQueries({ queryKey: ['agenda'] })
    void client.invalidateQueries({ queryKey: ['home'] })
    void client.invalidateQueries({ queryKey: ['people'] })
  }
}

/** An evening on hold: play without them, find another date, or call it off. The DM's own buttons. */
export function useGmCall() {
  const refresh = useInboxRefresh()
  return useMutation({
    mutationFn: ({
      sessionId,
      choice,
      startsAt,
      out
    }: {
      sessionId: string
      choice: 'cancel' | 'move' | 'play'
      startsAt: number
      /** Who you were told is out, to play without them. */
      out: string
    }) =>
      api<{ outcome: 'cancelled' | 'moving' | 'playing'; message: string }>(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/gm-call`,
        {
          method: 'POST',
          body: { choice, startsAt, out }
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

/** What answering at the door did. `kept` names the tables that had stopped taking changes, so keep a turned-away place. */
export interface DoorAnswer {
  outcome: 'let-in' | 'turned-away' | 'unchanged'
  inviteUrl: string | null
  kept: string[]
}

/** Somebody at the door: let them into the server, or turn them away. */
export function useDoor() {
  const refresh = useInboxRefresh()
  return useMutation({
    mutationFn: ({
      userId,
      circleId,
      answer
    }: {
      userId: string
      circleId: string
      answer: 'let-in' | 'turn-away'
    }) =>
      api<DoorAnswer>(`/api/v1/door/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        body: { answer, circleId }
      }),
    onSettled: refresh
  })
}

/** The recap of a session you ran, posted in its thread. */
export function useRecap() {
  const refresh = useInboxRefresh()
  return useMutation({
    mutationFn: ({ sessionId, body }: { sessionId: string; body: string }) =>
      api<{ body: string }>(`/api/v1/sessions/${encodeURIComponent(sessionId)}/recap`, {
        method: 'POST',
        body: { body }
      }),
    // Refused too: written already, or no longer theirs, it may have left the inbox.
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
