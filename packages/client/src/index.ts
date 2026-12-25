import { KITH_SITE } from './origin'
import type { components, paths } from './v1.generated'

export type { components, paths } from './v1.generated'

type Schemas = components['schemas']
export type Me = Schemas['Me']
export type Person = Schemas['Person']
export type Circle = Schemas['Circle']
export type CircleRole = Schemas['CircleRole']
export type Agenda = Schemas['Agenda']
export type AgendaEntry = Schemas['AgendaEntry']
export type Quorum = Schemas['Quorum']
export type CampaignSummary = Schemas['CampaignSummary']
export type Campaign = Schemas['Campaign']
export type Listing = Schemas['Listing']
export type Visibility = Schemas['Visibility']
export type Seat = Schemas['Seat']
export type CampaignSessions = Schemas['CampaignSessions']
export type CampaignTable = Schemas['CampaignTable']
export type PastSession = Schemas['PastSession']
export type Recap = Schemas['Recap']
export type Session = Schemas['Session']
export type Poll = Schemas['Poll']
export type PollDate = Schemas['PollDate']
export type PublicCampaign = Schemas['PublicCampaign']
/** A linked campaign as a game site keeps it: whole, and taken only over one with a lower `number`. */
export type CampaignCopy = Schemas['CampaignCopy']
/** Somebody on a {@link CampaignCopy}; a site finds their account with `kithNames` (`kithtown/worker/kith`). */
export type CampaignPerson = Schemas['CampaignPerson']
/** What a site asks Kith to change about a linked campaign. */
export type CampaignChange = Schemas['CampaignChange']
export type CampaignChanged = Schemas['CampaignChanged']
/** What `KithSite.link` is asked, and answers. */
export type SiteLinkAsk = Schemas['SiteLinkAsk']
export type SiteLinkAnswer = Schemas['SiteLinkAnswer']
/** What `KithSite.campaign` answers a {@link CampaignCopy} with. */
export type CopyAnswer = Schemas['CopyAnswer']
export type ErrorBody = Schemas['Error']
export type ErrorCode = ErrorBody['error']['code']

type Method = 'get' | 'put' | 'post' | 'delete'
/** The 200 answer of a route, as the contract says. */
export type Answer<P extends keyof paths, M extends Method> = paths[P][M] extends {
  responses: { 200: { content: { 'application/json': infer T } } }
}
  ? T
  : never
/** The JSON body a route takes. */
export type Body<P extends keyof paths, M extends Method> = paths[P][M] extends {
  requestBody: { content: { 'application/json': infer B } }
}
  ? B
  : never

/** Every refusal Kith gives, in the one shape `/v1` answers with. */
export class KithError extends Error {
  readonly status: number
  readonly code: ErrorCode

  constructor(status: number, code: ErrorCode, message: string) {
    super(message)
    this.name = 'KithError'
    this.status = status
    this.code = code
  }
}

interface KithClientOptions {
  /** Where `/v1` is. Default `https://kith.town/api/v1`; `/api/v1` on kith.town itself. */
  baseUrl?: string
  /** A fetch to call it with: a service binding's, or a test's. Default the global fetch. */
  fetch?: (request: Request) => Promise<Response>
  /** Sent with every request, such as a token once Kith takes one. */
  headers?: Record<string, string>
  /** `include` to send the cookie to another origin from a page; a page's own origin sends it anyway. */
  credentials?: 'omit' | 'same-origin' | 'include'
}

/** Kith's `/v1` for one caller. Each method answers what the contract says, or throws a `KithError`. */
export interface KithClient {
  /** Who you are, and your circles with your role in each. */
  me(): Promise<Answer<'/me', 'get'>>
  circle(id: string): Promise<Answer<'/circles/{id}', 'get'>>
  /** Every session on your calendar for the next six weeks. */
  agenda(): Promise<Answer<'/me/agenda', 'get'>>
  campaigns(): Promise<Answer<'/campaigns', 'get'>>
  campaign(id: string): Promise<Answer<'/campaigns/{id}', 'get'>>
  roster(campaignId: string): Promise<Answer<'/campaigns/{id}/roster', 'get'>>
  campaignSessions(campaignId: string): Promise<Answer<'/campaigns/{id}/sessions', 'get'>>
  /** The campaign and its sessions in one read. */
  campaignTable(campaignId: string): Promise<Answer<'/campaigns/{id}/table', 'get'>>
  session(id: string): Promise<Answer<'/sessions/{id}', 'get'>>
  poll(id: string): Promise<Answer<'/polls/{id}', 'get'>>
  /** Say whether you can make a session, with a line beside it if you like. */
  rsvp(
    sessionId: string,
    body: Body<'/sessions/{id}/rsvp', 'put'>
  ): Promise<Answer<'/sessions/{id}/rsvp', 'put'>>
  /** The dates you can make on a poll, all at once. */
  answerPoll(
    pollId: string,
    body: Body<'/polls/{id}/response', 'put'>
  ): Promise<Answer<'/polls/{id}/response', 'put'>>
  /** The campaigns running or signing up, as a stranger sees them: the same for every caller. */
  directory(): Promise<Answer<'/directory/campaigns', 'get'>>
  /**
   * Press the stop sign for a game (a campaign by its id): Kith records it, posts
   * the alert in the campaign's own Discord channel (`channel`, when it has one), tells its GM alone
   * who it was, and puts it up on every game site the campaign is linked to. No reason
   * is asked. `id` is the caller's own for the press; the answer's `id` is
   * another where a press of theirs a moment before still stands for it.
   */
  stop(slug: string, id?: string): Promise<Answer<'/homes/{slug}/stop', 'post'>>
  /** The stop sign as it is now: `null` while it is down. `by` is there for the campaign's GM alone. */
  stopSign(slug: string): Promise<Answer<'/homes/{slug}/stop', 'get'>>
  /**
   * Take the stop sign down, everywhere: the GM, or the one person who pressed it.
   * With `ids`, only those presses; one made since stays up.
   */
  resume(slug: string, ids?: readonly string[]): Promise<Answer<'/homes/{slug}/stop/lift', 'post'>>
  /** What stays out of a campaign you are in, or out of view: never who asked. Not through a token. */
  lines(slug: string): Promise<Answer<'/homes/{slug}/lines', 'get'>>
  /** Add a line or a veil; its GM is told there is one, and nobody whose it is. */
  addLine(
    slug: string,
    body: Body<'/homes/{slug}/lines', 'post'>
  ): Promise<Answer<'/homes/{slug}/lines', 'post'>>
  /** Say one another way, or make it the other kind, for the campaign's GM. */
  changeLine(
    slug: string,
    id: string,
    body: Body<'/homes/{slug}/lines/{id}', 'put'>
  ): Promise<Answer<'/homes/{slug}/lines/{id}', 'put'>>
  /** Take one off, for the campaign's GM. */
  removeLine(slug: string, id: string): Promise<Answer<'/homes/{slug}/lines/{id}', 'delete'>>
  /**
   * The wiki of a campaign you are in, as you may read it: every page, or those a search finds.
   * Its writes are anybody's in the campaign, but a character's page is its player's and the GM's,
   * and hiding and deleting are the GM's. Not through a token.
   */
  wiki(slug: string, search?: string): Promise<Answer<'/homes/{slug}/wiki', 'get'>>
  wikiPage(slug: string, page: string): Promise<Answer<'/homes/{slug}/wiki/{page}', 'get'>>
  addWikiPage(slug: string, body: Body<'/homes/{slug}/wiki', 'post'>): Promise<WikiSaved>
  /** Change a page, naming the save it was begun from: `conflict` when somebody has saved it since. */
  saveWikiPage(
    slug: string,
    page: string,
    body: Body<'/homes/{slug}/wiki/{page}', 'put'>
  ): Promise<WikiSaved>
  hideWikiPage(slug: string, page: string, hidden: boolean): Promise<WikiSaved>
  removeWikiPage(
    slug: string,
    page: string,
    from: Body<'/homes/{slug}/wiki/{page}', 'delete'>
  ): Promise<Answer<'/homes/{slug}/wiki/{page}', 'delete'>>
  /** Every save of a page, newest first. */
  wikiHistory(
    slug: string,
    page: string
  ): Promise<Answer<'/homes/{slug}/wiki/{page}/history', 'get'>>
  /** A page as one save left it. */
  wikiEdit(
    slug: string,
    page: string,
    edit: number
  ): Promise<Answer<'/homes/{slug}/wiki/{page}/history/{edit}', 'get'>>
  /** Put a page back as one save left it. */
  putWikiBack(
    slug: string,
    page: string,
    edit: number,
    from: Body<'/homes/{slug}/wiki/{page}/history/{edit}', 'post'>
  ): Promise<WikiSaved>
  /** Keep a picture for a page; the answer is its address on Kith.town, `/media/<key>`. */
  wikiPicture(slug: string, picture: ArrayBuffer, type: string): Promise<{ url: string }>
  /** The codes of conduct a campaign goes by: its own, and its GMs'. */
  conduct(slug: string): Promise<Answer<'/homes/{slug}/conduct', 'get'>>
  /** Leave its GM a suggestion, with your name or without. */
  suggest(
    slug: string,
    body: { body: string; anonymous: boolean }
  ): Promise<Answer<'/homes/{slug}/suggestions', 'post'>>
  /**
   * Your own character on a campaign (by its id) whose roster you play on: its
   * name, and a sheet link and a line about it if you like. Kith shows it beside
   * you on the roster; `forbidden` when you aren't a player there.
   */
  character(
    slug: string,
    body: Body<'/homes/{slug}/character', 'put'>
  ): Promise<Answer<'/homes/{slug}/character', 'put'>>
  /**
   * A game site's own invite, followed there: seat its player (the viewer) at
   * the Kith table (by its id) its campaign is linked to. Only through the
   * site's gateway (`kithGateway`); Kith asks the site's `KithSite.seated`
   * first. Seating somebody already seated changes nothing. `invited: true`
   * when they followed that invite just now. `false` when only their page there
   * opened: somebody who has left the campaign on Kith is then a `conflict`,
   * not seated again. Unset, Kith guesses which.
   */
  seat(
    campaignId: string,
    body?: { invited?: boolean }
  ): Promise<Answer<'/campaigns/{id}/seat', 'put'>>
  /**
   * Give up your player's seat at a campaign (by its id), or your place among
   * its signups; it goes from every game site linked to it too. Through a
   * site's gateway, call it once they are off your own game. `removed: true`
   * there says your game's GM took them off: Kith asks your `KithSite.seated`
   * who that is, and its own invite no longer seats them. `leftAt` (Unix seconds)
   * is when they left, for a leaving told late: `conflict` when they have taken a
   * place on Kith since. `not_found` when they
   * weren't on it, `conflict` for whoever runs it, one that has ended, or somebody
   * your site still seats under any name of theirs.
   */
  leave(
    campaignId: string,
    body?: Body<'/campaigns/{id}/leave', 'post'>
  ): Promise<Answer<'/campaigns/{id}/leave', 'post'>>
  /**
   * Gateway only, as the GM who made it: a campaign made on your site gets its
   * Kith side, a table in the GM's own circle that Kith links to the
   * campaign (at once if they have signed in to Kith, else at their first
   * sign-in). Asked again for the same `siteCampaignId`, the same table; a
   * `conflict` when another GM's table already stands for it. The one write
   * the gateway takes beyond a player's own answers. Call it after the
   * campaign is saved on your site: Kith may ask your site to link it at once.
   */
  siteCampaign(body: SiteCampaignBody): Promise<SiteCampaignAnswer>
  /**
   * Gateway only: the tables the viewer runs on Kith that no game site has yet,
   * newest first. Offer them when they start a campaign on your site, and send
   * the one they pick as `siteCampaign`'s `campaignId`.
   */
  tablesToLink(): Promise<TablesToLink>
  /**
   * Gateway only, as somebody deleting their account on your site: their
   * characters from there go from Kith, at every table. Those are the ones
   * linking to a sheet on your site, and those with no link that carry one of
   * `names`, their characters' names on your site. Their seats stay, and so
   * does any other character. Call it before your site deletes anything.
   */
  forgetCharacters(names: readonly string[]): Promise<void>
  /**
   * Gateway only, as the GM who deleted your site's campaign linked to the
   * Kith campaign `campaignId`: Kith's goes too if it never met and has no
   * date (`removed`), else its GM is asked on Kith whether to conclude it
   * (`asked`), and one they don't run, or your sister site still plays, is
   * `kept`. Call it once your campaign is gone.
   */
  siteCampaignGone(campaignId: string): Promise<SiteCampaignGoneAnswer>
  /**
   * Gateway only, as the GM who renamed your site's campaign or handed it to
   * another GM: Kith holds both, so call it first and change your copy once it
   * answers `changed`. `none` when Kith has no campaign of theirs for it, and the
   * change is your site's alone. Refused, so change nothing either: `unknown-gm`
   * when Kith can't name the new GM, `elsewhere` when a campaign with a new GM is
   * another game site's too, `later` when that site can't say just now or another
   * change got there first (a name sent with the new GM may have been taken then,
   * and your site is told it): ask them to try again. Don't send a new GM while
   * another campaign of your own site is linked to it: Kith doesn't check that.
   */
  siteCampaignChanged(change: SiteCampaignChange): Promise<SiteCampaignChangedAnswer>
  /**
   * Gateway only: the newest copy of a linked campaign, by its copy's `link`, for a
   * site's nightly check. `holds` is the number the site has. `not_found` once it is
   * no longer linked.
   */
  campaignCopy(link: string, holds?: number): Promise<CampaignCopy>
  /**
   * Gateway only, as whoever asks for it: a change to a linked campaign, by its
   * copy's `link`. Ask it before changing anything on your site, then keep the copy
   * it answers. `askKithChange` (`kithtown/worker/kith`) puts every way it can fail into words.
   */
  changeCampaign(link: string, change: CampaignChange): Promise<CampaignChanged>
}

/** Where a page of a campaign's wiki is, once it is saved. */
export type WikiSaved = Answer<'/homes/{slug}/wiki/{page}', 'put'>

/** A game site's own campaign, as `siteCampaign` sends it. */
export interface SiteCampaignBody {
  /** The site's own id for it: a Game id on salvageunion.io, a campaign id on Duality.town. */
  readonly siteCampaignId: string
  readonly name: string
  /**
   * A table they already have on Kith, from `tablesToLink`, to be its Kith side;
   * left out, Kith makes one. A `conflict` when it can't be any more.
   */
  readonly campaignId?: string
  /** What your site has of it, once it keeps copies (`KithSite.campaign`): the answer then has the first. */
  readonly site?: NonNullable<Schemas['SiteCampaignStart']['site']>
}

/** The tables somebody may link a new site campaign to. */
export interface TablesToLink {
  readonly campaigns: readonly { readonly campaignId: string; readonly name: string }[]
}

/** What became of the Kith campaign of one deleted on its site. */
export interface SiteCampaignGoneAnswer {
  readonly outcome: 'removed' | 'asked' | 'kept'
}

/** What a GM changed about your site's campaign, for `siteCampaignChanged`. */
export interface SiteCampaignChange {
  /** The site's own id for it, as `siteCampaign` sent it. */
  readonly siteCampaignId: string
  /** The Kith campaign it is linked to, when it is. */
  readonly campaignId?: string
  readonly name?: string
  /** Who runs it from now on: their Discord id, or `account:<id>`. */
  readonly gm?: string
}

export interface SiteCampaignChangedAnswer {
  readonly outcome: 'changed' | 'none' | 'unknown-gm' | 'elsewhere' | 'later'
}

/** The Kith table that stands for a site's campaign. */
export interface SiteCampaignAnswer {
  readonly campaignId: string
  /** The first copy; none for a GM who has never signed in to Kith, whose campaign stays your site's for now. */
  readonly copy?: CampaignCopy
}

const DEFAULT_BASE = `${KITH_SITE}/api/v1`
/** What a refusal means when it comes from something in front of Kith, with no body of Kith's. */
const BY_STATUS: Partial<Record<number, ErrorCode>> = {
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  415: 'unsupported',
  429: 'rate_limited'
}
const CODES: readonly ErrorCode[] = [
  'invalid',
  'unauthenticated',
  'forbidden',
  'not_found',
  'conflict',
  'unsupported',
  'rate_limited',
  'internal'
]

/** A service binding to Kith's KithGateway entrypoint, as a Worker sees it. */
export interface KithBinding {
  fetch(request: Request): Promise<Response>
}

/**
 * The header the gateway reads the signed-in person from: their Discord id, or `account:<id>` without Discord.
 * @internal
 */
export const KITH_VIEWER_HEADER = 'kith-viewer'

/**
 * Kith's `/v1` through the KithGateway service binding, for a sister site's
 * Worker, as the person it signed in (`viewer`: their Discord id, or `account:<id>`;
 * leave it out for what anybody may read). The gateway answers what a player reads and
 * a player's own answers; running a table stays on kith.town.
 */
export function kithGateway(binding: KithBinding, viewer?: string): KithClient {
  return kithClient({
    baseUrl: 'https://kith/v1',
    fetch: request => binding.fetch(request),
    // An empty id goes through, so the gateway refuses it rather than reading it as nobody.
    ...(viewer !== undefined ? { headers: { [KITH_VIEWER_HEADER]: viewer } } : {})
  })
}

/** @internal */
export function kithClient(options: KithClientOptions = {}): KithClient {
  const given = (options.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, '')
  // A relative base (`/api/v1`) is the page's own origin, as fetch would read it; off a page there is none.
  const page = (globalThis as { location?: { origin: string } }).location?.origin
  if (!/^https?:/.test(given) && !page) {
    throw new TypeError(
      `kithClient: a relative baseUrl (${given}) needs a page to be relative to; give a full URL.`
    )
  }
  const base = /^https?:/.test(given) ? given : `${page}/${given.replace(/^\/+/, '')}`
  const send = options.fetch ?? ((request: Request) => fetch(request))
  const id = (value: string): string => encodeURIComponent(value)

  async function call<T>(
    method: 'GET' | 'PUT' | 'POST' | 'DELETE',
    path: string,
    body?: unknown
  ): Promise<T> {
    const headers = new Headers(options.headers)
    headers.set('accept', 'application/json')
    const file = body instanceof Blob
    if (body !== undefined) headers.set('content-type', file ? body.type : 'application/json')
    const response = await send(
      new Request(`${base}${path}`, {
        method,
        headers,
        // Only when asked: a Worker's Request has historically refused the field.
        ...(options.credentials ? { credentials: options.credentials } : {}),
        ...(body === undefined ? {} : { body: file ? body : JSON.stringify(body) })
      })
    )
    const text = await response.text()
    let parsed: unknown
    try {
      parsed = text ? JSON.parse(text) : undefined
    } catch {
      parsed = undefined
    }
    if (!response.ok) throw refusal(response.status, parsed)
    return parsed as T
  }

  return {
    me: () => call('GET', '/me'),
    circle: circleId => call('GET', `/circles/${id(circleId)}`),
    agenda: () => call('GET', '/me/agenda'),
    campaigns: () => call('GET', '/campaigns'),
    campaign: campaignId => call('GET', `/campaigns/${id(campaignId)}`),
    roster: campaignId => call('GET', `/campaigns/${id(campaignId)}/roster`),
    campaignSessions: campaignId => call('GET', `/campaigns/${id(campaignId)}/sessions`),
    campaignTable: campaignId => call('GET', `/campaigns/${id(campaignId)}/table`),
    session: sessionId => call('GET', `/sessions/${id(sessionId)}`),
    poll: pollId => call('GET', `/polls/${id(pollId)}`),
    rsvp: (sessionId, body) => call('PUT', `/sessions/${id(sessionId)}/rsvp`, body),
    answerPoll: (pollId, body) => call('PUT', `/polls/${id(pollId)}/response`, body),
    directory: () => call('GET', '/directory/campaigns'),
    stop: (slug, press) =>
      call('POST', `/homes/${id(slug)}/stop`, press === undefined ? {} : { id: press }),
    stopSign: slug => call('GET', `/homes/${id(slug)}/stop`),
    resume: (slug, ids) =>
      call('POST', `/homes/${id(slug)}/stop/lift`, ids === undefined ? {} : { ids }),
    lines: slug => call('GET', `/homes/${id(slug)}/lines`),
    addLine: (slug, body) => call('POST', `/homes/${id(slug)}/lines`, body),
    changeLine: (slug, line, body) => call('PUT', `/homes/${id(slug)}/lines/${id(line)}`, body),
    removeLine: (slug, line) => call('DELETE', `/homes/${id(slug)}/lines/${id(line)}`, {}),
    wiki: (slug, search) =>
      call('GET', `/homes/${id(slug)}/wiki${search ? `?q=${id(search)}` : ''}`),
    wikiPage: (slug, page) => call('GET', `/homes/${id(slug)}/wiki/${id(page)}`),
    addWikiPage: (slug, body) => call('POST', `/homes/${id(slug)}/wiki`, body),
    saveWikiPage: (slug, page, body) => call('PUT', `/homes/${id(slug)}/wiki/${id(page)}`, body),
    hideWikiPage: (slug, page, hidden) =>
      call('PUT', `/homes/${id(slug)}/wiki/${id(page)}/hidden`, { hidden }),
    removeWikiPage: (slug, page, from) =>
      call('DELETE', `/homes/${id(slug)}/wiki/${id(page)}`, from),
    wikiHistory: (slug, page) => call('GET', `/homes/${id(slug)}/wiki/${id(page)}/history`),
    wikiEdit: (slug, page, edit) =>
      call('GET', `/homes/${id(slug)}/wiki/${id(page)}/history/${edit}`),
    putWikiBack: (slug, page, edit, from) =>
      call('POST', `/homes/${id(slug)}/wiki/${id(page)}/history/${edit}`, from),
    wikiPicture: (slug, picture, type) =>
      call('POST', `/homes/${id(slug)}/wiki-pictures`, new Blob([picture], { type })),
    conduct: slug => call('GET', `/homes/${id(slug)}/conduct`),
    suggest: (slug, body) => call('POST', `/homes/${id(slug)}/suggestions`, body),
    character: (slug, body) => call('PUT', `/homes/${id(slug)}/character`, body),
    siteCampaign: body => call('POST', '/site-campaigns', body),
    tablesToLink: () => call('GET', '/site-campaigns'),
    forgetCharacters: names => call('POST', '/forget-characters', { names }),
    siteCampaignGone: campaignId => call('POST', '/site-campaign-gone', { campaignId }),
    siteCampaignChanged: change => call('POST', '/site-campaign-changed', change),
    campaignCopy: (link, holds) =>
      call('GET', `/site-campaigns/${id(link)}${holds === undefined ? '' : `?holds=${holds}`}`),
    changeCampaign: (link, change) => call('POST', `/site-campaigns/${id(link)}/changes`, change),
    seat: (campaignId, body = {}) => call('PUT', `/campaigns/${id(campaignId)}/seat`, body),
    leave: (campaignId, body = {}) => call('POST', `/campaigns/${id(campaignId)}/leave`, body)
  }
}

/** A refusal as a `KithError`, whatever came back: the contract's shape, or something else in the way. */
function refusal(status: number, parsed: unknown): KithError {
  if (parsed && typeof parsed === 'object' && 'error' in parsed) {
    const error = parsed.error
    if (error && typeof error === 'object' && 'code' in error && 'message' in error) {
      const code = CODES.find(c => c === error.code)
      if (code && typeof error.message === 'string')
        return new KithError(status, code, error.message)
    }
  }
  return new KithError(
    status,
    BY_STATUS[status] ?? (status >= 500 ? 'internal' : 'invalid'),
    `Kith.town answered ${status}.`
  )
}

export type { KithChannel, ManagedTable, ManagedTableMissing } from './managed'
export { kithCampaignId, managedTable, readManagedTable } from './managed'
