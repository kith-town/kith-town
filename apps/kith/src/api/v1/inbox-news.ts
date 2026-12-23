import { and, eq, gte, isNull } from 'drizzle-orm'
import type { z } from '@hono/zod-openapi'
import { isAtTable } from '../../campaigns/claims.ts'
import { circleOf } from '../../circles/index.ts'
import { PLACEHOLDER_LOCATION } from '../../campaigns/materialise.ts'
import { db, schema } from '../../db/index.ts'
import { unreadNews } from '../../db/news-table.ts'
import type { Env } from '../../env.ts'
import { heard } from '../../notify/heard.ts'
import type { PersonId } from '../../people.ts'
import { circleIsStaging } from '../../projection/staging.ts'
import { type ProjectionTarget, isResting, sessionTitle } from '../../projection/target.ts'
import { ownChannel } from '../../sessions/changed-news.ts'
import { takesIntent } from '../../sessions/takes-intent.ts'
import { readNews } from '../../sessions/unread-news.ts'
import type { InboxItem } from './inbox-schemas.ts'

type NewsItem = Extract<z.infer<typeof InboxItem>, { kind: 'news' }>

/**
 * A session still ahead that has another date, length or place, or has been
 * called off or gone back on. For the people its email goes to (`heard`), whether
 * or not they turned email on: a campaign with no Discord says it here. Gone once
 * they say Got it, answer on a page that showed them how it stands, or the
 * evening has passed.
 *
 * Several changes are one item, saying how it stands now. One undone is news too:
 * they may have read the first and not pressed Got it.
 */
export async function sessionNews(
  env: Env,
  userId: PersonId,
  seconds: number
): Promise<NewsItem[]> {
  const { campaigns, sessions } = schema
  const rows = await db(env)
    .select({ session: sessions, campaign: campaigns, knew: unreadNews })
    .from(unreadNews)
    .innerJoin(sessions, eq(sessions.id, unreadNews.sessionId))
    .innerJoin(campaigns, eq(sessions.campaignId, campaigns.id))
    .where(
      and(
        eq(unreadNews.userId, userId),
        gte(sessions.startsAt, seconds),
        isNull(campaigns.offAt),
        eq(campaigns.staging, 0)
      )
    )
    .orderBy(sessions.startsAt)
    .all()
  const items: NewsItem[] = []
  for (const { session, campaign, knew } of rows) {
    const target: ProjectionTarget = { session, campaign }
    const what = newsOf(target, knew)
    if (!what) continue
    // A test campaign's news stays off the site, as its reminders do.
    if (await circleIsStaging(env, circleOf(campaign))) continue
    // Off the roster since, it isn't theirs any more.
    if (!(await heard(env, target, true)).includes(userId)) continue
    // Where it meets can be somebody's home: only for its table (`hubAgenda`).
    const seated = await isAtTable(env, campaign.id, userId)
    if (what === 'changed' && !knew.resized && !seated) continue
    // It rises with every change but being called off, which `what` says.
    const newsId = `${session.icsSequence}:${what}`
    items.push({
      kind: 'news',
      id: `news:${session.id}:${newsId}`,
      at: knew.at,
      circleId: circleOf(campaign),
      table: { id: campaign.id, name: campaign.name },
      what,
      newsId,
      session: { id: session.id, title: sessionTitle(target), startsAt: session.startsAt },
      from: knew.startsAt === session.startsAt ? null : knew.startsAt,
      endsAt: knew.resized ? session.endsAt : null,
      place: seated && knew.placed ? placeOf(session) : null,
      canAnswer: seated && takesIntent(session)
    })
  }
  return items
}

/** After "It's at". */
function placeOf(session: ProjectionTarget['session']): string {
  if (session.location === PLACEHOLDER_LOCATION) return 'a place to be confirmed'
  return session.location ?? (ownChannel(session) ? 'its own voice channel' : 'its usual place')
}

function newsOf(
  target: ProjectionTarget,
  { startsAt: knownFor, off, moved, resized, placed }: typeof unreadNews.$inferSelect
): NewsItem['what'] | undefined {
  const { state, startsAt } = target.session
  // Over, its sessions to come went with it: that isn't news of each one.
  if (target.campaign?.state === 'CONCLUDED') return undefined
  if (state === 'CANCELLED') return 'called-off'
  // No evening goes ahead while the campaign is on a break.
  if (isResting(target)) return undefined
  // On hold, nothing until its GM decides, but for its day, or they'd turn up on another.
  const elsewhen = knownFor !== startsAt
  if (state === 'JEOPARDY') return moved || elsewhen ? 'moved' : undefined
  if (!off && (moved || elsewhen)) return 'moved'
  if (!off && (resized || placed)) return 'changed'
  // Or put back on while they were left out of its news.
  return 'back-on'
}

/** Got it: false when that news isn't in their Inbox, already read or never theirs. */
export async function readSessionNews(
  env: Env,
  userId: PersonId,
  sessionId: string,
  newsId: string,
  seconds: number
): Promise<boolean> {
  const waiting = await sessionNews(env, userId, seconds)
  const news = waiting.find(item => item.session.id === sessionId && item.newsId === newsId)
  if (!news) return false
  const sequence = Number.parseInt(newsId, 10)
  return readNews(env, sessionId, userId, { sequence, off: news.what === 'called-off' })
}
