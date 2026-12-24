import type { CampaignEdit, CampaignPlan, CampaignState } from './campaign-plan.ts'
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient
} from '@tanstack/react-query'
import { errorMessage } from './answer.ts'
import { ApiError, api } from './call.ts'
import type { Schemas } from './schemas.ts'

/**
 * The site's one door to the Worker. Same origin, so the session cookie rides
 * along and there is no CORS.
 */
export { ApiError, api } from './call.ts'
export type { CampaignEdit, CampaignPlan, CampaignState }

export type Person = Schemas['Person']
export type Visibility = Schemas['Visibility']
export type Listing = Schemas['Listing']
export type CatalogEntry = Schemas['CatalogEntry']
/** One session on the agenda. */
export type AgendaRow = Schemas['AgendaEntry']
/** One seat at a table: the person (when signed in) and who they play. */
export type Seat = Schemas['Seat']
/** `server` is where they stand with the first circle's Discord server: `approved` is invited, by `invite`, and not in it yet. */
export type Me = Schemas['SiteSession']
export type Intent = 'in' | 'out' | 'maybe'

/** Who is here. Until that is known it keeps asking, further apart each time (5 s up to a minute), however many pages mount. */
export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: () => api<Me>('/api/v1/session', { signal: AbortSignal.timeout(15_000) }),
    networkMode: 'always',
    retryOnMount: false,
    refetchInterval: ({ state }) =>
      state.data ? false : Math.min(60_000, 2_500 * 2 ** state.errorUpdateCount)
  })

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
    queryFn: () => api<{ asOf: number; rows: AgendaRow[] }>(`/api/v1/agenda?scope=${scope}`),
    // The other scope's rows stay up until this one's arrive, so switching never empties the page.
    placeholderData: keepPreviousData
  })

/** Ask to play, say you're Interested, or take either back. */
export function useSignup(listing: Pick<Listing, 'kind' | 'id'>) {
  const client = useQueryClient()
  return useMutation({
    // In is `seat` to the API: an ask, for whoever runs it to answer.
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
    mutationFn: ({ sessionId, ...body }: { sessionId: string; intent: Intent; startsAt: number }) =>
      api(`/api/v1/sessions/${encodeURIComponent(sessionId)}/rsvp`, {
        method: 'PUT',
        body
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
      void client.invalidateQueries({ queryKey: ['campaign-plan', listing.id] })
      // Its card, on the same tab, is drawn from the directory.
      for (const what of ['home', 'homes', 'directory'])
        void client.invalidateQueries({ queryKey: [what] })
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

export type TableLink = Schemas['TableLink']

export type PageSummary = Schemas['PageSummary']

export type Page = Schemas['Page']

export type Table = Schemas['TableView']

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

/** A card on the games hub. */
export type GameSummary = Schemas['GameSummary']

export type CampaignHome = Schemas['CampaignHome']

export type HomeBase = Schemas['HomeBase']

export const useHomes = () =>
  useQuery({
    queryKey: ['homes'],
    queryFn: () => api<{ asOf: number; games: GameSummary[] }>('/api/v1/homes')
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
    mutationFn: (input: { name: string | null; sheetUrl: string }) =>
      api<{ ok: true }>(`/api/v1/homes/${encodeURIComponent(slug)}/character`, {
        method: 'PUT',
        body: input
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['home', slug] })
    }
  })
}

/** One of your circles, with your role in it. */
export type Circle = Schemas['Circle']

export const useCircles = () =>
  useQuery({
    queryKey: ['circles'],
    queryFn: () => api<{ user: Person; circles: Circle[] }>('/api/v1/me'),
    staleTime: 5 * 60_000,
    select: data => data.circles
  })

/** A table you may run (`/me/tables`): you GM it, or you run its circle. */
export type TableToRun = Schemas['TableToRun']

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
export type GameWords = Schemas['GameWords']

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
    mutationKey: ['game-words', id],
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
      parsed === undefined ? 502 : response.status, // a proxy's 404 page isn't Kith's
      errorMessage(parsed) ??
        (response.status === 413
          ? 'That file is too big.'
          : `Kith.town answered ${response.status}.`)
    )
  }
  const url = (parsed as { url?: unknown }).url
  if (typeof url !== 'string')
    throw new ApiError(response.status, 'Kith.town didn’t say where it kept that file.')
  return url
}

/** A circle's GM and everybody else at its tables. */
export type CirclePeople = Schemas['CirclePeople']

export const useCirclePeople = (id: string) =>
  useQuery({
    queryKey: ['circle-people', id],
    queryFn: () => api<CirclePeople>(`/api/v1/circles/${encodeURIComponent(id)}/people`),
    retry: false
  })

export const useCampaignPlan = (id: string, enabled = true) =>
  useQuery({
    enabled,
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
  for (const queryKey of [
    ...['campaign-record', 'session-places', 'roster-members'].map(what => [what, id]),
    ...['listing', 'table'].map(what => [what, 'campaign', id]),
    // Its state or visibility decides whether it has a public card.
    ...['session-plan', 'my-tables', 'people', 'agenda', 'games', 'directory'].map(what => [what])
  ])
    void client.invalidateQueries({ queryKey })
}

export function useCampaignEdit(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationKey: ['campaign-edit', id],
    mutationFn: (edit: CampaignEdit) =>
      api<CampaignPlan>(`/api/v1/campaigns/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: edit
      }),
    onSuccess: plan => afterCampaignChange(client, id, plan)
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

/** A table's record, for its Record tab. */
export type CampaignRecord = Schemas['CampaignRecord']

export const useCampaignRecord = (id: string) =>
  useQuery({
    queryKey: ['campaign-record', id],
    queryFn: () => api<CampaignRecord>(`/api/v1/campaigns/${encodeURIComponent(id)}/record`),
    retry: false
  })

/** One of a circle's games. */
export type CircleGame = Schemas['CircleGame']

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

/** One of a circle's settings. */
export type CircleSetting = Schemas['CircleSetting']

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
    mutationFn: ({ key, ...body }: { key: string; value: unknown; onlyIfUnset?: boolean }) =>
      api<{ settings: CircleSetting[] }>(
        `/api/v1/circles/${encodeURIComponent(id)}/settings/${encodeURIComponent(key)}`,
        { method: 'PUT', body }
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
    mutationFn: (circle: { name: string; timezone: string | undefined }) =>
      api<Circle>('/api/v1/circles', { method: 'POST', body: circle }),
    onSuccess: made => {
      // On the list at once: the page it opens makes the first campaign in it.
      client.setQueryData<{ user: Person; circles: Circle[] }>(
        ['circles'],
        old => old && { ...old, circles: [...old.circles.filter(c => c.id !== made.id), made] }
      )
      void client.invalidateQueries({ queryKey: ['circles'] })
      void client.invalidateQueries({ queryKey: ['me'] })
    }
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

/** One change in a circle. */
export type CircleChange = Schemas['CircleChange']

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

/** Where people get stuck on the way in. */
export type SignupFunnel = Schemas['SignupFunnel']

export const useCircleSignups = (id: string) =>
  useQuery({
    queryKey: ['circle-signups', id],
    queryFn: () => api<SignupFunnel>(`/api/v1/circles/${encodeURIComponent(id)}/signups`),
    retry: false
  })

/** A table's surveys with every answer. */
export type TableSurveys = Schemas['TableSurveys']

/** A survey you're asked, with your answers. */
export type MySurvey = Schemas['MySurvey']

export const useTableSurveys = (id: string) =>
  useQuery({
    queryKey: ['table-surveys', id],
    queryFn: () => api<TableSurveys>(`/api/v1/campaigns/${encodeURIComponent(id)}/surveys`),
    retry: false
  })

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

/** A circle's public page (`/c/<slug>`). */
export type CirclePublicPage = Schemas['CirclePage']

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
