import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { MEDIA_KEY } from '../cms/client.ts'
import { db, schema } from '../db/index.ts'
import { wikiEdits, wikiPages } from '../db/wiki-tables.ts'
import type { Env } from '../env.ts'
import type { PersonId } from '../people.ts'
import {
  KINDS,
  WIKI_LIMITS,
  linksIn,
  nameKey,
  quoteOf,
  sameName,
  withLinksBack,
  withoutLinks
} from '../wiki-words.ts'
import { hasLines } from './lines.ts'
import { personFrom, type Person } from './people.ts'
import { followParty } from './wiki-characters.ts'
import {
  type Database,
  NO_CHARACTER,
  type OfCampaign,
  type Reader,
  type WikiPage,
  addressFor,
  leads,
  readerOf,
  slugFor,
  together,
  withOldTitle,
  wordsFor
} from './wiki-pages.ts'

/** The wiki as this person may read it, with the party's pages. Undefined for somebody not in the campaign. */
export async function wikiFor(
  env: Env,
  campaign: OfCampaign,
  person: PersonId
): Promise<Reader | undefined> {
  const [inIt, gm] = await Promise.all([
    hasLines(env, campaign, person),
    leads(env, campaign.id, campaign.circleId, person)
  ])
  if (!inIt) return undefined
  const { rows, playing } = await followParty(env, campaign.id)
  return readerOf(campaign.id, person, gm, rows, playing)
}

export const pageAt = (reader: Reader, slug: string) =>
  reader.pages.find(page => page.slug === slug)
/** The page a change was begun on. A hidden one's address goes to a player's new page of that name, so its id says. */
export const begunOn = (reader: Reader, { id }: { id: string }) =>
  reader.pages.find(page => page.id === id)

/** A character's page is its player's and the GM's to write; any other is everybody's. */
export const mayWrite = (reader: Reader, page: WikiPage) =>
  reader.gm || page.playerId === null || page.playerId === reader.person

export interface PageRow {
  slug: string
  title: string
  /** What it was called before: links written then still lead here. */
  oldTitles: string[]
  kind: string
  summary: string
  pictureUrl: string | null
  hidden: boolean
  /** On a character's page, who plays them. */
  player: Person | null
  /** That player has no character yet, so the page has their own name. */
  noCharacter: boolean
  /** The game site that couldn't say whom they play just now, by its name. */
  characterAway?: string
}

export async function peopleOf(env: Env, ids: (PersonId | null)[]): Promise<Map<string, Person>> {
  const wanted = new Set(ids.filter(id => id !== null))
  if (wanted.size === 0) return new Map()
  // As one list, since D1 binds a hundred values at most.
  const rows = await db(env)
    .select()
    .from(schema.users)
    .where(sql`${schema.users.id} IN (SELECT value FROM json_each(${JSON.stringify([...wanted])}))`)
    .all()
  return new Map(rows.map(row => [row.id, personFrom(row)]))
}

const rowOf = (reader: Reader, page: WikiPage, people: Map<string, Person>): PageRow => {
  const playing = reader.playing.get(page.id)
  return {
    slug: page.slug,
    title: page.title,
    oldTitles: page.oldTitles
      .filter(old => (reader.gm || !old.gm) && !sameName(old.title, page.title))
      .map(old => old.title),
    kind: page.kind,
    summary: page.summary,
    pictureUrl: page.pictureUrl,
    hidden: page.hidden === 1,
    player: (page.playerId && people.get(page.playerId)) || null,
    noCharacter: page.sheetMark === NO_CHARACTER && playing !== undefined && !playing.away,
    ...(playing?.away ? { characterAway: playing.away } : {})
  }
}

/** Its pages, or those with every word of a search in them. */
export async function listPages(env: Env, reader: Reader, search = ''): Promise<PageRow[]> {
  const words = nameKey(search).split(' ').filter(Boolean)
  const people = await peopleOf(
    env,
    reader.pages.map(page => page.playerId)
  )
  return reader.pages.flatMap(page => {
    const row = rowOf(reader, page, people)
    if (words.length === 0) return [row]
    // Of what they are given alone: a match on anything else would say it is there.
    const text = nameKey(
      [
        row.title,
        ...row.oldTitles,
        row.summary,
        row.player?.name ?? '',
        withoutLinks(wordsFor(reader, page.body)),
        reader.gm ? withoutLinks(page.gmNotes) : ''
      ].join(' ')
    )
    return words.every(word => text.includes(word)) ? [row] : []
  })
}

/** For the GM: each hidden page that a player has since started one of the same name as. */
export function namesakes(reader: Reader): { title: string; hidden: string; shown: string }[] {
  if (!reader.gm) return []
  return reader.pages.flatMap(page => {
    const shown = page.hidden === 1 && shownCalled(reader.pages, page.title)
    return shown ? [{ title: page.title, hidden: page.slug, shown: shown.slug }] : []
  })
}

const shownCalled = (pages: WikiPage[], title: string) =>
  pages.find(page => page.hidden === 0 && sameName(page.title, title))

export type Mention =
  | { in: 'page'; slug: string; title: string; kind: string; hidden: boolean }
  | { in: 'recap'; sessionId: string; title: string; quote: string }

export interface PageView extends PageRow {
  id: string
  body: string
  /** Null for anybody but the GM. */
  gmNotes: string | null
  version: string
  notesVersion: string | null
  changedBy: Person | null
  changedAt: number | null
  /** The character's own sheet, while they are played here. */
  sheetUrl: string | null
  /** Its name comes from the party, and it stays while they are in it. */
  played: boolean
  mayWrite: boolean
  mayRun: boolean
  mentions: Mention[]
}

export async function readPage(
  env: Env,
  reader: Reader,
  slug: string
): Promise<PageView | undefined> {
  const page = pageAt(reader, slug)
  if (!page) return undefined
  const [people, mentions] = await Promise.all([
    peopleOf(env, [page.playerId, page.changedBy]),
    mentionsOf(env, reader, page)
  ])
  const playing = reader.playing.get(page.id)
  return {
    ...rowOf(reader, page, people),
    id: page.id,
    body: wordsFor(reader, page.body),
    gmNotes: reader.gm ? page.gmNotes : null,
    version: page.version,
    notesVersion: reader.gm ? page.notesVersion : null,
    changedBy: (page.changedBy && people.get(page.changedBy)) || null,
    changedAt: page.changedAt,
    sheetUrl: playing?.sheetUrl ?? null,
    played: playing !== undefined,
    mayWrite: mayWrite(reader, page),
    mayRun: reader.gm,
    mentions
  }
}

async function mentionsOf(env: Env, reader: Reader, page: WikiPage): Promise<Mention[]> {
  const isIt = (title: string) => reader.find(title)?.id === page.id
  const { sessionLogs, sessions } = schema
  const logs = await db(env)
    .select({
      sessionId: sessions.id,
      number: sessions.number,
      title: sessions.title,
      body: sessionLogs.body
    })
    .from(sessionLogs)
    .innerJoin(sessions, eq(sessions.id, sessionLogs.sessionId))
    .where(
      and(eq(sessions.campaignId, reader.campaignId), sql`instr(${sessionLogs.body}, '[[') > 0`)
    )
    .orderBy(desc(sessions.startsAt), asc(sessionLogs.byPlayer), asc(sessionLogs.id))
    .all()
  const recaps = logs.flatMap(log => {
    const quote = quoteOf(log.body, isIt)
    const title = log.title ?? (log.number === null ? 'A session' : `Session ${log.number}`)
    return quote === null ? [] : [{ in: 'recap' as const, sessionId: log.sessionId, title, quote }]
  })
  const pages = reader.pages
    .filter(
      other =>
        other.id !== page.id &&
        linksIn(reader.gm ? `${other.body}\n${other.gmNotes}` : other.body).some(link =>
          isIt(link.title)
        )
    )
    .map(({ slug, title, kind, hidden }) => ({
      in: 'page' as const,
      slug,
      title,
      kind,
      hidden: hidden === 1
    }))
  return [...recaps, ...pages]
}

/** What a page says, as somebody sends it. */
export interface Writing {
  title: string
  kind: string
  summary: string
  body: string
  pictureUrl: string | null
  /** The GM's to say: left out by anybody else, and as they were when left out by the GM. */
  gmNotes?: string | undefined
  hidden?: boolean | undefined
}

export type Refused =
  | { refused: 'gone' | 'not-yours' | 'changed' | 'full' | 'played' }
  | { refused: 'taken'; slug: string; title: string }
  | { refused: 'wrong'; message: string }
export type Saved = { slug: string } | Refused

const wrong = (message: string): Refused => ({ refused: 'wrong', message })

/** What was sent, tidied, or why it can't be kept. */
function tidy(reader: Reader, sent: Writing): Writing | Refused {
  const title = sent.title.trim().replace(/\s+/g, ' ')
  if (!title) return wrong('Give the page a title.')
  if (/[[\]|]/.test(title)) return wrong('A title can’t have [, ] or | in it.')
  const kind = sent.kind.trim().replace(/\s+/g, ' ')
  const known =
    KINDS.find(one => [one.id, one.one, one.many].some(name => sameName(name, kind)))?.id ??
    reader.pages.find(page => sameName(page.kind, kind))?.kind
  if (!known && !reader.gm) return wrong('Only your GM can add a kind of page.')
  if (!known && !kind) return wrong('Say what kind of page it is.')
  if (sent.pictureUrl !== null && !isPicture(sent.pictureUrl))
    return wrong('That picture isn’t one uploaded to Kith.town.')
  return {
    ...sent,
    title,
    kind: known ?? kind,
    summary: withoutLinks(sent.summary).trim().replace(/\s+/g, ' '),
    body: sent.body.replace(/\r\n?/g, '\n').trimEnd(),
    gmNotes: sent.gmNotes?.replace(/\r\n?/g, '\n').trimEnd()
  }
}

const isPicture = (url: string) =>
  url.startsWith('/media/') && MEDIA_KEY.test(url.slice('/media/'.length))

/** Another page has that name already, as far as they may know: one the GM hid never refuses a player. */
const called = (reader: Reader, title: string, but?: string) =>
  reader.pages.find(page => page.id !== but && sameName(page.title, title))

/** Keeps the page as `version` left it, if that save is the one that landed. */
export const keepEdit = (
  d: Database,
  pageId: string,
  landed: { version: string } | { notesVersion: string },
  person: PersonId,
  gmOnly: boolean,
  notesChanged: boolean
) =>
  // Every column in the table's order: Drizzle names them all for a select it is handed.
  d.insert(wikiEdits).select(sql`
    SELECT NULL, id, ${person}, ${Number(gmOnly)}, ${Number(notesChanged)},
      title, kind, summary, body, gm_notes, picture_url, unixepoch()
    FROM ${wikiPages} WHERE id = ${pageId} AND ${'version' in landed ? sql`version = ${landed.version}` : sql`notes_version = ${landed.notesVersion}`}`)

const now = sql`(unixepoch())`

export async function addPage(env: Env, reader: Reader, sent: Writing): Promise<Saved> {
  const words = tidy(reader, sent)
  if ('refused' in words) return words
  const taken = called(reader, words.title)
  if (taken) return { refused: 'taken', slug: taken.slug, title: taken.title }
  const d = db(env)
  // Every page's, those they can't see too.
  const pages = await d
    .select({ id: wikiPages.id, slug: wikiPages.slug, hidden: wikiPages.hidden })
    .from(wikiPages)
    .where(eq(wikiPages.campaignId, reader.campaignId))
    .all()
  if (pages.length >= WIKI_LIMITS.pages) return { refused: 'full' }
  const hidden = reader.gm && words.hidden === true
  const { slug, first } = hidden
    ? { slug: slugFor(words.title, new Set(pages.map(page => page.slug))), first: [] }
    : addressFor(d, pages, words.title)
  const id = crypto.randomUUID()
  const version = crypto.randomUUID()
  const gmNotes = reader.gm ? (words.gmNotes ?? '') : ''
  await together(d, [
    ...first,
    d.insert(wikiPages).values({
      id,
      campaignId: reader.campaignId,
      slug,
      title: words.title,
      kind: words.kind,
      summary: words.summary,
      body: words.body,
      gmNotes,
      pictureUrl: words.pictureUrl,
      hidden: Number(hidden),
      version,
      notesVersion: crypto.randomUUID(),
      changedBy: reader.person,
      changedAt: now
    }),
    keepEdit(d, id, { version }, reader.person, hidden, gmNotes !== '')
  ])
  return { slug }
}

/** Which save of the page somebody began from: the GM's notes have their own, so a player hears of neither. */
export interface From {
  id: string
  version: string
  notesVersion?: string | undefined
  /** The words as they were given them, which says what links they were not told of. */
  given?: string | undefined
}

export async function savePage(
  env: Env,
  reader: Reader,
  sent: Writing,
  from: From
): Promise<Saved> {
  const page = begunOn(reader, from)
  if (!page) return { refused: 'gone' }
  if (!mayWrite(reader, page)) return { refused: 'not-yours' }
  const words = tidy(reader, sent)
  if ('refused' in words) return words
  const before = page.body
  return change(env, reader, page, from, {
    ...words,
    // They were not told where every link goes: what they left alone still does.
    body: reader.gm
      ? words.body
      : withLinksBack(
          before,
          (title, link) =>
            // A page can have been shown since they were given the words without its link.
            from.given === undefined ? reader.find(title) !== undefined : from.given.includes(link),
          words.body
        )
  })
}

export async function change(
  env: Env,
  reader: Reader,
  page: WikiPage,
  from: From,
  words: Writing
): Promise<Saved> {
  const played = reader.playing.has(page.id)
  const next = {
    // The party says what a character in it is called.
    title: played ? page.title : words.title,
    kind: page.playerId ? page.kind : words.kind,
    summary: words.summary,
    body: words.body,
    pictureUrl: words.pictureUrl,
    gmNotes: reader.gm ? (words.gmNotes ?? page.gmNotes) : page.gmNotes,
    hidden: Number(reader.gm ? (words.hidden ?? page.hidden === 1) : page.hidden === 1)
  }
  const { version, notesVersion } = from
  if (version !== page.version) return { refused: 'changed' }
  const notesChanged = next.gmNotes !== page.gmNotes
  if (notesChanged && notesVersion !== undefined && notesVersion !== page.notesVersion)
    return { refused: 'changed' }
  if (next.hidden && played) return { refused: 'played' }
  const wordsChanged = (['title', 'kind', 'summary', 'body', 'pictureUrl'] as const).some(
    key => next[key] !== page[key]
  )
  const moved = next.hidden !== page.hidden
  if (!wordsChanged && !notesChanged && !moved) return { slug: page.slug }
  if (next.title !== page.title || (moved && !next.hidden)) {
    // Shown, it needs a name of its own among what players see.
    const taken =
      moved && !next.hidden
        ? reader.pages.find(
            other => other.id !== page.id && !other.hidden && sameName(other.title, next.title)
          )
        : called(reader, next.title, page.id)
    if (taken) return { refused: 'taken', slug: taken.slug, title: taken.title }
  }
  const d = db(env)
  const seen = wordsChanged || moved
  // Hidden now, its name is still one players knew, for when it is shown again under another.
  const known =
    page.hidden === 0
      ? [
          ...page.oldTitles.filter(old => !sameName(old.title, page.title)),
          { title: page.title, gm: false }
        ]
      : page.oldTitles
  const landed = { version: crypto.randomUUID(), notesVersion: crypto.randomUUID() }
  const [saved] = await together<[{ meta: { changes: number } }]>(d, [
    d
      .update(wikiPages)
      .set({
        ...next,
        oldTitles: sameName(next.title, page.title)
          ? moved && next.hidden
            ? known
            : page.oldTitles
          : withOldTitle(page, next.title),
        ...(seen ? { version: landed.version, changedBy: reader.person, changedAt: now } : {}),
        ...(notesChanged ? { notesVersion: landed.notesVersion } : {})
      })
      .where(
        and(
          eq(wikiPages.id, page.id),
          eq(wikiPages.version, page.version),
          eq(wikiPages.notesVersion, page.notesVersion)
        )
      ),
    keepEdit(
      d,
      page.id,
      seen ? { version: landed.version } : { notesVersion: landed.notesVersion },
      reader.person,
      next.hidden === 1 || !seen,
      notesChanged
    )
  ])
  // Somebody else's landed between the read and this.
  return saved.meta.changes === 0 ? { refused: 'changed' } : { slug: page.slug }
}

export async function hidePage(
  env: Env,
  reader: Reader,
  slug: string,
  hidden: boolean
): Promise<Saved> {
  const page = pageAt(reader, slug)
  if (!page) return { refused: 'gone' }
  if (!reader.gm) return { refused: 'not-yours' }
  return change(env, reader, page, page, { ...page, hidden })
}

export async function deletePage(
  env: Env,
  reader: Reader,
  from: Pick<From, 'id' | 'version'>
): Promise<{ ok: true } | Refused> {
  const page = begunOn(reader, from)
  if (!page) return { refused: 'gone' }
  if (!reader.gm) return { refused: 'not-yours' }
  if (page.version !== from.version) return { refused: 'changed' }
  // It would be back, empty, the next time anybody looked.
  if (reader.playing.has(page.id)) return { refused: 'played' }
  const d = db(env)
  const gone = await d
    .delete(wikiPages)
    .where(and(eq(wikiPages.id, page.id), eq(wikiPages.version, from.version)))
    .returning({ id: wikiPages.id })
  // Somebody else's save landed between the read and this.
  if (gone.length === 0) return { refused: 'changed' }
  await d.insert(schema.auditLog).values({
    id: crypto.randomUUID(),
    actorUserId: reader.person,
    action: 'page.remove',
    targetType: 'page',
    targetId: `campaign:${reader.campaignId}:${page.id}`,
    // A hidden page's title is the GM's own, and the campaign's history is read by others.
    detail: page.hidden ? {} : { title: page.title }
  })
  return { ok: true }
}
