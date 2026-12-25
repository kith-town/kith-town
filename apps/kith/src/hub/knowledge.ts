import type { PersonId } from '../people.ts'
import { and, asc, eq, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { FIRST_CIRCLE_ID, type Visibility } from '../db/schema.ts'
import { personFrom, type Person } from './people.ts'
import { canSee, isVisibility, type Viewer } from './visibility.ts'
import { targetType } from './membership.ts'
import { linksForGame } from '../cms/content.ts'
import { withoutLinks } from '../wiki-words.ts'
import { type WikiPage, wikiAsIs } from './wiki-pages.ts'

/**
 * A campaign's links: reads for the site, writes for whoever runs it. Each row is
 * checked against its own visibility on the way out, so a members-only rules link
 * never reaches somebody reading a public campaign. Its pages are its wiki
 * (`./wiki.ts`), which `/v1` still tells of here as it did before there was one.
 */
type Kind = 'campaign'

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
  /** Where it is written: always Kith's own, since the wiki. */
  source: 'cms' | 'kith'
}

export class InvalidKnowledge extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidKnowledge'
  }
}

/**
 * A campaign's links brought over from EmDash are in the words table (docs/CMS.md),
 * under the campaign's id as their `game`; those added here are shown after them.
 */
async function cmsLinks(env: Env, kind: Kind, id: string): Promise<TableLink[]> {
  if (kind !== 'campaign') return []
  return (await linksForGame(env, id)).map(
    ({ id: linkId, label, url, kind: linkKind, visibility }) => ({
      id: `cms:${linkId}`,
      label,
      url,
      kind: linkKind,
      visibility
    })
  )
}

export async function linksFor(
  env: Env,
  kind: Kind,
  id: string,
  viewer: Viewer,
  member: boolean,
  circleId: string = FIRST_CIRCLE_ID
): Promise<TableLink[]> {
  const [fromCms, rows] = await Promise.all([
    cmsLinks(env, kind, id),
    db(env)
      .select()
      .from(schema.links)
      .where(and(eq(schema.links.targetType, targetType(kind)), eq(schema.links.targetId, id)))
      .orderBy(asc(schema.links.position), asc(schema.links.createdAt))
      .all()
  ])
  const fromD1 = rows.map(({ id: linkId, label, url, kind: linkKind, visibility }) => ({
    id: linkId,
    label,
    url,
    kind: linkKind,
    visibility
  }))
  return [...fromCms, ...fromD1].filter(link => canSee(link.visibility, viewer, member, circleId))
}

/** The campaign's wiki as `/v1` has always told of its pages. Nobody outside it has any. */
export async function pagesFor(
  env: Env,
  campaign: { id: string; circleId: string },
  viewer: PersonId | undefined
): Promise<PageSummary[]> {
  const reader = viewer && (await wikiAsIs(env, campaign, viewer))
  return reader ? reader.pages.map(summaryOf) : []
}

export async function pageFor(
  env: Env,
  campaign: { id: string; circleId: string },
  slug: string,
  viewer: PersonId | undefined
): Promise<Page | undefined> {
  const reader = viewer && (await wikiAsIs(env, campaign, viewer))
  const page = reader && reader.pages.find(one => one.slug === slug)
  if (!page) return undefined
  const by = page.changedBy
  const user = by
    ? await db(env).select().from(schema.users).where(eq(schema.users.id, by)).get()
    : undefined
  return {
    ...summaryOf(page),
    // Whoever asks here has no wiki to follow its links in.
    body: withoutLinks(page.body),
    updatedBy: user ? personFrom(user) : null,
    source: 'kith'
  }
}

export const summaryOf = (page: WikiPage): PageSummary => ({
  slug: page.slug,
  title: page.title,
  visibility: page.hidden ? 'organisers' : 'members',
  updatedAt: page.changedAt ?? page.createdAt
})

const LINK_KINDS = ['vtt', 'sheet', 'rules', 'doc', 'discord', 'other'] as const

/** Whether the campaign a link or page would hang off exists. */
export async function tableExists(env: Env, _kind: Kind, id: string): Promise<boolean> {
  const row = await db(env)
    .select({ id: schema.campaigns.id })
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, id))
    .get()
  return row !== undefined
}

export async function addLink(
  env: Env,
  kind: Kind,
  id: string,
  input: Record<string, unknown>,
  actor: PersonId
): Promise<string> {
  const label = requiredText(input.label, 'label', 80)
  const url = httpsUrl(input.url)
  const linkKind = input.kind === undefined ? 'other' : input.kind
  if (!LINK_KINDS.includes(linkKind as (typeof LINK_KINDS)[number])) {
    throw new InvalidKnowledge(`kind is one of ${LINK_KINDS.join(', ')}`)
  }
  const visibility = input.visibility === undefined ? 'members' : input.visibility
  if (!isVisibility(visibility))
    throw new InvalidKnowledge('visibility is public, members or organisers')

  const linkId = crypto.randomUUID()
  const d = db(env)
  await d.batch([
    d.insert(schema.links).values({
      id: linkId,
      targetType: targetType(kind),
      targetId: id,
      label,
      url,
      kind: linkKind as (typeof LINK_KINDS)[number],
      visibility,
      position: sql`(SELECT COALESCE(MAX(position), 0) + 1 FROM links WHERE target_type = ${targetType(kind)} AND target_id = ${id})`
    }),
    audit(d, actor, 'link.add', 'link', linkId, {
      targetType: targetType(kind),
      targetId: id,
      label,
      url,
      visibility
    })
  ])
  return linkId
}

export async function removeLink(env: Env, linkId: string, actor: PersonId): Promise<boolean> {
  if (linkId.startsWith('cms:'))
    throw new InvalidKnowledge('this link came from EmDash and can’t be removed here yet')
  const d = db(env)
  const before = await d.select().from(schema.links).where(eq(schema.links.id, linkId)).get()
  if (!before) return false
  await d.batch([
    d.delete(schema.links).where(eq(schema.links.id, linkId)),
    audit(d, actor, 'link.remove', 'link', linkId, { before })
  ])
  return true
}

function audit(
  d: ReturnType<typeof db>,
  actor: PersonId,
  action: string,
  type: string,
  targetId: string,
  detail: Record<string, unknown>
) {
  return d.insert(schema.auditLog).values({
    id: crypto.randomUUID(),
    actorUserId: actor,
    action,
    targetType: type,
    targetId,
    detail
  })
}

function requiredText(value: unknown, key: string, max: number): string {
  if (typeof value !== 'string' || !value.trim()) throw new InvalidKnowledge(`${key} is required`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new InvalidKnowledge(`${key} is at most ${max} characters`)
  return trimmed
}

export function httpsUrl(value: unknown): string {
  if (typeof value !== 'string') throw new InvalidKnowledge('url is required')
  let parsed: URL
  try {
    parsed = new URL(value.trim())
  } catch {
    throw new InvalidKnowledge('url is not a URL')
  }
  if (parsed.protocol !== 'https:') throw new InvalidKnowledge('url has to start with https://')
  if (parsed.href.length > 2000) throw new InvalidKnowledge('url is too long')
  return parsed.href
}
