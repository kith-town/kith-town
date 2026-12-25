import type { Answer, WikiSaved } from './index'
import { json, refuse } from './testing-answers'

type Page = Answer<'/homes/{slug}/wiki/{page}', 'get'>
type List = Answer<'/homes/{slug}/wiki', 'get'>

/** A page of the campaign's wiki as a fake Kith keeps it: whole, its GM's part too. */
export type FakeWikiPage = Pick<
  Page,
  'id' | 'slug' | 'title' | 'kind' | 'summary' | 'body' | 'pictureUrl' | 'hidden' | 'version'
> & { gmNotes: string }

interface Asked {
  /** `GET /homes/c1/wiki/oda`, less what comes before its wiki: `GET /oda`. */
  route: string
  viewer: string
  gm: boolean
  sent: unknown
  pages: FakeWikiPage[]
}

const TEXTS = ['title', 'kind', 'summary', 'body'] as const

/** What Kith answers about the wiki to somebody in the campaign (`./testing.ts`), changing `pages`. */
export function wikiAnswer({ route, viewer, gm, sent, pages }: Asked): Response {
  const [method = '', path = ''] = route.split(' ')
  if (method === 'POST' && path === '-pictures') return json({ url: '/media/fake.png' }, 201)
  const [, slug, part, edit] = path.split('/')
  const said = (sent ?? {}) as Partial<FakeWikiPage>
  const seen = pages.filter(page => gm || !page.hidden)
  const taken = (title: string, but?: string): boolean =>
    seen.some(page => page.id !== but && page.title.toLowerCase() === title.toLowerCase())

  if (slug === undefined) {
    if (method === 'GET') return json<List>({ pages: seen.map(rowOf), mayRun: gm, namesakes: [] })
    if (method !== 'POST') return refuse(404, 'not_found')
    if (!TEXTS.every(key => typeof said[key] === 'string') || !said.title?.trim())
      return refuse(400, 'invalid')
    if (taken(said.title)) return refuse(409, 'conflict')
    const at = said.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    pages.push({
      id: crypto.randomUUID(),
      slug: at,
      title: said.title,
      kind: said.kind ?? 'npc',
      summary: said.summary ?? '',
      body: said.body ?? '',
      pictureUrl: said.pictureUrl ?? null,
      gmNotes: gm ? (said.gmNotes ?? '') : '',
      hidden: gm && said.hidden === true,
      version: crypto.randomUUID()
    })
    return json<WikiSaved>({ slug: at }, 201)
  }

  const page = seen.find(one => (said.id === undefined ? one.slug === slug : one.id === said.id))
  if (page === undefined) return refuse(404, 'not_found')
  const saved = (change: Partial<FakeWikiPage>): Response => {
    Object.assign(page, change, { version: crypto.randomUUID() })
    return json<WikiSaved>({ slug: page.slug })
  }
  if (method === 'GET' && part === undefined)
    return json<Page>({
      ...rowOf(page),
      id: page.id,
      body: page.body,
      gmNotes: gm ? page.gmNotes : null,
      version: page.version,
      notesVersion: gm ? 'n1' : null,
      changedBy: null,
      changedAt: null,
      sheetUrl: null,
      played: false,
      mayWrite: true,
      mayRun: gm,
      mentions: []
    })
  if (method === 'GET' && part === 'history' && edit === undefined)
    return json<Answer<'/homes/{slug}/wiki/{page}/history', 'get'>>({
      edits: [
        {
          id: 1,
          by: { id: viewer, name: viewer, avatarUrl: null },
          at: 0,
          gmOnly: page.hidden,
          notesChanged: false,
          current: true
        }
      ]
    })
  if (method === 'GET' && part === 'history') {
    const { title, kind, summary, body, pictureUrl, gmNotes } = page
    return json<Answer<'/homes/{slug}/wiki/{page}/history/{edit}', 'get'>>({
      title,
      kind,
      summary,
      body,
      pictureUrl,
      gmNotes: gm ? gmNotes : null
    })
  }
  if (method === 'PUT' && part === 'hidden')
    return gm ? saved({ hidden: said.hidden === true }) : refuse(403, 'forbidden')
  if (method === 'DELETE' && !gm) return refuse(403, 'forbidden')
  if (said.version !== page.version) return refuse(409, 'conflict')
  if (method === 'DELETE') {
    pages.splice(pages.indexOf(page), 1)
    return json<Answer<'/homes/{slug}/wiki/{page}', 'delete'>>({ ok: true })
  }
  if (method === 'POST' && part === 'history') return saved({})
  if (method !== 'PUT' || part !== undefined) return refuse(404, 'not_found')
  const { title = page.title, kind = page.kind, summary = '', body = '', pictureUrl = null } = said
  if (taken(title, page.id)) return refuse(409, 'conflict')
  return saved({
    title,
    kind,
    summary,
    body,
    pictureUrl,
    ...(gm ? { gmNotes: said.gmNotes ?? page.gmNotes, hidden: said.hidden ?? page.hidden } : {})
  })
}

const rowOf = (page: FakeWikiPage): List['pages'][number] => ({
  slug: page.slug,
  title: page.title,
  oldTitles: [],
  kind: page.kind,
  summary: page.summary,
  pictureUrl: page.pictureUrl,
  hidden: page.hidden,
  player: null,
  noCharacter: false
})
