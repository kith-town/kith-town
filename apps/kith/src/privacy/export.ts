import { personAvailability } from '../db/availability-table.ts'
import { unreadNews as newsTable } from '../db/news-table.ts'
import { wikiEdits, wikiPages } from '../db/wiki-tables.ts'
import { withoutLinks } from '../wiki-words.ts'
import { and, eq, gt, or, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { discordOf } from '../db/users.ts'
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
    interestClaims,
    funnelEvents,
    apiTokens,
    surveyAnswers,
    surveyTemplates,
    circleVisits,
    serverRequests,
    joinRequests,
    pollResponses,
    circlesYouOrganise,
    signIn,
    siteBackports,
    siteLinks,
    seatAsks,
    unreadNews,
    siteSeats,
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
    d
      .select()
      .from(schema.interestClaims)
      .where(
        user.username
          ? or(
              eq(schema.interestClaims.confirmedBy, person),
              eq(schema.interestClaims.username, user.username.toLowerCase())
            )
          : eq(schema.interestClaims.confirmedBy, person)
      )
      .all(),
    d.select().from(schema.funnelEvents).where(eq(schema.funnelEvents.userId, person)).all(),
    d
      .select({
        id: schema.apiTokens.id,
        name: schema.apiTokens.name,
        createdAt: schema.apiTokens.createdAt,
        lastUsedAt: schema.apiTokens.lastUsedAt
      })
      .from(schema.apiTokens)
      .where(eq(schema.apiTokens.userId, person))
      .all(),
    d.select().from(schema.surveyAnswers).where(eq(schema.surveyAnswers.userId, person)).all(),
    d.select().from(schema.surveyTemplates).where(eq(schema.surveyTemplates.userId, person)).all(),
    d.select().from(schema.circleVisits).where(eq(schema.circleVisits.userId, person)).all(),
    d.select().from(schema.serverRequests).where(eq(schema.serverRequests.userId, person)).all(),
    d.select().from(schema.joinRequests).where(eq(schema.joinRequests.userId, person)).all(),
    d.select().from(schema.pollResponses).where(eq(schema.pollResponses.userId, person)).all(),
    d
      .select()
      .from(schema.circleOrganisers)
      .where(eq(schema.circleOrganisers.userId, person))
      .all(),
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
    // Their campaigns on the game sites, brought onto Kith (src/backport.ts).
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
    // The game sites that keep a copy of a campaign they run (src/campaign-copy.ts).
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
    // When they last asked for each of their places, and which game sites Kith has seat them.
    d.select().from(schema.seatAsks).where(eq(schema.seatAsks.userId, person)).all(),
    d.select().from(newsTable).where(eq(newsTable.userId, person)).all(),
    d.select().from(schema.siteSeats).where(eq(schema.siteSeats.userId, person)).all(),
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
    interestClaims,
    funnelEvents,
    apiTokens,
    surveyAnswers,
    surveyTemplates,
    codeOfConduct: await conductOf(env, person),
    whenYouCanPlay: whenYouCanPlay ?? null,
    circleVisits,
    serverRequests,
    // Without who answered: that is somebody else's id.
    joinRequests: joinRequests.map(({ decidedBy: _, ...ask }) => ask),
    pollResponses,
    circlesYouOrganise,
    siteBackports,
    siteLinks,
    seatAsks,
    unreadNews,
    siteSeats,
    feedback,
    // Which reminders Kith emailed them, so none went twice (email reminders, Account).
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
