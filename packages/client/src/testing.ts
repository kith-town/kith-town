/**
 * A Kith for a game site's tests: the KithGateway binding, answered in memory
 * with one campaign its GM runs, its roster and a session to come. Every answer
 * has the contract's shape, so a test breaks when the contract moves, and a write
 * Kith would refuse is refused here. Change `state` to take Kith down, hide the
 * table or drop its channel, and read what the site asked from it. For tests only.
 */
import {
  type AgendaEntry,
  type Answer,
  type Campaign,
  type CampaignChange,
  type CampaignChanged,
  type CampaignCopy,
  type CampaignSessions,
  type CampaignTable,
  KITH_VIEWER_HEADER,
  type KithBinding,
  type Seat,
  type Session,
  type SiteCampaignAnswer,
  type SiteCampaignBody,
  type SiteCampaignChangedAnswer,
  type SiteCampaignGoneAnswer,
  type TablesToLink
} from './index'
import { json, refuse } from './testing-answers'
import { changed, firstCopy } from './testing-copy'
import { type FakeWikiPage, wikiAnswer } from './testing-wiki'

export type { FakeWikiPage } from './testing-wiki'

type Lines = Answer<'/homes/{slug}/lines', 'get'>
type Intent = 'in' | 'out' | 'maybe'

export interface FakeKithOptions {
  /** The one campaign it knows. Default `c1`. */
  campaignId?: string
  /** Its name. Default `The Hollow Crown`. */
  name?: string
  /** Who runs it, as the site signs people in: a Discord id. Default `1`. */
  gm?: string
  /** Who plays at it. Default `2`. */
  players?: readonly string[]
  /** The time it is, in unix seconds: it played a week before and plays again a week after. Default now. */
  now?: number
}

/** Something a person sent Kith. */
export interface FakeKithSent {
  viewer: string | null
  body: unknown
}

export interface FakeKithState {
  /** `false`: Kith can't be reached, and every call throws as a dropped connection does. */
  up: boolean
  /** `true`: Kith refuses every call as `invalid`. */
  odd: boolean
  /** Whether the campaign has a Discord channel. */
  channel: boolean
  /** `true`: a members-only table, not found by anybody but its GM and those seated. */
  membersOnly: boolean
  /** Who has a player's seat: `players` to start with, and whoever a site seats. */
  seated: Set<string>
  /** Each person's answer to the session to come. */
  intents: Map<string, Intent>
  /** Every request, answered or not, as `GET /v1/campaigns/c1`. */
  asks: string[]
  /** Who each answered request was made as. */
  viewers: (string | null)[]
  /** Who was seated from a site's own invite. */
  seats: (string | null)[]
  /** Who gave a seat up, and whether the site said its GM took them off (`{ removed: true }`). */
  left: { viewer: string; body: unknown }[]
  /** Who pressed the stop sign. */
  stops: (string | null)[]
  /** The sign's presses that are up, by id, and who made each. */
  stopsUp: Map<string, string | null>
  /** Characters put on a seat. */
  characters: FakeKithSent[]
  /** The campaign's lines and veils. */
  lines: Lines['lines']
  /** The pages of its wiki, hidden ones too. */
  wiki: FakeWikiPage[]
  /** The codes of conduct it goes by. */
  conduct: Answer<'/homes/{slug}/conduct', 'get'>
  /** What was left in its suggestion box. */
  suggestions: FakeKithSent[]
  /** Whether its GM may still link the campaign to a site's (`tablesToLink`); picked, it no longer is. */
  free: boolean
  /** Campaigns a site asked a Kith side for. */
  asked: FakeKithSent[]
  /** Whose characters a site asked to have forgotten, and their names there. */
  forgotten: FakeKithSent[]
  /** The Kith campaigns a site said it deleted its own of. */
  gone: FakeKithSent[]
  /** Renames and hand-overs sent (`siteCampaignChanged`). */
  changed: FakeKithSent[]
  /**
   * The campaign as a site keeps it, once one linked it with `siteCampaign`'s `site`; null until
   * then, and once deleted. Its number rises with each change. Change it here, number and all,
   * to have something change on Kith.
   */
  copy: CampaignCopy | null
  /** What sites asked to change about it (`changeCampaign`). */
  changes: FakeKithSent[]
}

export interface FakeKith {
  /** What a site's Worker has as `env.KITH`. */
  binding: KithBinding
  state: FakeKithState
}

const DAY = 86_400

/** A fresh fake Kith. It takes any id for a person, but, as Kith does, not an empty one. */
export function fakeKith(options: FakeKithOptions = {}): FakeKith {
  const { campaignId = 'c1', name = 'The Hollow Crown', gm = '1', players = ['2'] } = options
  const now = options.now ?? Math.floor(Date.now() / 1000)
  const state: FakeKithState = {
    up: true,
    odd: false,
    channel: true,
    membersOnly: false,
    seated: new Set(players.filter(id => id !== gm)),
    intents: new Map(),
    asks: [],
    viewers: [],
    seats: [],
    left: [],
    stops: [],
    stopsUp: new Map(),
    characters: [],
    lines: [],
    wiki: [],
    conduct: { campaign: null, gms: [] },
    suggestions: [],
    free: true,
    asked: [],
    forgotten: [],
    gone: [],
    changed: [],
    copy: null,
    changes: []
  }

  /** Who asked for each site campaign's table. */
  const askedBy = new Map<string, string>()
  /** The table each was asked to be, where its GM picked one. */
  const picked = new Map<string, string>()

  const sits = (viewer: string | null): viewer is string =>
    viewer !== null && (viewer === gm || state.seated.has(viewer))

  const campaign = (viewer: string | null): Campaign => ({
    id: campaignId,
    listing: {
      kind: 'campaign',
      id: campaignId,
      name,
      state: 'RUNNING',
      visibility: state.membersOnly ? 'members' : 'public',
      open: false,
      game: null,
      tagline: null,
      pitch: null,
      heroUrl: null,
      logoUrl: null,
      system: null,
      soundUrl: null,
      lead: person(gm),
      capacity: null,
      taken: state.seated.size,
      waitlist: 0,
      interested: 0,
      when: { startsAt: null, endsAt: null, intervalWeeks: null },
      where: null,
      mine: null,
      held: false,
      invite: null,
      channelUrl:
        state.channel && sits(viewer)
          ? 'https://discord.com/channels/100000000000000001/200000000000000002'
          : null,
      circle: { id: 'k1', name: 'Kith', slug: 'kith' }
    },
    member: sits(viewer),
    canEdit: viewer === gm,
    canName: viewer === gm,
    calendarUrl: null,
    links: [],
    pages: []
  })

  const startsAt = now + 7 * DAY
  const endsAt = startsAt + 3 * 3600
  const said = (intent: Intent): number =>
    [...state.intents.values()].filter(a => a === intent).length
  // Everybody has to make it: one `out` puts the evening on hold until it is taken back.
  const standing = (): string => (said('out') === 0 ? 'SCHEDULED' : 'JEOPARDY')

  const session = (): Session => ({
    id: 's1',
    campaignId,
    number: 4,
    title: null,
    startsAt,
    endsAt,
    state: standing(),
    location: null,
    attendance: [...state.intents].map(([id, intent]) => ({ person: person(id), intent }))
  })

  const next = (viewer: string | null): AgendaEntry => {
    const roster = state.seated.size + 1
    const on = new Date(startsAt * 1000)
    return {
      sessionId: 's1',
      title: 'Session 4',
      startsAt,
      endsAt,
      day: on.toISOString().slice(0, 10),
      dayLabel: dayLabel(on),
      state: standing(),
      location: null,
      campaignId,
      campaignName: name,
      rosterSize: roster,
      tally: {
        in: said('in'),
        out: said('out'),
        maybe: said('maybe'),
        noReply: Math.max(0, roster - state.intents.size)
      },
      quorum: {
        rule: 'unanimous',
        required: null,
        saidIn: said('in'),
        saidOut: said('out'),
        roster,
        met: said('out') === 0,
        confirmed: false,
        state: standing(),
        slipped: false
      },
      inJeopardy: standing() === 'JEOPARDY',
      moving: false,
      mine: sits(viewer),
      canAnswer: sits(viewer),
      ghost: false,
      myIntent: (viewer !== null && state.intents.get(viewer)) || null,
      excused: false,
      circleId: 'k1',
      role: viewer === gm ? 'gm' : sits(viewer) ? 'player' : null
    }
  }

  const sessions = (viewer: string | null): CampaignSessions => ({
    upcoming: [next(viewer)],
    underway: null,
    past:
      viewer === null
        ? []
        : [
            {
              sessionId: 's0',
              number: 3,
              startsAt: now - 7 * DAY,
              title: 'The bridge',
              recaps: sits(viewer)
                ? [
                    {
                      id: 1,
                      author: person(gm),
                      body: 'It held.',
                      writtenAt: now - 6 * DAY,
                      byPlayer: false,
                      mine: viewer === gm
                    }
                  ]
                : [],
              mayRecap: false
            }
          ]
  })

  const seat = (id: string, viewer: string | null): Seat => {
    // The last character put on it.
    const put = state.characters.filter(c => c.viewer === id).at(-1)?.body as Character | undefined
    return {
      person: id === gm || sits(viewer) ? person(id) : null,
      character: kept(put?.name),
      sheetUrl: kept(put?.sheetUrl),
      mine: viewer === id && id !== gm,
      // Whichever site is asking put it there.
      ...(viewer === id && kept(put?.name) !== null ? { characterSite: 'site' } : {}),
      role: id === gm ? 'gm' : 'player',
      state: 'in'
    }
  }

  async function answer(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url)
    state.asks.push(`${request.method} ${pathname}`)
    if (!state.up) throw new TypeError('Network connection lost.')
    if (state.odd) return refuse(400, 'invalid')
    const viewer = request.headers.get(KITH_VIEWER_HEADER)
    state.viewers.push(viewer)
    if (viewer === '') return refuse(400, 'invalid')
    const route = `${request.method} ${pathname.replace(/^\/v1/, '')}`

    const write = request.method !== 'GET'
    const sent: unknown = write ? await request.json().catch(() => undefined) : undefined

    if (route === 'POST /site-campaigns') {
      if (viewer === null || !isSiteCampaign(sent)) return refuse(400, 'invalid')
      // One table for each of the site's campaigns, and never another GM's.
      const by = askedBy.get(sent.siteCampaignId.trim())
      if (by !== undefined && by !== viewer) return refuse(409, 'conflict')
      const picks = by === undefined && sent.campaignId !== undefined
      if (picks && !(state.free && viewer === gm && sent.campaignId === campaignId))
        return refuse(409, 'conflict')
      // Asked again with another table than it stands for: never answered as if it were the pick.
      const stands = picked.get(sent.siteCampaignId.trim())
      if (by !== undefined && sent.campaignId !== undefined && sent.campaignId !== stands)
        return refuse(409, 'conflict')
      if (picks && sent.campaignId !== undefined)
        picked.set(sent.siteCampaignId.trim(), sent.campaignId)
      askedBy.set(sent.siteCampaignId.trim(), viewer)
      state.asked.push({ viewer, body: sent })
      if (sent.campaignId !== undefined) state.free = false
      if (sent.site !== undefined)
        state.copy ??= firstCopy(
          campaignId,
          viewer,
          { ...sent, site: sent.site },
          picks ? name : sent.name
        )
      return json<SiteCampaignAnswer>(
        { campaignId, ...(state.copy === null ? {} : { copy: state.copy }) },
        by === undefined ? 201 : 200
      )
    }
    const linked = route.match(/^(GET|POST) \/site-campaigns\/([^/]+)(\/changes)?$/)
    if (linked !== null) {
      const [, method, link = '', changes] = linked
      const { copy } = state
      const asked = sent as CampaignChange | undefined
      if (method === 'POST' && changes !== undefined) {
        if (viewer === null || typeof asked?.change !== 'string') return refuse(400, 'invalid')
        state.changes.push({ viewer, body: asked })
        if (copy?.link === link) {
          const next = changed(copy, viewer, asked)
          if (next instanceof Response) return next
          state.copy = next.copy
          return json<CampaignChanged>(next)
        }
        // Deleted before, and asked again.
        if (asked.change === 'delete')
          return json<CampaignChanged>({ outcome: 'removed', copy: null })
      } else if (method === 'GET' && changes === undefined && copy?.link === link)
        return json<CampaignCopy>(copy)
      return refuse(404, 'not_found')
    }
    if (route === 'GET /site-campaigns')
      return json<TablesToLink>({
        campaigns: state.free && viewer === gm ? [{ campaignId, name }] : []
      })
    if (viewer === null && (write || route === 'GET /sessions/s1'))
      return refuse(401, 'unauthenticated')
    if (viewer !== null && route === 'POST /forget-characters') {
      state.forgotten.push({ viewer, body: sent })
      return new Response(null, { status: 204 })
    }
    if (viewer !== null && route === 'POST /site-campaign-gone') {
      state.gone.push({ viewer, body: sent })
      return json<SiteCampaignGoneAnswer>({ outcome: viewer === gm ? 'removed' : 'kept' })
    }
    if (viewer !== null && route === 'POST /site-campaign-changed') {
      state.changed.push({ viewer, body: sent })
      return json<SiteCampaignChangedAnswer>({ outcome: viewer === gm ? 'changed' : 'none' })
    }
    if (viewer !== null && route === `PUT /campaigns/${campaignId}/seat`) {
      const { invited } = (sent ?? {}) as { invited?: unknown }
      if (!sits(viewer) && invited === false && state.left.some(one => one.viewer === viewer))
        return refuse(409, 'conflict')
      const outcome = sits(viewer) ? 'already' : 'seated'
      state.seats.push(viewer)
      if (viewer !== gm) state.seated.add(viewer)
      return json<Answer<'/campaigns/{id}/seat', 'put'>>({ campaignId, outcome })
    }
    if (viewer !== null && route === `POST /campaigns/${campaignId}/leave`) {
      if (viewer === gm) return refuse(409, 'conflict')
      if (!state.seated.delete(viewer)) return refuse(404, 'not_found')
      state.left.push({ viewer, body: sent })
      return json<Answer<'/campaigns/{id}/leave', 'post'>>({ ok: true })
    }
    if (state.membersOnly && !sits(viewer)) return refuse(404, 'not_found')
    const wiki = `/homes/${campaignId}/wiki`
    if (route.includes(` ${wiki}`)) {
      if (!sits(viewer)) return refuse(404, 'not_found')
      const at = route.replace(wiki, '')
      return wikiAnswer({ route: at, viewer, gm: viewer === gm, sent, pages: state.wiki })
    }
    const line = route.match(/^DELETE \/homes\/([^/]+)\/lines\/([^/]+)$/)
    if (line !== null && line[1] === campaignId) {
      if (!sits(viewer)) return refuse(404, 'not_found')
      if (viewer !== gm) return refuse(403, 'forbidden')
      state.lines = state.lines.filter(({ id }) => id !== line[2])
      return json<Lines>({ lines: state.lines, mayRemove: true })
    }
    const reworded = route.match(/^PUT \/homes\/([^/]+)\/lines\/([^/]+)$/)
    if (reworded !== null && reworded[1] === campaignId) {
      if (!sits(viewer)) return refuse(404, 'not_found')
      if (viewer !== gm) return refuse(403, 'forbidden')
      const { kind, body } = (sent ?? {}) as { kind?: unknown; body?: unknown }
      if ((kind !== 'line' && kind !== 'veil') || !filled(body, 200)) return refuse(400, 'invalid')
      const id = reworded[2]!
      if (!state.lines.some(one => one.id === id)) return refuse(404, 'not_found')
      const now: Lines['lines'][number] = { id, kind, body: String(body).trim() }
      state.lines = state.lines.map(one => (one.id === id ? now : one))
      return json<Lines>({ lines: state.lines, mayRemove: true })
    }
    switch (route) {
      case `GET /campaigns/${campaignId}`:
        return json<Campaign>(campaign(viewer))
      case `GET /campaigns/${campaignId}/sessions`:
        return json<CampaignSessions>(sessions(viewer))
      case `GET /campaigns/${campaignId}/table`:
        return json<CampaignTable>({ campaign: campaign(viewer), sessions: sessions(viewer) })
      case `GET /campaigns/${campaignId}/roster`:
        return json<Answer<'/campaigns/{id}/roster', 'get'>>({
          roster: [gm, ...state.seated].map(id => seat(id, viewer))
        })
      case 'GET /sessions/s1':
        return sits(viewer) ? json<Session>(session()) : refuse(404, 'not_found')
      case 'PUT /sessions/s1/rsvp': {
        if (!sits(viewer)) return refuse(404, 'not_found')
        const { intent, note = '' } = (sent ?? {}) as { intent?: unknown; note?: unknown }
        if (!isIntent(intent) || typeof note !== 'string' || note.length > 500)
          return refuse(400, 'invalid')
        state.intents.set(viewer, intent)
        return json<Answer<'/sessions/{id}/rsvp', 'put'>>({ intent, session: session() })
      }
      case `PUT /homes/${campaignId}/character`:
        if (!isCharacter(sent)) return refuse(400, 'invalid')
        // A player's own: whoever runs it has none.
        if (viewer === gm || !sits(viewer)) return refuse(403, 'forbidden')
        state.characters.push({ viewer, body: sent })
        return json<Answer<'/homes/{slug}/character', 'put'>>({ ok: true })
      case `GET /homes/${campaignId}/lines`:
        if (!sits(viewer)) return refuse(404, 'not_found')
        return json<Lines>({ lines: state.lines, mayRemove: viewer === gm })
      case `POST /homes/${campaignId}/lines`: {
        if (!sits(viewer)) return refuse(404, 'not_found')
        const { kind, body } = (sent ?? {}) as { kind?: unknown; body?: unknown }
        if ((kind !== 'line' && kind !== 'veil') || !filled(body, 200))
          return refuse(400, 'invalid')
        state.lines = [...state.lines, { id: crypto.randomUUID(), kind, body: String(body).trim() }]
        return json<Lines>({ lines: state.lines, mayRemove: viewer === gm })
      }
      case `GET /homes/${campaignId}/conduct`:
        if (viewer === null) return refuse(401, 'unauthenticated')
        return json<FakeKithState['conduct']>(state.conduct)
      case `POST /homes/${campaignId}/suggestions`: {
        const { body, anonymous } = (sent ?? {}) as { body?: unknown; anonymous?: unknown }
        if (!filled(body, 2000)) return refuse(400, 'invalid')
        // As Kith keeps it: no name with an anonymous one.
        state.suggestions.push({ viewer: anonymous === true ? null : viewer, body })
        return json<Answer<'/homes/{slug}/suggestions', 'post'>>({ ok: true })
      }
      case `GET /homes/${campaignId}/stop`: {
        if (!sits(viewer)) return refuse(404, 'not_found')
        const pressers = [...state.stopsUp.values()]
        return json<Answer<'/homes/{slug}/stop', 'get'>>({
          name,
          tellsGm: viewer !== gm,
          stop:
            pressers.length === 0
              ? null
              : {
                  at: now,
                  mine: pressers.includes(viewer),
                  presses: [...state.stopsUp.keys()],
                  mayLift: viewer === gm || pressers.every(who => who === viewer)
                }
        })
      }
      case `POST /homes/${campaignId}/stop`: {
        const { id = `p${state.stops.length + 1}` } = (sent ?? {}) as { id?: string }
        state.stops.push(viewer)
        state.stopsUp.set(id, viewer)
        return json<Answer<'/homes/{slug}/stop', 'post'>>({
          id,
          channel: state.channel,
          posted: state.channel,
          unconfirmed: false,
          emailed: true,
          gmReached: true,
          toldGm: true,
          postGaveUp: !state.channel,
          emailGaveUp: false
        })
      }
      case `POST /homes/${campaignId}/stop/lift`: {
        const { ids } = (sent ?? {}) as { ids?: string[] }
        const up = [...state.stopsUp]
        if (up.length > 0 && viewer !== gm && up.some(([, who]) => who !== viewer))
          return refuse(403, 'forbidden')
        for (const id of ids ?? up.map(([id]) => id)) state.stopsUp.delete(id)
        return json<Answer<'/homes/{slug}/stop/lift', 'post'>>({ ok: true })
      }
      default:
        return refuse(404, 'not_found')
    }
  }

  return { binding: { fetch: answer }, state }
}

/** `Friday, 15 January`, in UTC. */
const dayLabel = (on: Date): string =>
  on.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC'
  })

/** Words as Kith keeps them: trimmed, and null when none are left. */
const kept = (text: unknown): string | null => (typeof text === 'string' && text.trim()) || null

const person = (id: string): { id: string; name: string; avatarUrl: null } => ({
  id,
  name: id,
  avatarUrl: null
})

interface Character {
  name: string
  sheetUrl?: string | null
}

const isIntent = (value: unknown): value is Intent =>
  value === 'in' || value === 'out' || value === 'maybe'

const filled = (value: unknown, limit: number): boolean =>
  typeof value === 'string' && value.trim() !== '' && value.trim().length <= limit

/** A character Kith would keep, or null to take it off: a name, and a web address for its sheet if it has one. */
function isCharacter(value: unknown): value is Character {
  const { name, sheetUrl } = (value ?? {}) as Record<string, unknown>
  const link = kept(sheetUrl)
  return (
    (name === null || filled(name, 80)) &&
    (link === null || (link.length <= 500 && /^https?:$/.test(protocolOf(link))))
  )
}

function protocolOf(link: string): string {
  try {
    return new URL(link).protocol
  } catch {
    return ''
  }
}

/** A campaign Kith would make or link a table for: the site's id for it, its name, and the pick if one. */
function isSiteCampaign(value: unknown): value is SiteCampaignBody {
  const { siteCampaignId, name, campaignId } = (value ?? {}) as Record<string, unknown>
  const pick = campaignId === undefined || filled(campaignId, 64)
  return filled(siteCampaignId, 100) && filled(name, 100) && pick
}
