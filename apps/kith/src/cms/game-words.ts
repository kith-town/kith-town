import type { PersonId } from '../people.ts'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { circleOf } from '../circles/index.ts'
import { chunks } from '../db/chunks.ts'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import { MEDIA_KEY, resetCmsCache } from './client.ts'
import { bakeCuts, cutsImage } from './media-cuts.ts'
import { GAME_SLUG, cmsGames, toGame, type CmsGame } from './content.ts'

/**
 * A table's own words, as its Settings edit them: what its
 * page says about it (docs/CMS.md). They are the table's people's to write:
 * whoever may act in the campaign (`canAct`), never site copy, which is code
 * (src/site-copy.ts).
 *
 * They are the `games` entry of the words table whose slug is the campaign's
 * id. Until the tab first saves it, the page reads it field by field, with
 * D1's older columns (`campaigns.tagline` and the rest) filling whatever it
 * doesn't say, as it always has. The first save writes what was showing into
 * the entry and marks it (`kith: "table"`); a marked entry is read alone, so
 * clearing a field sticks. The columns are left as they are, for recovery.
 */
export interface GameWords {
  tagline: string | null
  system: string | null
  /** Markdown. */
  pitch: string | null
  heroUrl: string | null
  /** A campaign's crest, shown beside its name. */
  logoUrl: string | null
  soundUrl: string | null
}

export const GAME_WORD_LIMITS = { tagline: 140, system: 80, pitch: 8000 } as const
const FIELDS = ['tagline', 'system', 'pitch', 'heroUrl', 'logoUrl', 'soundUrl'] as const
/** Where each field is kept in an entry's `data`: the names EmDash gave them, which `toGame` reads. */
const KEY: Record<(typeof FIELDS)[number], string> = {
  tagline: 'tagline',
  system: 'system',
  pitch: 'pitch',
  heroUrl: 'hero',
  logoUrl: 'cover',
  soundUrl: 'sound'
}

export class InvalidWords extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidWords'
  }
}

type CampaignRow = typeof schema.campaigns.$inferSelect

async function entryOf(env: Env, slug: string) {
  return db(env)
    .select()
    .from(schema.words)
    .where(and(eq(schema.words.collection, 'games'), eq(schema.words.slug, slug)))
    .get()
}

/** What a campaign's page says: its marked entry alone, or its entry field by field over D1's older columns. */
export function campaignWords(
  game: CmsGame | null | undefined,
  campaign: CampaignRow,
  catalogHasIt = false
): GameWords {
  // An unmarked entry that may be a catalog game's (it says so, or doesn't
  // say and a game has that id) is the game's, not the campaign's: the same
  // rule a save goes by.
  const own =
    game &&
    !game.fromTablePage &&
    (game.declared === 'board_game' || (game.declared !== 'campaign' && catalogHasIt))
      ? undefined
      : game
  if (own?.fromTablePage) {
    return {
      tagline: own.tagline ?? null,
      system: own.system ?? null,
      pitch: own.pitch || null,
      heroUrl: own.heroUrl ?? null,
      logoUrl: own.coverUrl ?? null,
      soundUrl: own.soundUrl ?? null
    }
  }
  return {
    tagline: own?.tagline ?? campaign.tagline ?? null,
    system: own?.system ?? null,
    // D1's pitch is plain text: each line stays its own line under Markdown.
    pitch: own?.pitch || campaign.pitch?.replace(/\n+/g, '\n\n') || null,
    heroUrl: own?.heroUrl ?? campaign.heroUrl ?? null,
    logoUrl: own?.coverUrl ?? null,
    soundUrl: own?.soundUrl ?? campaign.soundUrl ?? null
  }
}

const readable = (entry: Awaited<ReturnType<typeof entryOf>>) =>
  entry
    ? toGame({ id: entry.slug, slug: entry.slug, data: entry.data, updatedAt: entry.updatedAt })
    : null

/** A campaign whose words can't be kept: its address is a board game's entry, or no slug the site reads. */
export class WordsConflict extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WordsConflict'
  }
}

async function catalogHas(env: Env, id: string): Promise<boolean> {
  return (
    (await db(env)
      .select({ id: schema.games.id })
      .from(schema.games)
      .where(eq(schema.games.id, id))
      .get()) !== undefined
  )
}

/** `campaignWordsOf` for a list: the entries and the catalog read once for them all, by campaign id. */
export async function wordsOfCampaigns(
  env: Env,
  campaigns: readonly CampaignRow[]
): Promise<Map<string, GameWords>> {
  const games = new Map((await cmsGames(env)).map(game => [game.slug, game]))
  const open = campaigns.map(campaign => campaign.id).filter(id => leavesOpen(games.get(id)))
  const inCatalog = await Promise.all(
    chunks(open).map(ids =>
      db(env)
        .select({ id: schema.games.id })
        .from(schema.games)
        .where(inArray(schema.games.id, ids))
        .all()
    )
  )
  const catalog = new Set(inCatalog.flat().map(game => game.id))
  return new Map(
    campaigns.map(campaign => [
      campaign.id,
      campaignWords(games.get(campaign.id), campaign, catalog.has(campaign.id))
    ])
  )
}

/** Whether an entry leaves it to the catalog to say whose it is. */
const leavesOpen = (game: CmsGame | null | undefined): boolean =>
  Boolean(game && !game.fromTablePage && game.declared === undefined)

/** `campaignWords`, asking the catalog only when the entry leaves it open. */
export async function campaignWordsOf(
  env: Env,
  game: CmsGame | null | undefined,
  campaign: CampaignRow
): Promise<GameWords> {
  return campaignWords(game, campaign, leavesOpen(game) && (await catalogHas(env, campaign.id)))
}

/** What the campaign's page says about it now, read fresh. */
export async function gameWordsOf(env: Env, campaign: CampaignRow): Promise<GameWords> {
  return campaignWordsOf(env, readable(await entryOf(env, campaign.id)), campaign)
}

/** A string, trimmed; empty or null clears it. */
function text(value: unknown, key: string, max: number): string | null {
  if (value === null) return null
  if (typeof value !== 'string') throw new InvalidWords(`${key} is text`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new InvalidWords(`${key} is at most ${max} characters`)
  return trimmed || null
}

/** A file uploaded to Kith (`/media/<key>`) or an https link; empty or null clears it. */
function link(value: unknown, key: string): string | null {
  const v = text(value, key, 2000)
  if (v === null) return null
  if (v.startsWith('/media/') && MEDIA_KEY.test(v.slice('/media/'.length))) return v
  try {
    const parsed = new URL(v)
    if (parsed.protocol === 'https:' && parsed.hostname) return parsed.href
  } catch {
    // Not a URL at all: refused below.
  }
  throw new InvalidWords(`${key} is an https link or a file uploaded to Kith.town`)
}

/**
 * Saves the fields given (a missing field is left as it is) and answers what
 * the page says now. The entry keeps EmDash's shape where it already has one:
 * `title`, `category` and `visibility` are left alone, and each field is
 * written under the name `toGame` reads.
 */
export async function putGameWords(
  env: Env,
  campaign: CampaignRow,
  patch: Partial<Record<(typeof FIELDS)[number], unknown>>,
  actor: PersonId
): Promise<GameWords> {
  const now = await gameWordsOf(env, campaign)
  const next: GameWords = { ...now }
  if (patch.tagline !== undefined)
    next.tagline = text(patch.tagline, 'tagline', GAME_WORD_LIMITS.tagline)
  if (patch.system !== undefined)
    next.system = text(patch.system, 'system', GAME_WORD_LIMITS.system)
  if (patch.pitch !== undefined) next.pitch = text(patch.pitch, 'pitch', GAME_WORD_LIMITS.pitch)
  if (patch.heroUrl !== undefined) next.heroUrl = link(patch.heroUrl, 'heroUrl')
  if (patch.logoUrl !== undefined) next.logoUrl = link(patch.logoUrl, 'logoUrl')
  if (patch.soundUrl !== undefined) next.soundUrl = link(patch.soundUrl, 'soundUrl')

  const changed = FIELDS.filter(f => next[f] !== now[f])
  if (changed.length === 0) return now

  if (!GAME_SLUG.test(campaign.id))
    throw new WordsConflict(
      'This campaign’s address can’t carry words: ask Jrvs to give it a plain one'
    )
  const entry = await entryOf(env, campaign.id)
  // An entry that may be a catalog game's (it says so, or doesn't say and a game has that id) is never taken over.
  if (
    entry &&
    entry.data.kith !== 'table' &&
    (entry.data.category === 'board_game' ||
      (entry.data.category !== 'campaign' && (await catalogHas(env, campaign.id))))
  ) {
    throw new WordsConflict(
      'This campaign’s address is a game’s in the catalog too: ask Jrvs to rename one of them'
    )
  }
  const set = (fields: readonly (typeof FIELDS)[number][], from: GameWords) =>
    Object.fromEntries(fields.map(f => [KEY[f], from[f]]))
  const where = and(eq(schema.words.collection, 'games'), eq(schema.words.slug, campaign.id))

  // The take-over, on the first save: the entry becomes what the page showed
  // (its own fields, D1's where it said nothing), marked, so from now on it is
  // read alone. Only while unmarked, so a save that got there first is never
  // undone. An entry the page couldn't read at all (no title) is replaced, so
  // its leftovers never surface.
  const takeOver =
    entry && entry.data.kith !== 'table'
      ? readable(entry)
        ? { ...entry.data, ...set(FIELDS, now), kith: 'table' }
        : { title: campaign.name, category: 'campaign', kith: 'table', ...set(FIELDS, now) }
      : null
  // Then this save's own fields, set in place (json_set), so two saves of
  // different fields at once both stand. A new entry is written whole.
  const data: Record<string, unknown> = {
    title: campaign.name,
    category: 'campaign',
    kith: 'table',
    ...set(FIELDS, next)
  }
  let merged = sql`json_set(${schema.words.data}, '$.kith', 'table')`
  for (const [key, value] of Object.entries(set(changed, next)))
    merged = sql`json_set(${merged}, ${'$.' + key}, ${value})`
  // An uploaded sound and a link were two fields in EmDash; one string now.
  if (changed.includes('soundUrl')) merged = sql`json_remove(${merged}, '$.sound_link')`

  const d = db(env)
  const upsert = d
    .insert(schema.words)
    .values({ collection: 'games', slug: campaign.id, circleId: circleOf(campaign), data })
    .onConflictDoUpdate({
      target: [schema.words.collection, schema.words.slug],
      set: { data: merged, updatedAt: sql`(unixepoch())` }
    })
  const audit = d.insert(schema.auditLog).values({
    id: crypto.randomUUID(),
    actorUserId: actor,
    action: 'campaign.words',
    targetType: 'campaign',
    targetId: campaign.id,
    detail: { changed, after: Object.fromEntries(changed.map(f => [f, next[f]])) }
  })
  if (takeOver) {
    const take = d
      .update(schema.words)
      .set({ data: takeOver, updatedAt: sql`(unixepoch())` })
      .where(and(where, sql`json_extract(${schema.words.data}, '$.kith') IS NOT 'table'`))
    await d.batch([take, upsert, audit])
  } else {
    await d.batch([upsert, audit])
  }
  resetCmsCache()
  // Read back, so a field another save just wrote shows too.
  return gameWordsOf(env, campaign)
}

/** Other names browsers give the same types (Safari's `audio/x-m4a`), and what Kith stores them as. */
const ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  'audio/x-mp3': 'audio/mpeg',
  'audio/x-mpeg': 'audio/mpeg',
  'audio/vorbis': 'audio/ogg',
  'application/ogg': 'audio/ogg'
}

/** An upload's type as Kith stores it, or undefined when Kith doesn't keep it. */
export function uploadType(type: string): string | undefined {
  const canonical = ALIASES[type] ?? type
  return UPLOADS[canonical] ? canonical : undefined
}

/** What an upload may be, by its type, and the extension its key gets. */
const UPLOADS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav'
}
export const UPLOAD_TYPES = Object.keys(UPLOADS)
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024

/**
 * Keeps a file in the MEDIA bucket under a fresh key, so a copy at
 * `/media/<key>` never changes, and answers that path. Null when the bucket
 * isn't bound.
 */
export async function upload(
  env: Env,
  sent: string,
  body: ArrayBuffer,
  actor: PersonId,
  campaignId: string,
  /** Cut to a link card's and an app icon's sizes too, as an image a campaign's page wears. */
  cuts = true,
  action: 'campaign.media' | 'page.media' = 'campaign.media'
): Promise<string | null> {
  const type = uploadType(sent)
  if (!type) throw new InvalidWords(`Kith.town keeps ${UPLOAD_TYPES.join(', ')}`)
  const ext = UPLOADS[type]!
  if (body.byteLength === 0) throw new InvalidWords('That file is empty')
  if (body.byteLength > MAX_UPLOAD_BYTES) throw new InvalidWords('That file is over 20 MB')
  if (!env.MEDIA) return null
  const key = `${crypto.randomUUID()}.${ext}`
  await env.MEDIA.put(key, body, {
    httpMetadata: { contentType: type, cacheControl: 'public, max-age=31536000, immutable' },
    customMetadata: { campaign: campaignId, by: actor }
  })
  if (cuts && cutsImage(type)) await bakeCuts(env, key, body)
  await db(env)
    .insert(schema.auditLog)
    .values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action,
      targetType: 'campaign',
      targetId: campaignId,
      // A wiki's picture may be a hidden page's, and the record is read by others than its GM.
      detail: {
        ...(action === 'page.media' ? {} : { key }),
        type,
        bytes: body.byteLength
      }
    })
  return `/media/${key}`
}
