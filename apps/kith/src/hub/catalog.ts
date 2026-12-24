import { asc } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { cmsGames } from '../cms/content.ts'
import { runsCircle, type Viewer } from './visibility.ts'
import { circleOf } from '../circles/index.ts'

/** The game catalog is public: it says what the group plays, not who or when. */
export interface CatalogEntry {
  id: string
  name: string
  category: 'ttrpg' | 'board'
  summary: string | null
  coverUrl: string | null
  minPlayers: number | null
  maxPlayers: number | null
  defaultDurationMinutes: number | null
  /** The circle that keeps it, where its catalog entry is changed. */
  circleId: string
}

/** A test game (`staging`) is in it only for organisers: src/projection/staging.ts. */
export async function catalog(env: Env, viewer: Viewer): Promise<CatalogEntry[]> {
  const all = await db(env).select().from(schema.games).orderBy(asc(schema.games.name)).all()
  const rows = all.filter(g => g.staging !== 1 || runsCircle(viewer, circleOf(g)))
  // A game's summary and cover are kept in the words table when it has an entry.
  // A campaign's own words share the collection and may share a game's id: never a card's.
  const words = new Map((await cmsGames(env)).filter(w => !w.fromTablePage).map(w => [w.slug, w]))
  return rows.map(g => ({
    id: g.id,
    name: g.name,
    category: g.category,
    summary: words.get(g.id)?.summary ?? g.summary,
    coverUrl: words.get(g.id)?.coverUrl ?? g.coverUrl,
    minPlayers: g.minPlayers,
    maxPlayers: g.maxPlayers,
    defaultDurationMinutes: g.defaultDurationMinutes,
    circleId: circleOf(g)
  }))
}
