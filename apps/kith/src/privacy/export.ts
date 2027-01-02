import { personAvailability } from '../db/availability-table.ts'
import { namedInvites as invitesTable, playedAgain } from '../db/again-tables.ts'
import { unreadNews as newsTable, unreadRecaps as recapsTable } from '../db/news-table.ts'
import { pushDevices } from '../db/push-table.ts'
import { wikiEdits, wikiPages } from '../db/wiki-tables.ts'
import { withoutLinks } from '../wiki-words.ts'
import { and, eq, gt, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { funnelEvents as funnelTable } from '../db/retired-tables.ts'
import { discordOf } from '../db/users.ts'
import { blockedBy } from '../hub/blocks.ts'
import { keptApart } from '../hub/kept-apart.ts'
import { conductOf } from '../hub/conduct.ts'
import type { PersonId } from '../people.ts'
import { signInAccountOf } from '../console/session.ts'
import { emailedTo } from '../notify/email-reminders.ts'

/**
 * Everything Kith holds about one person, as they would read it back
 * (Account, "Download my data"): every row keyed to them (the ones
 * `deleteUserData` removes, those its cascade takes, and the circles they
 * organise), less the credentials. Their feed token, their sign-in sessions and their
 * API tokens' hashes stay out: a copy of the file is a copy of the data, and
 * must never be a way into their account.
 *
 * Read only. Undefined for somebody Kith has no record of.
 */
export async function exportUserData(
  env: Env,
  person: PersonId,
  now: Date
): Promise<Record<string, unknown> | undefined> {
  const d = db(env)
  const discordId = await discordOf(env, person)
  const user = await d
    .select({
      id: schema.users.id,
      discordId: schema.users.discordId,
      username: schema.users.username,
      globalName: schema.users.globalName,
      avatar: schema.users.avatar,
      dmState: schema.users.dmState,
      botDms: schema.users.botDms,
      emailReminders: schema.users.emailReminders,
      pushNotices: schema.users.pushNotices,
      timezone: schema.users.timezone,
      emailTimezone: schema.users.emailTimezone,
      createdAt: schema.users.createdAt,
      updatedAt: schema.users.updatedAt
    })
    .from(schema.users)
    .where(eq(schema.users.id, person))
    .get()
  if (!user) return undefined

  const [
    seats,
    attendance,
    signups,
    sessionLogs,
    stopSigns,
    suggestions,
    funnelEvents,
    surveyAnswers,
    surveyTemplates,
    circleVisits,
    serverRequests,
    joinRequests,
    pollResponses,
    signIn,
    siteBackports,
    siteLinks,
    unreadNews,
    unreadRecaps,
    namedInvites,
    wiki,
    feedback,
    whenYouCanPlay
  ] = await Promise.all([
    d.select().from(schema.campaignMembers).where(eq(schema.campaignMembers.userId, person)).all(),
    d.select().from(schema.attendance).where(eq(schema.attendance.userId, person)).all(),
    d.select().from(schema.signups).where(eq(schema.signups.userId, person)).all(),
    d.select().from(schema.sessionLogs).where(eq(schema.sessionLogs.author, person)).all(),
    d.select().from(schema.stopSigns).where(eq(schema.stopSigns.userId, person)).all(),
    d.select().from(schema.suggestions).where(eq(schema.suggestions.authorUserId, person)).all(),
    d.select().from(funnelTable).where(eq(funnelTable.userId, person)).all(),
    d.select().from(schema.surveyAnswers).where(eq(schema.surveyAnswers.userId, person)).all(),
    d.select().from(schema.surveyTemplates).where(eq(schema.surveyTemplates.userId, person)).all(),
    d.select().from(schema.circleVisits).where(eq(schema.circleVisits.userId, person)).all(),
    d.select().from(schema.serverRequests).where(eq(schema.serverRequests.userId, person)).all(),
    d.select().from(schema.joinRequests).where(eq(schema.joinRequests.userId, person)).all(),
    d.select().from(schema.pollResponses).where(eq(schema.pollResponses.userId, person)).all(),
    // Their sign-in account, and when each browser's session runs out; never a
    // session's id, which is the hash a cookie is checked against.
    d
      .select({
        name: schema.signInAccounts.name,
        avatarUrl: schema.signInAccounts.avatarUrl,
        createdAt: schema.signInAccounts.createdAt,
        updatedAt: schema.signInAccounts.updatedAt,
        sessionExpiresAt: schema.signInSessions.expiresAt
      })
      .from(schema.signInAccounts)
      .leftJoin(
        schema.signInSessions,
        and(
          eq(schema.signInSessions.accountId, schema.signInAccounts.accountId),
          gt(schema.signInSessions.expiresAt, now.getTime())
        )
      )
      .where(signInAccountOf(person, discordId))
      .all(),
    // Their campaigns on the game sites, brought onto Kith (src/sites/backport.ts).
    d
      .select({
        site: schema.siteBackports.site,
        siteCampaignId: schema.siteBackports.siteCampaignId,
        campaignId: schema.siteBackports.campaignId,
        state: schema.siteBackports.state,
        refusal: schema.siteBackports.refusal,
        createdAt: schema.siteBackports.createdAt,
        settledAt: schema.siteBackports.settledAt
      })
      .from(schema.siteBackports)
      .where(eq(schema.siteBackports.gmUserId, person))
      .all(),
    // The game sites that keep a copy of a campaign they run (src/sites/copies.ts).
    d
      .select({
        site: schema.siteLinks.site,
        siteCampaignId: schema.siteLinks.siteCampaignId,
        campaignId: schema.siteLinks.campaignId,
        linkedAt: schema.siteLinks.linkedAt
      })
      .from(schema.siteLinks)
      .where(eq(schema.siteLinks.gmUserId, person))
      .all(),
    d.select().from(newsTable).where(eq(newsTable.userId, person)).all(),
    d.select().from(recapsTable).where(eq(recapsTable.userId, person)).all(),
    d.select().from(invitesTable).where(eq(invitesTable.userId, person)).all(),
    // Each save they made of a page in a campaign's wiki.
    d
      .select({
        campaignId: wikiPages.campaignId,
        title: wikiEdits.title,
        summary: wikiEdits.summary,
        body: wikiEdits.body,
        gmNotes: wikiEdits.gmNotes,
        notesChanged: wikiEdits.notesChanged,
        pictureUrl: wikiEdits.pictureUrl,
        at: wikiEdits.at
      })
      .from(wikiEdits)
      .innerJoin(wikiPages, eq(wikiPages.id, wikiEdits.pageId))
      .where(eq(wikiEdits.personId, person))
      .all(),
    // Suggest-or-report notes: the text until it is emailed, then only that it was.
    d
      .select({
        kind: schema.feedback.kind,
        text: schema.feedback.text,
        page: schema.feedback.page,
        createdAt: schema.feedback.createdAt,
        emailed: sql<boolean>`${schema.feedback.issue} is 0`.mapWith(Boolean)
      })
      .from(schema.feedback)
      .where(eq(schema.feedback.sender, person))
      .all(),
    // As kept: away dates that are over stay until they next save theirs.
    d
      .select({
        days: personAvailability.days,
        away: personAvailability.away,
        timezone: personAvailability.timezone,
        updatedAt: personAvailability.updatedAt
      })
      .from(personAvailability)
      .where(eq(personAvailability.userId, person))
      .get()
  ])

  const apart = await keptApart(env, person)
  return {
    exportedAt: Math.floor(now.getTime() / 1000),
    user,
    seats,
    attendance,
    signups,
    sessionLogs,
    // A player's save carries the GM's notes, and the titles behind links they were never told of.
    wikiSaves: wiki.map(({ notesChanged, gmNotes, body, ...save }) => ({
      ...save,
      body: withoutLinks(body),
      ...(notesChanged ? { gmNotes: withoutLinks(gmNotes) } : {})
    })),
    // Without who their GM was: that is somebody else's id.
    stopSigns: stopSigns.map(({ gmUserId: _, ...sign }) => sign),
    suggestions,
    funnelEvents,
    surveyAnswers,
    surveyTemplates,
    // Whom they blocked, never who blocked them: that is private to whoever did.
    blocked: (await blockedBy(env, person)).map(row => row.person),
    codeOfConduct: await conductOf(env, person),
    whenYouCanPlay: whenYouCanPlay ?? null,
    circleVisits,
    serverRequests,
    // Without who answered: that is somebody else's id.
    joinRequests: joinRequests.map(({ decidedBy: _, ...ask }) => ask),
    pollResponses,
    siteBackports,
    siteLinks,
    unreadNews,
    unreadRecaps,
    playedAgain: await d.select().from(playedAgain).where(eq(playedAgain.madeBy, person)).all(),
    // Without one a block stands in the way of, which their Inbox keeps from them too.
    namedInvites: namedInvites.filter(invite => !apart.has(invite.campaignId)),
    feedback,
    // The browsers Kith notifies them in. Without the addresses: they are how to reach each.
    notifiedDevices: (
      await d
        .select({ endpoint: pushDevices.endpoint, addedAt: pushDevices.createdAt })
        .from(pushDevices)
        .where(eq(pushDevices.userId, person))
        .all()
    ).map(({ endpoint, addedAt }) => ({ service: new URL(endpoint).host, addedAt })),
    // Which reminders Kith emailed them, or sent to their devices, so none went twice (email reminders, Account).
    emailedReminders: (await emailedTo(env, person)).map(row => ({
      sessionId: row.targetId,
      sentAt: row.publishedAt
    })),
    signIn: signIn[0]
      ? {
          name: signIn[0].name,
          avatarUrl: signIn[0].avatarUrl,
          // Unix seconds, as everywhere else here (the kit keeps milliseconds).
          createdAt: Math.floor(signIn[0].createdAt / 1000),
          updatedAt: Math.floor(signIn[0].updatedAt / 1000),
          sessionsExpireAt: signIn.flatMap(row =>
            row.sessionExpiresAt === null ? [] : [Math.floor(row.sessionExpiresAt / 1000)]
          )
        }
      : null
  }
}
