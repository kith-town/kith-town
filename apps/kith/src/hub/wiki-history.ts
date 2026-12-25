import { and, desc, eq } from 'drizzle-orm'
import { db } from '../db/index.ts'
import { wikiEdits } from '../db/wiki-tables.ts'
import type { Env } from '../env.ts'
import type { Person } from './people.ts'
import { type From, type Saved, begunOn, change, mayWrite, pageAt, peopleOf } from './wiki.ts'
import { type Reader, type WikiPage, wordsFor } from './wiki-pages.ts'

/** Every save of a wiki's page (`wiki.ts`), and putting one back. */

type Edit = typeof wikiEdits.$inferSelect

export interface EditRow {
  id: number
  by: Person | null
  at: number
  /** For the GM: players don't see that it was saved. */
  gmOnly: boolean
  notesChanged: boolean
  /** How the page is now. */
  current: boolean
}

const editsOf = (env: Env, reader: Reader, page: WikiPage) =>
  db(env)
    .select({
      id: wikiEdits.id,
      personId: wikiEdits.personId,
      gmOnly: wikiEdits.gmOnly,
      notesChanged: wikiEdits.notesChanged,
      at: wikiEdits.at
    })
    .from(wikiEdits)
    .where(and(eq(wikiEdits.pageId, page.id), reader.gm ? undefined : eq(wikiEdits.gmOnly, 0)))
    .orderBy(desc(wikiEdits.id))
    .all()

/** Every save of a page they may know of, newest first. */
export async function historyOf(
  env: Env,
  reader: Reader,
  slug: string
): Promise<EditRow[] | undefined> {
  const page = pageAt(reader, slug)
  if (!page) return undefined
  const edits = await editsOf(env, reader, page)
  const people = await peopleOf(
    env,
    edits.map(edit => edit.personId)
  )
  return edits.map((edit, i) => ({
    id: edit.id,
    by: (edit.personId && people.get(edit.personId)) || null,
    at: edit.at,
    gmOnly: edit.gmOnly === 1,
    notesChanged: reader.gm && edit.notesChanged === 1,
    current: i === 0
  }))
}

async function editAt(
  env: Env,
  reader: Reader,
  page: WikiPage,
  id: number
): Promise<Edit | undefined> {
  return db(env)
    .select()
    .from(wikiEdits)
    .where(
      and(
        eq(wikiEdits.id, id),
        eq(wikiEdits.pageId, page.id),
        reader.gm ? undefined : eq(wikiEdits.gmOnly, 0)
      )
    )
    .get()
}

export interface EditView {
  title: string
  kind: string
  summary: string
  body: string
  gmNotes: string | null
  pictureUrl: string | null
}

/** A page as one save left it. */
export async function readEdit(
  env: Env,
  reader: Reader,
  slug: string,
  id: number
): Promise<EditView | undefined> {
  const page = pageAt(reader, slug)
  const edit = page && (await editAt(env, reader, page, id))
  if (!edit) return undefined
  const { title, kind, summary, body, gmNotes, pictureUrl } = edit
  return {
    title,
    kind,
    summary,
    body: wordsFor(reader, body),
    gmNotes: reader.gm ? gmNotes : null,
    pictureUrl
  }
}

/** Puts a page back as one save left it, which is a save of its own. The GM's notes go back with it for the GM alone. */
export async function putBackEdit(
  env: Env,
  reader: Reader,
  id: number,
  from: From
): Promise<Saved> {
  const page = begunOn(reader, from)
  if (!page) return { refused: 'gone' }
  if (!mayWrite(reader, page)) return { refused: 'not-yours' }
  const edit = await editAt(env, reader, page, id)
  if (!edit) return { refused: 'gone' }
  return change(env, reader, page, from, {
    ...edit,
    gmNotes: reader.gm ? edit.gmNotes : undefined,
    hidden: undefined
  })
}
