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
  /** Somebody asks to join a campaign you run. */
  | (InboxBase & { kind: 'ask'; askId: string; person: Person; full: boolean })
  /** The answer to your ask to join a campaign, or a seat that came up for you. */
  | (InboxBase & {
      kind: 'place'
      askId: string
      place: 'in' | 'waitlisted' | 'declined' | 'left-out'
    })
  | (InboxBase & { kind: 'server-invite'; circle: string; url: string })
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
  /** A player's account was deleted lately, and their seat stays. */
  | (InboxBase & { kind: 'account-off'; who: string; signedUp: boolean })
  | (InboxBase & {
      kind: 'stop-sign'
      game: string
      person: Person | null
      /** Whoever pressed it isn’t on the roster: a guest that night, or somebody passing by. */
      visitor: boolean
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
 * answered stays in the list to change, but asks nothing more, and a deleted
 * account is only something to know.
 */
export const waitingIn = (items: readonly InboxItem[]): number =>
  items.filter(
    item => item.kind !== 'account-off' && (item.kind !== 'poll' || item.settles || !item.answered)
  ).length

function useInboxRefresh() {
  const client = useQueryClient()
  return () => {
    void client.invalidateQueries({ queryKey: ['inbox'] })
    void client.invalidateQueries({ queryKey: ['agenda'] })
    void client.invalidateQueries({ queryKey: ['home'] })
    void client.invalidateQueries({ queryKey: ['people'] })
  }
}

/** The days to ask the table about, and what else you have on. Mirrors `DaysToOffer` in src/api/v1/inbox-routes.ts. */
export interface DaysToOffer {
  suggested: { startsAt: number; endsAt: number }[]
  /** How long the session runs. */
  minutes: number
  busy: { name: string; startsAt: number; endsAt: number; runs: boolean }[]
}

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

/** Somebody asking to join a campaign you run: let them in, or not this time. */
export function useAskAnswer() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ askId, answer }: { askId: string; answer: 'let-in' | 'decline' }) =>
      api<{ outcome: 'let-in' | 'declined'; message: string }>(
        `/api/v1/asks/${encodeURIComponent(askId)}`,
        { method: 'PUT', body: { answer } }
      ),
    // A new player changes the roster, its sessions' counts and its page: all of it again.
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
