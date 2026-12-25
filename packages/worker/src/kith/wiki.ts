// A campaign's wiki on a game site (see ./index.ts): what <st-wiki>'s door (`wikiDoor`,
// `kithtown/kith/ui/wiki`) asks the site's Worker, answered.
//
// Kith.town keeps all of it, and says who may read and change what. A site finds who is asking,
// that they are in the campaign, and passes the request on; it keeps nothing.
import type { KithBinding, KithClient } from '@kithtown/client'
import type { WikiAnswers, WikiAsk, WikiFrom, WikiMention, WikiWriting } from '@kithtown/core/kith'
import { KITH_SITE, WIKI_PICTURE_BYTES, WIKI_PICTURE_TYPES } from '@kithtown/core/kith'
import { siteGateway } from './gateway'
import { KithRefusal, passOn } from './refusal'

export interface KithWikiOptions {
  readonly kith: KithBinding | undefined
  /** Who is asking, as the site signed them in: their Discord id, or `account:<id>`. */
  readonly viewer: string
  /** The Kith campaign the site's own is linked to; null for one that isn't. */
  readonly campaignId: string | null
  /** What the site calls whoever runs a campaign. Defaults to "GM". */
  readonly runner?: string
}

/** The longest ask: a page's words twice and its notes, each character escaped. */
const ASK_BYTES = 1024 * 1024
/** A picture takes longer to hand on than a call's own time. */
const PICTURE_MS = 30_000

const say = (status: number, errorMessage: string): Response => answer({ errorMessage }, status)
const answer = (body: unknown, status = 200): Response =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

/**
 * Answers a `POST` from `wikiDoor`: an ask (`WikiAsk`) as JSON, or a picture as itself. `{ wiki }`,
 * or `{ errorMessage }` for the reader. The site has checked first that the request is from its own
 * page, and that whoever is asking is in the campaign there.
 */
export async function answerKithWiki(
  request: Request,
  { kith, viewer, campaignId, runner = 'GM' }: KithWikiOptions
): Promise<Response> {
  const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  const picture = WIKI_PICTURE_TYPES.some(one => one === type)
  if (!picture && type !== 'application/json')
    return say(415, 'Kith.town keeps PNG, JPEG, WebP, GIF and AVIF pictures.')
  const most = picture ? WIKI_PICTURE_BYTES : ASK_BYTES
  const tooBig = picture ? 'That picture is over 10 MB.' : 'That page is too long to save.'
  if (Number(request.headers.get('content-length') ?? 0) > most) return say(413, tooBig)
  const sent = await request.arrayBuffer()
  if (sent.byteLength > most) return say(413, tooBig)
  const ask = picture ? null : askOf(sent)
  if (ask === undefined) return say(400, 'That isn’t something the wiki can do.')

  if (campaignId === null)
    return ask?.act === 'list'
      ? answer({ wiki: null })
      : say(404, 'This campaign isn’t on Kith.town, which keeps its wiki.')
  if (kith === undefined) return say(503, AWAY)
  try {
    if (ask === null) {
      const client = siteGateway(kith, viewer, PICTURE_MS)
      const { url } = await client.wikiPicture(campaignId, sent, type)
      return answer({ wiki: { url: whole(url) } })
    }
    return answer({ wiki: await done(siteGateway(kith, viewer), campaignId, ask) })
  } catch (error) {
    const no = error instanceof KithRefusal ? error : passOn(error)
    if (no.code !== 'kith') return say(503, AWAY)
    // Never Kith.town's "Sign in first" to somebody signed in here, whom it has never met.
    if (no.status === 401)
      return say(
        404,
        `Kith.town doesn’t have you in this campaign yet: ask your ${runner} for its invite.`
      )
    return say(no.status, runner === 'GM' ? no.message : no.message.replace(/\bGM\b/g, runner))
  }
}

const AWAY = 'Kith.town can’t be reached just now. Try again in a moment.'

/** A picture Kith.town serves, by its whole address, and back again. */
const whole = <Url extends string | null>(url: Url): Url =>
  (url?.startsWith('/') ? `${KITH_SITE}${url}` : url) as Url
const onKith = (url: string | null): string | null =>
  url?.startsWith(`${KITH_SITE}/`) ? url.slice(KITH_SITE.length) : url

async function done(
  client: KithClient,
  id: string,
  ask: WikiAsk
): Promise<WikiAnswers[WikiAsk['act']]> {
  switch (ask.act) {
    case 'list': {
      const { pages, mayRun, namesakes } = await client.wiki(id, ask.q)
      return { pages: pages.map(withPicture), mayRun, namesakes }
    }
    case 'page': {
      const page = await client.wikiPage(id, ask.page)
      const recaps = `${KITH_SITE}/games/${encodeURIComponent(id)}/sessions#past-`
      return {
        ...withPicture(page),
        mentions: page.mentions.map(
          (one): WikiMention =>
            one.in === 'recap'
              ? { ...one, url: `${recaps}${encodeURIComponent(one.sessionId)}` }
              : one
        )
      }
    }
    case 'history':
      return client.wikiHistory(id, ask.page)
    case 'edit':
      return withPicture(await client.wikiEdit(id, ask.page, ask.edit))
    case 'add':
      return client.addWikiPage(id, ask.words)
    case 'save':
      return client.saveWikiPage(id, ask.page, { ...ask.words, ...ask.from, given: ask.given })
    case 'hide':
      return client.hideWikiPage(id, ask.page, ask.hidden)
    case 'remove': {
      const { id: which, version } = ask.from
      return client.removeWikiPage(id, ask.page, { id: which, version })
    }
    case 'back':
      return client.putWikiBack(id, ask.page, ask.edit, ask.from)
  }
}

const withPicture = <Page extends { pictureUrl: string | null }>(page: Page): Page => ({
  ...page,
  pictureUrl: whole(page.pictureUrl)
})

type Sent = Readonly<Record<string, unknown>>
const isSent = (value: unknown): value is Sent =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** The ask a page sent, checked as far as where it goes; Kith.town checks what it says. */
function askOf(sent: ArrayBuffer): WikiAsk | undefined {
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder().decode(sent))
  } catch {
    return undefined
  }
  if (!isSent(raw)) return undefined
  const { act, q } = raw
  if (act === 'list') return typeof q === 'string' && q ? { act, q: q.slice(0, 100) } : { act }
  const words = wordsOf(raw.words)
  if (act === 'add') return words && { act, words }
  // `.` and `..` would be read as a path of their own.
  const page = typeof raw.page === 'string' && !/^\.{0,2}$/.test(raw.page) ? raw.page : undefined
  if (page === undefined) return undefined
  if (act === 'page' || act === 'history') return { act, page }
  const { given, hidden } = raw
  if (act === 'hide') return typeof hidden === 'boolean' ? { act, page, hidden } : undefined
  const from = fromOf(raw.from)
  if (act === 'remove') return from && { act, page, from }
  if (act === 'save')
    return words && from && typeof given === 'string'
      ? { act, page, words, from, given }
      : undefined
  const edit = Number.isSafeInteger(raw.edit) ? (raw.edit as number) : undefined
  if (edit === undefined) return undefined
  if (act === 'edit') return { act, page, edit }
  return act === 'back' && from ? { act, page, edit, from } : undefined
}

function wordsOf(raw: unknown): WikiWriting | undefined {
  if (!isSent(raw)) return undefined
  const { title, kind, summary, body, pictureUrl, gmNotes, hidden } = raw
  if (
    typeof title !== 'string' ||
    typeof kind !== 'string' ||
    typeof summary !== 'string' ||
    typeof body !== 'string' ||
    (pictureUrl !== null && typeof pictureUrl !== 'string')
  )
    return undefined
  return {
    title,
    kind,
    summary,
    body,
    pictureUrl: onKith(pictureUrl),
    ...(typeof gmNotes === 'string' ? { gmNotes } : {}),
    ...(typeof hidden === 'boolean' ? { hidden } : {})
  }
}

function fromOf(raw: unknown): WikiFrom | undefined {
  if (!isSent(raw)) return undefined
  const { id, version, notesVersion } = raw
  if (typeof id !== 'string' || typeof version !== 'string') return undefined
  return { id, version, ...(typeof notesVersion === 'string' ? { notesVersion } : {}) }
}
