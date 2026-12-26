/** Which game sites keep a copy of a campaign (`site_links`). What is in it, and sending it, is `src/sites/copies.ts`. */
import { and, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import type { Env } from '../env.ts'
import type { Site } from './index.ts'

export type SiteLink = typeof schema.siteLinks.$inferSelect

/** The number of a campaign's next copy: never one a site may have from before a restore. */
export const NEXT_NUMBER = `cast(unixepoch('subsec') * 1000 AS integer)`

/** The link `id` names, on the site asking: another site's is nobody's business. */
export const linkOf = (env: Env, site: Site, id: string): Promise<SiteLink | undefined> =>
  db(env)
    .select()
    .from(schema.siteLinks)
    .where(and(eq(schema.siteLinks.id, id), eq(schema.siteLinks.site, site)))
    .get()

/** The link between a campaign and a site, if the site keeps a copy of it. */
export const linkBetween = (
  env: Env,
  site: Site,
  campaignId: string
): Promise<SiteLink | undefined> =>
  db(env)
    .select()
    .from(schema.siteLinks)
    .where(and(eq(schema.siteLinks.campaignId, campaignId), eq(schema.siteLinks.site, site)))
    .get()

/** The sites that keep a copy of the campaign, and so are told of it no other way. */
export async function copiedOn(env: Env, campaignId: string): Promise<ReadonlySet<Site>> {
  const rows = await db(env)
    .select({ site: schema.siteLinks.site })
    .from(schema.siteLinks)
    .where(eq(schema.siteLinks.campaignId, campaignId))
    .all()
  return new Set(rows.map(({ site }) => site))
}
