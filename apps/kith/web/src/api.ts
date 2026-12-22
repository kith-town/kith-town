import type { CampaignCardData } from '@kithtown/ui/kith/campaign-card'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

/**
 * The site's one door to the Worker. Same origin, so the session cookie rides
 * along and there is no CORS. The shapes mirror src/hub/*.ts; they are written
 * out here rather than imported so the site never pulls Worker code into the
 * browser bundle.
 */
export interface Person {
  id: string
  name: string
  avatarUrl: string | null
}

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
      organiser: boolean
      server: 'member' | 'pending' | 'approved' | 'declined'
      invite: string | null
    }

export type Visibility = 'public' | 'members' | 'organisers'

export interface Listing {
  kind: 'campaign'
  id: string
  name: string
  state: string
  visibility: Visibility
  open: boolean
  game: { id: string; name: string; category: 'ttrpg' | 'board' } | null
  tagline: string | null
  pitch: string | null
  heroUrl: string | null
  logoUrl: string | null
  system: string | null
  soundUrl: string | null
  lead: Person | null
  capacity: number | null
  taken: number
  waitlist: number
  interested: number
  when: { startsAt: number | null; endsAt: number | null; intervalWeeks: number | null }
  where: string | null
  mine: 'in' | 'waitlisted' | 'interested' | null
  /** The viewer's signup is held until they're let into the Kith server. */
  held: boolean
  /** Your invite to the table's server: signed up, let in, and not there yet. */
  invite: string | null
  /** The game's scheduling channel in Discord, once the viewer is signed up and not held. */
  channelUrl: string | null
  /** The circle whose table it is. */
  circle: { id: string; name: string }
}

export interface CatalogEntry {
  id: string
  name: string
  category: 'ttrpg' | 'board'
  summary: string | null
  coverUrl: string | null
  minPlayers: number | null
  maxPlayers: number | null
  defaultDurationMinutes: number | null
  /** The circle that keeps it. */
  circleId: string
}

export type Intent = 'in' | 'out' | 'maybe'

export interface AgendaRow {
  sessionId: string
  title: string
  startsAt: number
  endsAt: number
  day: string
  dayLabel: string
  state: string
  location: string | null
  campaignId: string | null
  rosterSize: number
  tally: { in: number; out: number; maybe: number; noReply: number }
  quorum: {
    rule: string
    required: number | null
    saidIn: number
    roster: number
    met: boolean
    confirmed: boolean
  }
  inJeopardy: boolean
  mine: boolean
  canAnswer: boolean
  myIntent: Intent | null
  /** The circle the table belongs to. */
  circleId: string
  /** Your seat at the table: running it, playing, or none (a row you only see). */
  role: 'gm' | 'player' | null
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}

export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; cache?: RequestCache } = {}
): Promise<T> {
  const response = await fetch(path, {
    method: init.method ?? 'GET',
    ...(init.cache === undefined ? {} : { cache: init.cache }),
    credentials: 'same-origin',
    headers: init.body === undefined ? {} : { 'content-type': 'application/json' },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) })
  })
  const text = await response.text()
  const parsed = text ? (JSON.parse(text) as unknown) : {}
  if (!response.ok) {
    throw new ApiError(
      response.status,
      errorMessage(parsed) ?? `Kith.town answered ${response.status}.`
    )
  }
  return parsed as T
}

/** `/v1` says `{ error: { code, message } }`; the console's routes still say `{ error: "..." }`. */
function errorMessage(parsed: unknown): string | undefined {
  if (!parsed || typeof parsed !== 'object' || !('error' in parsed)) return undefined
  const error = parsed.error
  if (typeof error === 'string') return error
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string')
    return error.message
  return undefined
}

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/api/v1/session') })

export const useListing = (kind: string, id: string) =>
  useQuery({
    queryKey: ['listing', kind, id],
    queryFn: () =>
      api<{ asOf: number; listing: Listing }>(`/api/v1/listings/${kind}/${encodeURIComponent(id)}`),
    retry: false
  })

export const useGames = () =>
  useQuery({ queryKey: ['games'], queryFn: () => api<{ games: CatalogEntry[] }>('/api/v1/games') })

export const useAgenda = (scope: 'mine' | 'public') =>
  useQuery({
    queryKey: ['agenda', scope],
    queryFn: () => api<{ asOf: number; rows: AgendaRow[] }>(`/api/v1/agenda?scope=${scope}`)
  })

/** Sign up In or Interested, or un-sign up. In on a full table is the waitlist. */
export function useSignup(listing: Pick<Listing, 'kind' | 'id'>) {
  const client = useQueryClient()
  return useMutation({
    // In is `seat` to the API; In on a full table is the waitlist.
    mutationFn: (action: 'in' | 'interested' | 'out') =>
      api<unknown>(`/api/v1/campaigns/${encodeURIComponent(listing.id)}/signup`, {
        method: 'PUT',
        body: { action: action === 'in' ? 'seat' : action }
      }),
    onSuccess: () => {
      // Read the listing again rather than trust the answer: a write sees its table's own circle, the page the site's.
      void client.invalidateQueries({ queryKey: ['listing', listing.kind, listing.id] })
      void client.invalidateQueries({ queryKey: ['agenda'] })
      void client.invalidateQueries({ queryKey: ['table', listing.kind, listing.id] })
      void client.invalidateQueries({ queryKey: ['home'] })
      void client.invalidateQueries({ queryKey: ['homes'] })
      // A first signup from somebody outside the server makes them wait at the door.
      void client.invalidateQueries({ queryKey: ['me'] })
    }
  })
}

/** Interested by typed Discord username, for somebody who fell off sign-in. */
export function useInterestClaim(listing: Pick<Listing, 'kind' | 'id'>) {
  return useMutation({
    mutationFn: (username: string) =>
      api<{ ok: true; username: string }>(
        `/api/v1/campaigns/${encodeURIComponent(listing.id)}/interest`,
        { method: 'POST', body: { username } }
      )
  })
}

export function useIntent() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ sessionId, intent }: { sessionId: string; intent: Intent }) =>
      api(`/api/v1/sessions/${encodeURIComponent(sessionId)}/rsvp`, {
        method: 'PUT',
        body: { intent }
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['agenda'] })
      void client.invalidateQueries({ queryKey: ['home'] })
      void client.invalidateQueries({ queryKey: ['inbox'] })
    }
  })
}

export function useListingEdit(listing: Pick<Listing, 'kind' | 'id'>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (patch: Pick<Listing, 'visibility'>) =>
      api(`/api/v1/tables/campaign/${encodeURIComponent(listing.id)}/listing`, {
        method: 'PUT',
        body: patch
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['listing', listing.kind, listing.id] })
      void client.invalidateQueries({ queryKey: ['table', listing.kind, listing.id] })
      void client.invalidateQueries({ queryKey: ['home'] })
      void client.invalidateQueries({ queryKey: ['homes'] })
    }
  })
}

export function useCatalogEdit(game: Pick<CatalogEntry, 'id' | 'circleId'>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<Pick<CatalogEntry, 'category' | 'summary' | 'coverUrl'>>) =>
      api(
        `/api/v1/circles/${encodeURIComponent(game.circleId)}/games/${encodeURIComponent(game.id)}/catalog`,
        { method: 'PATCH', body: patch }
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['games'] })
      void client.invalidateQueries({ queryKey: ['home'] })
      void client.invalidateQueries({ queryKey: ['homes'] })
    }
  })
}

export interface TableLink {
  id: string
  label: string
  url: string
  kind: string
  visibility: Visibility
}

export interface PageSummary {
  slug: string
  title: string
  visibility: Visibility
  updatedAt: number
}

export interface Page extends PageSummary {
  body: string
  updatedBy: Person | null
  source: 'cms' | 'kith'
}

export interface Table {
  listing: Listing
  member: boolean
  canEdit: boolean
  links: TableLink[]
  pages: PageSummary[]
}

export const useTable = (kind: string, id: string) =>
  useQuery({
    queryKey: ['table', kind, id],
    queryFn: () => api<Table>(`/api/v1/tables/${kind}/${encodeURIComponent(id)}`),
    retry: false
  })

export const usePage = (kind: string, id: string, slug: string, enabled = true) =>
  useQuery({
    queryKey: ['page', kind, id, slug],
    queryFn: () =>
      api<{ page: Page }>(
        `/api/v1/tables/${kind}/${encodeURIComponent(id)}/pages/${encodeURIComponent(slug)}`
      ),
    retry: false,
    enabled
  })

/** Writes to a table's links and pages, for whoever runs it. */
export function useTableEdits(kind: string, id: string) {
  const client = useQueryClient()
  const base = `/api/v1/tables/${kind}/${encodeURIComponent(id)}`
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['table', kind, id] })
    void client.invalidateQueries({ queryKey: ['home'] })
  }
  return {
    addLink: useMutation({
      mutationFn: (link: { label: string; url: string; kind: string; visibility: Visibility }) =>
        api(`${base}/links`, { method: 'POST', body: link }),
      onSuccess: refresh
    }),
    removeLink: useMutation({
      mutationFn: (linkId: string) =>
        api(`${base}/links/${encodeURIComponent(linkId)}`, { method: 'DELETE', body: {} }),
      onSuccess: refresh
    }),
    putPage: useMutation({
      mutationFn: ({
        slug,
        ...page
      }: {
        slug: string
        title: string
        body: string
        visibility: Visibility
      }) => api(`${base}/pages/${encodeURIComponent(slug)}`, { method: 'PUT', body: page }),
      onSuccess: (_data, vars) => {
        refresh()
        void client.invalidateQueries({ queryKey: ['page', kind, id, vars.slug] })
      }
    }),
    removePage: useMutation({
      mutationFn: (slug: string) =>
        api(`${base}/pages/${encodeURIComponent(slug)}`, { method: 'DELETE', body: {} }),
      onSuccess: refresh
    })
  }
}

/** One seat at a table: the person (when signed in) and who they play. */
export interface Seat {
  person: Person | null
  character: string | null
  /** The character's sheet: the player's own link, or the words table's. */
  sheetUrl: string | null
  /** A few words about the character, as the player wrote them. */
  description: string | null
  /** The viewer's own seat, whose character they can write. */
  mine: boolean
  role: 'gm' | 'player'
  state: 'in' | 'waitlisted'
}

/** A card on the games hub. Mirrors src/hub/home-base.ts. */
export interface GameSummary {
  kind: 'campaign'
  slug: string
  name: string
  state: string
  label: string | null
  tagline: string | null
  /** Markdown. */
  pitch: string | null
  imageUrl: string | null
  logoUrl: string | null
  lead: Person | null
  soundUrl: string | null
  players: number
  capacity: number | null
  next: number | null
  mine: boolean
  open: boolean
}

export interface CampaignHome {
  kind: 'campaign'
  slug: string
  listing: Listing
  member: boolean
  canEdit: boolean
  roster: Seat[]
  upcoming: AgendaRow[]
  /** Sessions already played, newest first. */
  past: PastSession[]
  /** The viewer may name past sessions: the GM or an organiser. */
  canName: boolean
  calendarUrl: string | null
  links: TableLink[]
  pages: PageSummary[]
}

export interface PastSession {
  sessionId: string
  number: number | null
  startsAt: number
  title: string | null
}

export type HomeBase = CampaignHome

export const useHomes = () =>
  useQuery({
    queryKey: ['homes'],
    queryFn: () => api<{ asOf: number; games: GameSummary[] }>('/api/v1/homes')
  })

/**
 * The campaigns Kith shows the world (running or signing up, no names), as
 * their campaign cards: the front page drifts these behind its words.
 */
export const useDirectory = () =>
  useQuery({
    queryKey: ['directory'],
    queryFn: () =>
      api<{ asOf: number; campaigns: CampaignCardData[] }>('/api/v1/directory/campaigns')
  })

/** One campaign's card, or a 404 when Kith shows it to nobody outside (members-only, paused, over). */
export const useDirectoryCampaign = (slug: string) =>
  useQuery({
    queryKey: ['directory', slug],
    retry: false,
    // The answer may be cached for five minutes; this is the GM's own preview
    // beside their edits, so the browser asks Kith every time.
    queryFn: () =>
      api<{ asOf: number; campaign: CampaignCardData }>(
        `/api/v1/directory/campaigns/${encodeURIComponent(slug)}`,
        { cache: 'no-store' }
      )
  })

export const useHome = (slug: string) =>
  useQuery({
    queryKey: ['home', slug],
    queryFn: () =>
      api<{ asOf: number; home: HomeBase }>(`/api/v1/homes/${encodeURIComponent(slug)}`),
    retry: false
  })

/** Whoever runs its table: call off one session, as the console and the bot do, so Discord and calendars follow. */
export function useCancelSession() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (sessionId: string) =>
      api(`/api/v1/sessions/${encodeURIComponent(sessionId)}/cancel`, { method: 'POST', body: {} }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['home'] })
      void client.invalidateQueries({ queryKey: ['homes'] })
      void client.invalidateQueries({ queryKey: ['agenda'] })
    }
  })
}

/** Name an episode after it was played, or clear its name with an empty one. */
export function useNameSession() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ sessionId, title }: { sessionId: string; title: string }) =>
      api(`/api/v1/sessions/${encodeURIComponent(sessionId)}/title`, {
        method: 'PUT',
        body: { title }
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['home'] })
    }
  })
}

/** The stop sign: an alert naming you in the game's Discord, and an email to the organiser. */
export function useStopSign(slug: string) {
  return useMutation({
    mutationFn: () =>
      api<{ id: string; posted: boolean; unconfirmed: boolean; emailed: boolean }>(
        `/api/v1/homes/${encodeURIComponent(slug)}/stop`,
        { method: 'POST', body: {} }
      )
  })
}

/** The suggestion box. Anonymous keeps no name at all. */
export function useSuggestion(slug: string) {
  return useMutation({
    mutationFn: (input: { body: string; anonymous: boolean }) =>
      api<{ ok: true }>(`/api/v1/homes/${encodeURIComponent(slug)}/suggestions`, {
        method: 'POST',
        body: input
      })
  })
}

/** Suggest or report: a public GitHub issue within the hour, with no name on it. */
export function useFeedback() {
  return useMutation({
    mutationFn: (input: { kind: 'suggestion' | 'report'; text: string; page: string }) =>
      api<{ ok: true }>('/api/v1/feedback', { method: 'POST', body: input })
  })
}

/** A player's own character on a campaign they're on the roster of. */
export function useCharacter(slug: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { name: string; sheetUrl: string; description: string }) =>
      api<{ ok: true }>(`/api/v1/homes/${encodeURIComponent(slug)}/character`, {
        method: 'PUT',
        body: input
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['home', slug] })
    }
  })
}

/** One of your circles, with your role in it. Mirrors `Circle` in src/api/v1/schemas.ts. */
export interface Circle {
  id: string
  name: string
  slug: string
  timezone: string
  role: 'owner' | 'organiser' | 'member'
  /** A test circle: everything made in it is a test. */
  staging: boolean
  /** Whether its Discord server is connected (Kith's bot added there). */
  connected: boolean
}

/** Your circles, for naming the circle a row or an inbox item belongs to. */
export const useCircles = () =>
  useQuery({
    queryKey: ['circles'],
    queryFn: () => api<{ user: Person; circles: Circle[] }>('/api/v1/me'),
    staleTime: 5 * 60_000,
    select: data => data.circles
  })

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

/** One thing waiting on you. Mirrors `InboxItem` in src/api/v1/schemas.ts. */
export type InboxItem =
  | (InboxBase & {
      kind: 'on-hold'
      session: InboxSession
      out: string[]
      saidIn: number
      roster: number
    })
  | (InboxBase & { kind: 'door'; person: Person; tables: string[] })
  | (InboxBase & { kind: 'recap'; session: InboxSession })
  | (InboxBase & {
      kind: 'answer'
      session: InboxSession
      intent: 'in' | 'maybe' | null
      countedIn: boolean
    })
  | (InboxBase & { kind: 'survey'; surveyId: string; title: string })
  | (InboxBase & {
      kind: 'stop-sign'
      game: string
      person: Person | null
      delivery: {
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

/** After an answer from the inbox: the inbox, and whatever the answer moved on the agenda. */
function useInboxRefresh() {
  const client = useQueryClient()
  return () => {
    void client.invalidateQueries({ queryKey: ['inbox'] })
    void client.invalidateQueries({ queryKey: ['agenda'] })
    void client.invalidateQueries({ queryKey: ['home'] })
  }
}

/** An evening on hold: call it off, or find another date. The DM's own buttons. */
export function useGmCall() {
  const refresh = useInboxRefresh()
  return useMutation({
    mutationFn: ({
      sessionId,
      choice,
      startsAt
    }: {
      sessionId: string
      choice: 'cancel' | 'move'
      startsAt: number
    }) =>
      api<{ outcome: 'cancelled' | 'moving'; message: string }>(
        `/api/v1/sessions/${encodeURIComponent(sessionId)}/gm-call`,
        {
          method: 'POST',
          body: { choice, startsAt }
        }
      ),
    onSettled: refresh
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

/** A table you may run (`/me/tables`): you GM it, or you run its circle. */
export interface TableToRun {
  id: string
  circleId: string
  name: string
  state: 'FORMING' | 'RUNNING' | 'HIATUS' | 'CONCLUDED'
  role: 'gm' | 'organiser'
}

export const useMyTables = (enabled = true) =>
  useQuery({
    queryKey: ['my-tables'],
    enabled,
    queryFn: () => api<{ tables: TableToRun[] }>('/api/v1/me/tables'),
    select: data => data.tables,
    // Who runs what changes rarely, and asking may ask Discord once per circle.
    staleTime: 5 * 60_000
  })

/** A table's own words, as its page shows them; the Page tab writes them. */
export interface GameWords {
  tagline: string | null
  system: string | null
  pitch: string | null
  heroUrl: string | null
  logoUrl: string | null
  soundUrl: string | null
}

export const useGameWords = (id: string) =>
  useQuery({
    queryKey: ['game-words', id],
    queryFn: () => api<GameWords>(`/api/v1/campaigns/${encodeURIComponent(id)}/words`),
    retry: false,
    // The form keeps its own copy while it is open; a refetch on focus would only race it.
    refetchOnWindowFocus: false
  })

export function useGameWordsEdit(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<GameWords>) =>
      api<GameWords>(`/api/v1/campaigns/${encodeURIComponent(id)}/words`, {
        method: 'PUT',
        body: patch
      }),
    onSuccess: words => {
      client.setQueryData(['game-words', id], words)
      // Everywhere its page's words show: its home base, its listing, the hub's cards.
      void client.invalidateQueries({ queryKey: ['listing', 'campaign', id] })
      void client.invalidateQueries({ queryKey: ['table', 'campaign', id] })
      void client.invalidateQueries({ queryKey: ['home'] })
      void client.invalidateQueries({ queryKey: ['homes'] })
      void client.invalidateQueries({ queryKey: ['games'] })
      void client.invalidateQueries({ queryKey: ['directory'] })
    }
  })
}

/** A file's type by its name, for a browser that gives none (Windows often doesn't for .m4a or .ogg). */
const BY_EXTENSION: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  wav: 'audio/wav'
}

/** Keeps a file for a table's page and answers where it is served (`/media/<key>`). */
export async function uploadMedia(id: string, file: File): Promise<string> {
  const byName = BY_EXTENSION[file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase()]
  const type =
    file.type && file.type !== 'application/octet-stream'
      ? file.type
      : (byName ?? 'application/octet-stream')
  const response = await fetch(`/api/v1/campaigns/${encodeURIComponent(id)}/media`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': type },
    body: file
  })
  const text = await response.text()
  let parsed: unknown = {}
  try {
    parsed = text ? JSON.parse(text) : {}
  } catch {
    // Not Kith's JSON: the edge's own page, a file too big for it.
  }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      errorMessage(parsed) ??
        (response.status === 413
          ? 'That file is too big.'
          : `Kith.town answered ${response.status}.`)
    )
  }
  const url = (parsed as { url?: unknown }).url
  if (typeof url !== 'string')
    throw new ApiError(response.status, "Kith.town didn't say where it kept that file.")
  return url
}

/** A circle's GM and everybody else at its tables. Mirrors `CirclePeople` in src/api/v1/schemas.ts. */
export interface CirclePeople {
  owner: Person | null
  people: Person[]
}

export const useCirclePeople = (id: string) =>
  useQuery({
    queryKey: ['circle-people', id],
    queryFn: () => api<CirclePeople>(`/api/v1/circles/${encodeURIComponent(id)}/people`),
    retry: false
  })

export type CampaignState = 'FORMING' | 'RUNNING' | 'HIATUS' | 'CONCLUDED'

/** A table's plan, for its Sessions and Settings tabs. Mirrors `CampaignPlan` in src/api/v1/schemas.ts. */
export interface CampaignPlan {
  id: string
  circleId: string
  name: string
  kind: 'run' | 'play' | 'tracked'
  state: CampaignState
  nextStates: CampaignState[]
  gameId: string | null
  gameName: string | null
  quorum: number | null
  capacity: number | null
  maxSessions: number | null
  firstSessionNumber: number
  remaining: number | null
  cadence: { anchor: number | null; intervalWeeks: number | null; stated: boolean }
  autoResolvePolls: boolean
  /** The day-of reminder's hour, or null for its circle's (`circleDayOfHour`). */
  dayOfHour: number | null
  circleDayOfHour: number
  playerDms: boolean
  /** Its public calendar feed: null unless it is public and not a test table. */
  publicFeed: string | null
  locationType: 'external' | 'voice'
  colour: number | null
  discordChannelId: string | null
  discordRoleId: string | null
  discordVoiceChannelId: string | null
  channelUrl: string | null
  staging: boolean
  runsCircle: boolean
  games: { id: string; name: string }[]
  upcoming: {
    sessionId: string
    title: string
    startsAt: number
    endsAt: number
    day: string
    dayLabel: string
    state: string
    inJeopardy: boolean
  }[]
  upcomingNote: string | null
}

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
    | 'playerDms'
    | 'locationType'
    | 'colour'
    | 'discordChannelId'
    | 'discordRoleId'
    | 'discordVoiceChannelId'
    | 'staging'
  > & { recurrenceAnchor: number | null; intervalWeeks: number | null }
>

export const useCampaignPlan = (id: string) =>
  useQuery({
    queryKey: ['campaign-plan', id],
    queryFn: () => api<CampaignPlan>(`/api/v1/campaigns/${encodeURIComponent(id)}/plan`),
    retry: false,
    refetchOnWindowFocus: false
  })

/** After a table changes: its plan, the tables list, and everywhere it shows. */
function afterCampaignChange(
  client: ReturnType<typeof useQueryClient>,
  id: string,
  plan: CampaignPlan
) {
  client.setQueryData(['campaign-plan', id], plan)
  void client.invalidateQueries({ queryKey: ['campaign-record', id] })
  void client.invalidateQueries({ queryKey: ['my-tables'] })
  void client.invalidateQueries({ queryKey: ['listing', 'campaign', id] })
  void client.invalidateQueries({ queryKey: ['table', 'campaign', id] })
  void client.invalidateQueries({ queryKey: ['agenda'] })
  void client.invalidateQueries({ queryKey: ['games'] })
  // Its state or visibility decides whether it has a public card.
  void client.invalidateQueries({ queryKey: ['directory'] })
}

export function useCampaignEdit(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (edit: CampaignEdit) =>
      api<CampaignPlan>(`/api/v1/campaigns/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: edit
      }),
    onSuccess: plan => afterCampaignChange(client, id, plan)
  })
}

/** Whether the bot may DM you about the tables you play at (`/me/dms`). */
export const useBotDms = () =>
  useQuery({
    queryKey: ['bot-dms'],
    queryFn: () => api<{ botDms: boolean }>('/api/v1/me/dms'),
    retry: false
  })

/** Email reminders: on or off (off unless turned on), and the address they go to. */
export const useEmailReminders = () =>
  useQuery({
    queryKey: ['email-reminders'],
    queryFn: () =>
      api<{ emailReminders: boolean; address: string | null }>('/api/v1/me/email-reminders'),
    retry: false
  })

export function useSetEmailReminders() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (emailReminders: boolean) =>
      api<{ emailReminders: boolean; address: string | null }>('/api/v1/me/email-reminders', {
        method: 'PUT',
        body: { emailReminders }
      }),
    onSuccess: now => client.setQueryData(['email-reminders'], now)
  })
}

export function useSetBotDms() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (botDms: boolean) =>
      api<{ botDms: boolean }>('/api/v1/me/dms', { method: 'PUT', body: { botDms } }),
    onSuccess: now => client.setQueryData(['bot-dms'], now)
  })
}

/** Move a table to another circle you run; its channels, role and game are the new circle's to pick. */
export function useCampaignMove(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (circleId: string) =>
      api<CampaignPlan>(`/api/v1/campaigns/${encodeURIComponent(id)}/circle`, {
        method: 'PUT',
        body: { circleId }
      }),
    onSuccess: plan => {
      afterCampaignChange(client, id, plan)
      void client.invalidateQueries({ queryKey: ['circle-games'] })
    }
  })
}

export function useCampaignTransition(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (to: CampaignState) =>
      api<{ changed: boolean; membersAdded: number; plan: CampaignPlan }>(
        `/api/v1/campaigns/${encodeURIComponent(id)}/transition`,
        {
          method: 'POST',
          body: { to }
        }
      ),
    onSuccess: ({ plan }) => afterCampaignChange(client, id, plan)
  })
}

/** A table's roster, for its Party tab. Mirrors `RosterMembers` in src/api/v1/schemas.ts. */
export interface RosterMember {
  person: Person
  role: 'gm' | 'player'
  characterName: string | null
  /** Holds the seat but no longer plays: left out of everything that reaches the table. */
  ghost: boolean
  /** Discord says this account is a bot. */
  bot: boolean
}

export const useRosterMembers = (id: string) =>
  useQuery({
    queryKey: ['roster-members', id],
    queryFn: () =>
      api<{ members: RosterMember[] }>(`/api/v1/campaigns/${encodeURIComponent(id)}/members`),
    select: data => data.members,
    retry: false
  })

export function useRosterEdit(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({
      userId,
      remove,
      ...edit
    }: {
      userId: string
      remove?: boolean
      role?: 'gm' | 'player'
      characterName?: string | null
      ghost?: boolean
    }) =>
      api<{ members: RosterMember[] }>(
        `/api/v1/campaigns/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`,
        {
          method: remove ? 'DELETE' : 'PUT',
          body: remove ? {} : edit
        }
      ),
    onSuccess: data => {
      client.setQueryData(['roster-members', id], data)
      void client.invalidateQueries({ queryKey: ['campaign-plan', id] })
      void client.invalidateQueries({ queryKey: ['my-tables'] })
      void client.invalidateQueries({ queryKey: ['table', 'campaign', id] })
      void client.invalidateQueries({ queryKey: ['agenda'] })
      void client.invalidateQueries({ queryKey: ['people'] })
    }
  })
}

/** Make somebody a ghost at one of your tables, or bring them back, from People. */
export function useGhostEdit() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ tableId, userId, ghost }: { tableId: string; userId: string; ghost: boolean }) =>
      api<{ members: RosterMember[] }>(
        `/api/v1/campaigns/${encodeURIComponent(tableId)}/members/${encodeURIComponent(userId)}`,
        {
          method: 'PUT',
          body: { ghost }
        }
      ),
    onSuccess: (data, { tableId }) => {
      client.setQueryData(['roster-members', tableId], data)
      void client.invalidateQueries({ queryKey: ['people'] })
      void client.invalidateQueries({ queryKey: ['campaign-plan', tableId] })
      void client.invalidateQueries({ queryKey: ['table', 'campaign', tableId] })
    }
  })
}

/** A table's record, for its Record tab. Mirrors `CampaignRecord` in src/api/v1/schemas.ts. */
export interface CampaignRecord {
  sessions: {
    sessionId: string
    number: number | null
    title: string | null
    startsAt: number
    came: number
    missed: number
    unrecorded: number
  }[]
  members: {
    userId: string
    name: string
    played: number
    attended: number
    rate: number | null
    noShowStreak: number
  }[]
  note: string | null
  polls: {
    pollId: string
    closesAt: number | null
    postUrl: string | null
    rosterSize: number
    waitingOn: 'responses' | 'gm' | 'organiser'
    dates: { startsAt: number; yes: number; gmAvailable: boolean | null; proposed: boolean }[]
  }[]
  autoResolvePolls: boolean
  schedule: {
    mostRescheduled: { sessionId: string; number: number | null; moves: number } | null
    averageLeadSeconds: number | null
    confirmed: number
  }
}

export const useCampaignRecord = (id: string) =>
  useQuery({
    queryKey: ['campaign-record', id],
    queryFn: () => api<CampaignRecord>(`/api/v1/campaigns/${encodeURIComponent(id)}/record`),
    retry: false
  })

/** One of a circle's games. Mirrors `CircleGame` in src/api/v1/schemas.ts. */
export interface CircleGame {
  id: string
  name: string
  minPlayers: number | null
  maxPlayers: number | null
  defaultDurationMinutes: number | null
  staging: boolean
  tables: { id: string; name: string }[]
}

export type CircleGameInput = Partial<Omit<CircleGame, 'id' | 'tables'>> & { name: string }

export const useCircleGames = (id: string) =>
  useQuery({
    queryKey: ['circle-games', id],
    queryFn: () => api<{ games: CircleGame[] }>(`/api/v1/circles/${encodeURIComponent(id)}/games`),
    select: data => data.games,
    retry: false
  })

/** Adds a game (no gameId), changes one, or deletes one (remove); the answer is the circle's games now. */
export function useCircleGameEdit(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({
      gameId,
      remove,
      input
    }: {
      gameId?: string
      remove?: boolean
      input?: CircleGameInput
    }) => {
      const base = `/api/v1/circles/${encodeURIComponent(id)}/games`
      if (!gameId) return api<{ games: CircleGame[] }>(base, { method: 'POST', body: input })
      return api<{ games: CircleGame[] }>(`${base}/${encodeURIComponent(gameId)}`, {
        method: remove ? 'DELETE' : 'PUT',
        body: remove ? {} : input
      })
    },
    onSuccess: data => {
      client.setQueryData(['circle-games', id], data)
      void client.invalidateQueries({ queryKey: ['games'] })
      void client.invalidateQueries({ queryKey: ['campaign-plan'] })
    }
  })
}

/** The game sites a table can be made on too. Mirrors `SITES` in src/sites.ts. */
export const GAME_SITES = [
  { id: 'salvageunion', name: 'SalvageUnion.io' },
  { id: 'duality-town', name: 'Duality Town' }
] as const
export type GameSite = (typeof GAME_SITES)[number]['id']

/** A forming table just made, and, when it was asked for, what the game site said. */
export interface MadeTable {
  id: string
  also?: { site: GameSite; url: string } | { site: GameSite; refusal: string }
}

export function useMakeTable(circleId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { name: string; gameId?: string; alsoOn?: GameSite }) =>
      api<MadeTable>(`/api/v1/circles/${encodeURIComponent(circleId)}/campaigns`, {
        method: 'POST',
        body: input
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['my-tables'] })
      void client.invalidateQueries({ queryKey: ['circle-games', circleId] })
      void client.invalidateQueries({ queryKey: ['games'] })
    }
  })
}

/** One of a circle's settings. Mirrors `CircleSetting` in src/api/v1/schemas.ts. */
export interface CircleSetting {
  key: string
  label: string
  kind: 'text' | 'number' | 'list' | 'zone' | 'channel' | 'role' | 'person'
  help: string
  caveat?: string
  value: unknown
  fallback: unknown
  max?: number
  writable: boolean
}

export const useCircleSettings = (id: string) =>
  useQuery({
    queryKey: ['circle-settings', id],
    queryFn: () =>
      api<{ settings: CircleSetting[] }>(`/api/v1/circles/${encodeURIComponent(id)}/settings`),
    select: data => data.settings,
    retry: false,
    refetchOnWindowFocus: false
  })

export function useCircleSettingEdit(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ key, value }: { key: string; value: unknown }) =>
      api<{ settings: CircleSetting[] }>(
        `/api/v1/circles/${encodeURIComponent(id)}/settings/${encodeURIComponent(key)}`,
        { method: 'PUT', body: { value } }
      ),
    onSuccess: data => {
      client.setQueryData(['circle-settings', id], data)
      void client.invalidateQueries({ queryKey: ['circle-changes', id] })
      // Its organiser role and its clock change who runs it and what the agenda says.
      void client.invalidateQueries({ queryKey: ['circles'] })
      void client.invalidateQueries({ queryKey: ['agenda'] })
    }
  })
}

/** Start a circle you own, with no server yet. */
export function useMakeCircle() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (name: string) =>
      api<Circle>('/api/v1/circles', { method: 'POST', body: { name } }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['circles'] })
  })
}

/** Off to Discord's page for adding Kith's bot to your server, for this circle. */
export function useConnectServer(id: string) {
  return useMutation({
    mutationFn: () => api<{ url: string }>(`/api/v1/circles/${encodeURIComponent(id)}/connect`),
    onSuccess: ({ url }) => window.location.assign(url)
  })
}

/** Make a circle a test circle, or a real one again. */
export function useCircleStaging(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (staging: boolean) =>
      api<{ staging: boolean }>(`/api/v1/circles/${encodeURIComponent(id)}/staging`, {
        method: 'PUT',
        body: { staging }
      }),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['circles'] })
      void client.invalidateQueries({ queryKey: ['circle-changes', id] })
      void client.invalidateQueries({ queryKey: ['circle-games', id] })
      // Every table and game in it changed too.
      for (const key of [
        'campaign-plan',
        'table',
        'home',
        'homes',
        'my-tables',
        'agenda',
        'games'
      ]) {
        void client.invalidateQueries({ queryKey: [key] })
      }
    }
  })
}

/** One change in a circle. Mirrors `CircleChange` in src/api/v1/schemas.ts. */
export interface CircleChange {
  id: string
  actorUserId: string | null
  actorName: string | null
  action: string
  targetType: string
  targetId: string
  createdAt: number
  line: string
}

export const useCircleChanges = (id: string) =>
  useInfiniteQuery({
    queryKey: ['circle-changes', id],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      api<{ rows: CircleChange[]; cursor: string | null }>(
        `/api/v1/circles/${encodeURIComponent(id)}/changes${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`
      ),
    getNextPageParam: last => last.cursor ?? undefined,
    retry: false
  })

/** Somebody at a circle's door. Mirrors `DoorEntry` in src/api/v1/schemas.ts. */
export interface DoorEntry {
  person: Person
  state: 'pending' | 'approved' | 'declined'
  askedAt: number
  decidedAt: number | null
  invite: string | null
  signups: {
    kind: 'campaign'
    id: string
    name: string
    state: 'in' | 'waitlisted' | 'interested'
  }[]
}

/** Where people get stuck on the way in. Mirrors `SignupFunnel` in src/api/v1/schemas.ts. */
export interface SignupFunnel {
  counts: { step: string; n: number }[]
  notJoined: { person: Person; letInAt: number | null; inviteExpiresAt: number | null }[]
  failures: {
    at: number
    step: string
    person: Person | null
    target: string | null
    detail: string | null
  }[]
  unconfirmed: { username: string; target: string; at: number }[]
  pages: { target: string; signedOut: number; signedIn: number; signups: number }[]
}

export const useCircleDoor = (id: string) =>
  useQuery({
    queryKey: ['circle-door', id],
    queryFn: () =>
      api<{ asOf: number; rows: DoorEntry[] }>(`/api/v1/circles/${encodeURIComponent(id)}/door`),
    retry: false
  })

export const useCircleSignups = (id: string) =>
  useQuery({
    queryKey: ['circle-signups', id],
    queryFn: () => api<SignupFunnel>(`/api/v1/circles/${encodeURIComponent(id)}/signups`),
    retry: false
  })

/** An answer at a circle's door: the inbox's own (`PUT /door/{id}`), then the door re-read. */
export function useDoorAnswer(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, answer }: { userId: string; answer: 'let-in' | 'turn-away' }) =>
      api<DoorAnswer>(`/api/v1/door/${encodeURIComponent(userId)}`, {
        method: 'PUT',
        body: { answer, circleId: id }
      }),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['circle-door', id] })
      void client.invalidateQueries({ queryKey: ['circle-signups', id] })
      void client.invalidateQueries({ queryKey: ['circle-changes', id] })
      void client.invalidateQueries({ queryKey: ['inbox'] })
    }
  })
}

/** A session, for whoever runs its table. Mirrors `SessionPlan` in src/api/v1/schemas.ts. */
export interface SessionPlan {
  sessionId: string
  title: string
  startsAt: number
  endsAt: number
  state: string
  location: string | null
  campaignId: string | null
  quorum: {
    rule: 'quorum' | 'unanimous'
    required: number | null
    saidIn: number
    roster: number
    met: boolean
    confirmed: boolean
    state: string
    slipped: boolean
  }
  roster: {
    userId: string
    name: string
    intent: Intent | null
    attended: boolean | null
    corrected: boolean
    note: string | null
  }[]
  threadUrl: string | null
  eventUrl: string | null
  sync: {
    state: 'not-projected' | 'synced' | 'failing'
    syncedAt: number | null
    lastError: string | null
  }
  logs: { id: number; author: string; authorName: string; body: string; createdAt: number }[]
  can: { poll: boolean; lock: boolean; cancel: boolean; neverHappened: boolean }
  openPollIds: string[]
}

export const useSessionPlan = (id: string | undefined) =>
  useQuery({
    queryKey: ['session-plan', id],
    queryFn: () => api<SessionPlan>(`/api/v1/sessions/${encodeURIComponent(id ?? '')}/plan`),
    enabled: Boolean(id),
    retry: false
  })

export type SessionAct =
  | { act: 'lock' }
  | { act: 'cancel'; played?: boolean }
  | { act: 'poll'; dates: string }

/** A session's own actions; afterwards the session, its table and the agenda are read again. */
export function useSessionAct(id: string, campaignId: string | null) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (action: SessionAct) => {
      const { act, ...body } = action
      return api<unknown>(`/api/v1/sessions/${encodeURIComponent(id)}/${act}`, {
        method: 'POST',
        body
      })
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['session-plan', id] })
      void client.invalidateQueries({ queryKey: ['agenda'] })
      void client.invalidateQueries({ queryKey: ['inbox'] })
      if (campaignId) {
        void client.invalidateQueries({ queryKey: ['campaign-plan', campaignId] })
        void client.invalidateQueries({ queryKey: ['campaign-record', campaignId] })
      }
    }
  })
}

/** One question of a survey. Mirrors `SurveyQuestion` in src/api/v1/survey-routes.ts. */
export interface SurveyQuestion {
  id: string
  prompt: string
  kind: 'text' | 'choice'
  choices?: string[]
}

interface SurveyBase {
  id: string
  campaignId: string
  title: string
  questions: SurveyQuestion[]
  createdAt: number
  closedAt: number | null
}

/** A table's surveys with every answer. Mirrors `TableSurveys`. */
export interface TableSurveys {
  players: number
  surveys: (SurveyBase & {
    answered: number
    answers: { person: Person; answers: Record<string, string>; at: number }[]
  })[]
}

/** A survey you're asked, with your answers. Mirrors `MySurvey`. */
export interface MySurvey extends SurveyBase {
  table: string
  answers: Record<string, string> | null
  answeredAt: number | null
}

export interface NewSurvey {
  title: string
  questions: { prompt: string; kind: 'text' | 'choice'; choices?: string[] }[]
}

export const useTableSurveys = (id: string) =>
  useQuery({
    queryKey: ['table-surveys', id],
    queryFn: () => api<TableSurveys>(`/api/v1/campaigns/${encodeURIComponent(id)}/surveys`),
    retry: false
  })

export function useSendSurvey(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (survey: NewSurvey) =>
      api<TableSurveys>(`/api/v1/campaigns/${encodeURIComponent(id)}/surveys`, {
        method: 'POST',
        body: survey
      }),
    onSuccess: surveys => client.setQueryData(['table-surveys', id], surveys)
  })
}

export function useCloseSurvey(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (surveyId: string) =>
      api<TableSurveys>(`/api/v1/surveys/${encodeURIComponent(surveyId)}/close`, {
        method: 'POST',
        body: {}
      }),
    onSuccess: surveys => client.setQueryData(['table-surveys', id], surveys)
  })
}

export const useMySurvey = (id: string) =>
  useQuery({
    queryKey: ['survey', id],
    queryFn: () => api<MySurvey>(`/api/v1/surveys/${encodeURIComponent(id)}`),
    retry: false
  })

export function useAnswerSurvey(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (answers: Record<string, string>) =>
      api<MySurvey>(`/api/v1/surveys/${encodeURIComponent(id)}/answers`, {
        method: 'PUT',
        body: { answers }
      }),
    onSuccess: survey => {
      client.setQueryData(['survey', id], survey)
      void client.invalidateQueries({ queryKey: ['inbox'] })
    }
  })
}

/** Everybody at the tables you run (`/me/people`). Mirrors `PersonAtYourTables` in src/api/v1/people-routes.ts. */
export interface PersonAtYourTables {
  person: Person
  tables: { id: string; name: string; role: 'gm' | 'player'; ghost: boolean }[]
  played: number
  attended: number
  lastOut: { sessionId: string; tableId: string; startsAt: number; note: string | null } | null
  dms: 'open' | 'closed' | 'unknown'
  botDms: boolean
  bot: boolean
  characters: string[]
}

export const usePeople = () =>
  useQuery({
    queryKey: ['people'],
    queryFn: () => api<{ people: PersonAtYourTables[] }>('/api/v1/me/people'),
    select: data => data.people,
    retry: false,
    // Asks Discord once per circle, like the Tables list.
    staleTime: 60_000
  })

/** A circle's public page (`/c/<slug>`). Mirrors `CirclePage` in src/api/v1/site.ts. */
export interface CirclePublicPage {
  id: string
  name: string
  slug: string
  games: GameSummary[]
  hidden: number
}

export const useCirclePublicPage = (slug: string) =>
  useQuery({
    queryKey: ['circle-page', slug],
    queryFn: () =>
      api<{ asOf: number; circle: CirclePublicPage }>(
        `/api/v1/circle-pages/${encodeURIComponent(slug)}`
      ),
    select: data => data.circle,
    retry: false
  })

/** A circle's server's channels and roles, for the pickers. `connected` false: no server yet, or Kith can't read it. */
export interface ServerParts {
  connected: boolean
  channels: { id: string; name: string; voice: boolean }[]
  roles: { id: string; name: string }[]
}

export function useServerParts(circleId: string | undefined) {
  return useQuery({
    queryKey: ['server-parts', circleId],
    queryFn: () => api<ServerParts>(`/api/v1/circles/${encodeURIComponent(circleId ?? '')}/server`),
    enabled: Boolean(circleId),
    staleTime: 5 * 60_000,
    retry: false
  })
}

/** People in a circle's server or at its tables whose name starts with `q`. */
export function useServerPeople(circleId: string | undefined, q: string) {
  const query = q.trim()
  return useQuery({
    queryKey: ['server-people', circleId, query],
    queryFn: () =>
      api<{ people: Person[] }>(
        `/api/v1/circles/${encodeURIComponent(circleId ?? '')}/server/people?q=${encodeURIComponent(query)}`
      ),
    enabled: Boolean(circleId) && query.length >= 2 && !/^\d{15,22}$/.test(query),
    staleTime: 60_000,
    retry: false
  })
}

/** A table's invite link, for whoever runs it (Party tab). */
export type InviteLink = { code: string; url: string }

export const useInviteLink = (id: string) =>
  useQuery({
    queryKey: ['invite-link', id],
    queryFn: () => api<InviteLink>(`/api/v1/campaigns/${encodeURIComponent(id)}/invite`),
    retry: false
  })

/** Replace a table's invite link: the old one stops working. */
export function useResetInvite(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api<InviteLink>(`/api/v1/campaigns/${encodeURIComponent(id)}/invite`, {
        method: 'POST',
        body: {}
      }),
    onSuccess: data => client.setQueryData(['invite-link', id], data)
  })
}

/** What an invite opens onto, read by anybody holding it. */
export type InvitePreview = { campaign: { id: string; name: string }; gm: string | null }

export const useInvite = (code: string) =>
  useQuery({
    queryKey: ['invite', code],
    queryFn: () => api<InvitePreview>(`/api/v1/invites/${encodeURIComponent(code)}`),
    retry: false
  })

/** Follow an invite: a player's seat at its table. */
export function useJoinInvite(code: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api<{ campaignId: string; outcome: 'seated' | 'waitlisted' | 'held' | 'already' }>(
        `/api/v1/invites/${encodeURIComponent(code)}`,
        {
          method: 'POST',
          body: {}
        }
      ),
    onSuccess: data => {
      // Everything a new seat changes: the table's page, its listing and your agenda.
      for (const queryKey of [
        ['home'],
        ['homes'],
        ['agenda'],
        ['me'],
        ['table', 'campaign', data.campaignId],
        ['listing', 'campaign', data.campaignId]
      ])
        void client.invalidateQueries({ queryKey })
    }
  })
}
