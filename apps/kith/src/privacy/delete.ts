import { unreadNews } from '../db/news-table.ts'
import { wikiPages } from '../db/wiki-tables.ts'
import { dropPictures, picturesOf } from './wiki-pictures.ts'
import { renamePerson } from '../people-move.ts'
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { ALERTED, oweSites, resumedLater } from '../hub/stop-now.ts'
import { PERSON_NO_EMAIL } from '../db/audit.ts'
import { personAvailability } from '../db/availability-table.ts'
import { personConduct } from '../db/conduct-tables.ts'
import { db, schema } from '../db/index.ts'
import { discordOf } from '../db/users.ts'
import { type DiscordId, type PersonId, personIdFor } from '../people.ts'
import { FIRST_CIRCLE_ID } from '../db/schema.ts'
import { nextInQueue } from '../campaigns/forming-signup.ts'
import { signInAccountOf } from '../console/session.ts'
import { SEAT_JOBS } from '../site-seats.ts'
import { settleCampaigns } from './switch-off.ts'
import { emailedTo } from '../notify/email-reminders.ts'

/**
 * Everything Kith holds that is keyed to one person, in one place.
 *
 * Discord's developer terms require a delete-my-data path, and the only way to
 * keep one honest is for every phase that adds a user-keyed table to add its
 * delete here — and to have it counted on the receipt, so the person reading it
 * learns what was actually held. Signups, poll responses and campaign
 * membership each join as they land.
 */
export interface DeletionReceipt {
  /** Who was forgotten, by the id Kith had for them. */
  person: PersonId
  /** Rows removed, per table. Zero everywhere means Kith held nothing. */
  removed: Record<string, number>
  deletedAt: string
}

export async function deleteUserData(env: Env, person: PersonId): Promise<DeletionReceipt> {
  const d = db(env)
  // Read now: the sign-in accounts are found by it once the row is gone.
  const discordId = await discordOf(env, person)

  // All of these would cascade off the user row anyway, but a receipt that says
  // only "users (1)" is a receipt that does not tell someone what they just
  // erased. Deleting them here first is what makes the counts truthful.
  const attendance = await d
    .delete(schema.attendance)
    .where(eq(schema.attendance.userId, person))
    .returning({ sessionId: schema.attendance.sessionId })

  const campaignMembers = await d
    .delete(schema.campaignMembers)
    .where(eq(schema.campaignMembers.userId, person))
    .returning({ campaignId: schema.campaignMembers.campaignId })

  const signups = await d
    .delete(schema.signups)
    .where(eq(schema.signups.userId, person))
    .returning({ targetId: schema.signups.targetId })
  // A seat they held at a table still forming goes to the first in its queue.
  for (const id of new Set([
    ...campaignMembers.map(row => row.campaignId),
    ...signups.map(row => row.targetId)
  ]))
    await d.batch([...nextInQueue(d, id)])
  const joinRequests = await d
    .delete(schema.joinRequests)
    .where(eq(schema.joinRequests.userId, person))
    .returning({ id: schema.joinRequests.id })
  const seatAsks = await d
    .delete(schema.seatAsks)
    .where(eq(schema.seatAsks.userId, person))
    .returning({ campaignId: schema.seatAsks.campaignId })
  const news = await d
    .delete(unreadNews)
    .where(eq(unreadNews.userId, person))
    .returning({ sessionId: unreadNews.sessionId })
  const siteSeats = await d
    .delete(schema.siteSeats)
    .where(eq(schema.siteSeats.userId, person))
    .returning({ campaignId: schema.siteSeats.campaignId })

  // A recap is somebody's own words about an evening, not a fact about the
  // campaign the way an `audit_log` row is — so forgetting the person removes
  // it rather than anonymising it, and the receipt says how many.
  const logs = await d
    .delete(schema.sessionLogs)
    .where(eq(schema.sessionLogs.author, person))
    .returning({ id: schema.sessionLogs.id })

  // Their characters' pages in a campaign's wiki, with their history. Any other page is everybody's
  // who wrote on it: it stays, and each save of theirs loses their name with their own row.
  const wiki = await d
    .select({ id: wikiPages.id })
    .from(wikiPages)
    .where(eq(wikiPages.playerId, person))
    .all()
  const pictures = await picturesOf(
    env,
    wiki.map(page => page.id)
  )
  await d.delete(wikiPages).where(eq(wikiPages.playerId, person))
  await dropPictures(env, person, pictures)

  // Their stop sign presses, and the suggestions they put their name to. An
  // anonymous suggestion was never theirs on record, so there is nothing of
  // theirs in it to find, and it stays.
  // One that was up comes down with them, on the game sites and in its channel
  // too: owed in the same batch, so a deletion that fails here can be tried again.
  const endOf = (
    game: Parameters<typeof oweSites>[1],
    alerted: Parameters<typeof resumedLater>[2][number]
  ) => [...oweSites(env, game), ...resumedLater(env, game, [alerted])]
  const up = await d
    .select({ kind: schema.stopSigns.gameKind, id: schema.stopSigns.gameId, ...ALERTED })
    .from(schema.stopSigns)
    .where(and(eq(schema.stopSigns.userId, person), isNull(schema.stopSigns.liftedAt)))
    .all()
  const [stopSigns] = await d.batch([
    d
      .delete(schema.stopSigns)
      .where(eq(schema.stopSigns.userId, person))
      .returning({
        id: schema.stopSigns.id,
        kind: schema.stopSigns.gameKind,
        game: schema.stopSigns.gameId,
        liftedAt: schema.stopSigns.liftedAt,
        ...ALERTED
      }),
    ...up.flatMap(({ kind, id, ...alerted }) => endOf({ kind, id }, alerted))
  ])
  // Pressed, or its alert gone up, between the two.
  for (const { kind, game, liftedAt, channelId, messageId, xCard } of stopSigns)
    if (liftedAt === null && !up.some(one => one.id === game && one.messageId === messageId))
      await Promise.all(endOf({ kind, id: game }, { channelId, messageId, xCard }))
  const suggestions = await d
    .delete(schema.suggestions)
    .where(eq(schema.suggestions.authorUserId, person))
    .returning({ id: schema.suggestions.id })

  // Suggest-or-report notes still waiting to be filed, and the filed ones'
  // day-old rows (src/feedback.ts). A filed issue carries no name already.
  const feedbackNotes = await d
    .delete(schema.feedback)
    .where(eq(schema.feedback.sender, person))
    .returning({ id: schema.feedback.id })

  // Interested-by-username claims: theirs if they confirmed them, or if they
  // carry the username they have now. Unconfirmed ones under that name go
  // too, since a name is all they are. (One left under a name they've since
  // changed can't be told from anybody else's.)
  const user = await d
    .select({ username: schema.users.username })
    .from(schema.users)
    .where(eq(schema.users.id, person))
    .get()
  const claims = await d
    .delete(schema.interestClaims)
    .where(
      user?.username
        ? or(
            eq(schema.interestClaims.confirmedBy, person),
            eq(schema.interestClaims.username, user.username.toLowerCase())
          )
        : eq(schema.interestClaims.confirmedBy, person)
    )
    .returning({ id: schema.interestClaims.id })

  // Their steps on the way in (signed in, signed up, let in, ...).
  const funnel = await d
    .delete(schema.funnelEvents)
    .where(eq(schema.funnelEvents.userId, person))
    .returning({ id: schema.funnelEvents.id })

  // Their sign-in: every browser they are signed in on is signed out, and the
  // account goes (the kit's tables, src/console/session.ts). Again after the
  // row below, for a sign-in that raced this one. With no Discord it goes
  // last: it is the one way back to them, so a deletion that fails
  // partway leaves them able to sign in and try again. Their sessions go now.
  const signIn =
    discordId === null
      ? await signOutEverywhere(env, person)
      : await forgetSignIn(env, person, discordId)

  // Their API tokens: every program they handed one to stops getting in.
  const apiTokens = await d
    .delete(schema.apiTokens)
    .where(eq(schema.apiTokens.userId, person))
    .returning({ id: schema.apiTokens.id })

  // The record of reminders Kith emailed them.
  const emailed = (await emailedTo(env, person)).map(row => row.id)
  // In bites D1 will bind.
  for (let from = 0; from < emailed.length; from += 90)
    await d
      .delete(schema.publications)
      .where(inArray(schema.publications.id, emailed.slice(from, from + 90)))

  // Their answers to their GMs' surveys.
  const surveyAnswers = await d
    .delete(schema.surveyAnswers)
    .where(eq(schema.surveyAnswers.userId, person))
    .returning({ surveyId: schema.surveyAnswers.surveyId })
  // The survey templates they kept.
  const surveyTemplates = await d
    .delete(schema.surveyTemplates)
    .where(eq(schema.surveyTemplates.userId, person))
    .returning({ id: schema.surveyTemplates.id })
  // Their code of conduct. A campaign's own stays with the campaign.
  const conduct = await d
    .delete(personConduct)
    .where(eq(personConduct.userId, person))
    .returning({ userId: personConduct.userId })

  // The days they can usually play, and when they are away.
  const availability = await d
    .delete(personAvailability)
    .where(eq(personAvailability.userId, person))
    .returning({ userId: personAvailability.userId })

  // In the tables' change history: the characters they played, and that the line
  // is about them. Who was put on a table or taken off it stays, by id alone,
  // since a table whose GM took them off still refuses them (`src/campaigns/invites.ts`).
  await env.DB.prepare(
    `UPDATE audit_log SET detail = json_remove(detail,
       '$.before.characterName', '$.before.characterSheetUrl', '$.before.characterSite',
       '$.after.characterName', '$.after.characterSheetUrl', '$.after.characterSite',
       CASE WHEN action IN ('member.add', 'member.remove') THEN '$.after.characterName' ELSE '$.userId' END)
     WHERE target_type = 'campaign' AND json_extract(detail, '$.userId') = ?`
  )
    .bind(person)
    .run()

  // How they said they want to hear about sessions.
  await env.DB.prepare('DELETE FROM audit_log WHERE action = ? AND target_id = ?')
    .bind(PERSON_NO_EMAIL, person)
    .run()

  // The servers Kith has seen them act in.
  const visits = await d
    .delete(schema.circleVisits)
    .where(eq(schema.circleVisits.userId, person))
    .returning({ circleId: schema.circleVisits.circleId })

  // Their campaigns on the game sites, brought onto Kith (src/backport.ts):
  // never linked now. A table never shown (they never signed in, so it never
  // became theirs) was made for them by the back-port run and nobody has seen
  // or touched it: it goes too, with the rows, in one batch.
  // Counted first: deleting an unseen table takes its row with it (cascade).
  const backports = await d
    .select({ campaignId: schema.siteBackports.campaignId })
    .from(schema.siteBackports)
    .where(eq(schema.siteBackports.gmUserId, person))
    .all()
  const unseen = d
    .select({ id: schema.siteBackports.campaignId })
    .from(schema.siteBackports)
    .where(and(eq(schema.siteBackports.gmUserId, person), isNull(schema.siteBackports.uncoveredAt)))
  await d.batch([
    // Kept by its id alone, which the next campaign of that name may take.
    d.delete(schema.seatAsks).where(inArray(schema.seatAsks.campaignId, unseen)),
    d.delete(schema.siteSeats).where(inArray(schema.siteSeats.campaignId, unseen)),
    d
      .delete(schema.jobs)
      .where(
        and(
          sql.raw(SEAT_JOBS),
          inArray(sql`json_extract(${schema.jobs.payload}, '$.campaignId')`, unseen)
        )
      ),
    d.delete(schema.campaigns).where(inArray(schema.campaigns.id, unseen)),
    d.delete(schema.siteBackports).where(eq(schema.siteBackports.gmUserId, person))
  ])

  // The circles made for them to hold those tables ("My campaigns", slug `tables-…`, made by
  // src/site-campaigns.ts and the back-port run), once nothing is left in them. A circle
  // they started themselves, or one with pages or organisers, outlives them.
  const emptyCircles = await env.DB.prepare(
    `DELETE FROM circles
     WHERE owner_user_id = ?1 AND guild_id IS NULL
       AND name IN ('My campaigns', 'My tables') AND slug LIKE 'tables-%'
       AND NOT EXISTS (SELECT 1 FROM words WHERE circle_id = circles.id)
       AND NOT EXISTS (SELECT 1 FROM circle_organisers WHERE circle_id = circles.id)
       AND NOT EXISTS (SELECT 1 FROM server_requests WHERE circle_id = circles.id)
       AND NOT EXISTS (SELECT 1 FROM campaigns WHERE circle_id = circles.id)
       AND NOT EXISTS (SELECT 1 FROM games WHERE circle_id = circles.id)
       AND NOT EXISTS (SELECT 1 FROM game_days WHERE circle_id = circles.id)
       AND NOT EXISTS (SELECT 1 FROM date_polls WHERE circle_id = circles.id)
       AND NOT EXISTS (SELECT 1 FROM surveys WHERE circle_id = circles.id)
     RETURNING id`
  )
    .bind(person)
    .all()

  // Every circle they still run passes to the GM of one of its live tables
  // who has been there longest, a person and never a bot: a circle is run by
  // its GM alone, so one left with a gone owner could never be run again. Their own "My campaigns" circle
  // (no server, not a test: how src/site-campaigns.ts tells it apart) passes to
  // nobody, since each table in it keeps its own GMs. A circle with no such GM
  // keeps the owner it had, as before. Not a removal, so not on the receipt.
  const heir = `SELECT m.user_id FROM campaign_members m
       JOIN campaigns c ON c.id = m.campaign_id
       JOIN users u ON u.discord_id = m.user_id
       WHERE COALESCE(u.bot, 0) = 0 AND m.ghost = 0
         AND (c.circle_id = circles.id OR (c.circle_id IS NULL AND circles.id = ?2))
         AND m.role = 'gm' AND m.user_id != ?1 AND c.state != 'CONCLUDED'
       ORDER BY u.off_at IS NOT NULL, m.joined_at, m.user_id
       LIMIT 1`
  await env.DB.prepare(
    `UPDATE circles SET updated_at = unixepoch(), owner_user_id = (${heir})
     WHERE owner_user_id = ?1
       AND NOT (name IN ('My campaigns', 'My tables') AND slug LIKE 'tables-%' AND guild_id IS NULL AND staging = 0)
       AND EXISTS (${heir})`
  )
    .bind(person, FIRST_CIRCLE_ID)
    .run()

  // What outlives them goes by their Discord id from the same moment, which
  // `newPerson` reads back: a circle nobody else could run is theirs if they
  // return, and a table whose GM took them off still refuses them.
  const [users] = await env.DB.batch<{ id: string }>([
    env.DB.prepare('DELETE FROM users WHERE discord_id = ? RETURNING discord_id AS id').bind(
      person
    ),
    ...(discordId === null ? [] : renamePerson(env, person, personIdFor(discordId)))
  ])
  const raced = await forgetSignIn(env, person, discordId)
  // Somebody without Discord who signed in again meanwhile may have been made again
  // (`welcomeStandIn`); with their account gone now, nothing could reach it.
  if (discordId === null) await d.delete(schema.users).where(eq(schema.users.id, person))

  // What they alone ran, or ran with somebody switched off, may show or hide now.
  await settleCampaigns(env)

  // No `audit_log` count: its actor is `set null` on delete and its details of
  // them went above, while the fact that a campaign was concluded stays —
  // erasing the entry would erase somebody else's history, not only theirs.
  return {
    person,
    removed: {
      users: users?.results.length ?? 0,
      attendance: attendance.length,
      campaign_members: campaignMembers.length,
      signups: signups.length,
      join_requests: joinRequests.length,
      seat_asks: seatAsks.length,
      site_seats: siteSeats.length,
      unread_news: news.length,
      session_logs: logs.length,
      wiki_pages: wiki.length,
      stop_signs: stopSigns.length,
      suggestions: suggestions.length,
      feedback: feedbackNotes.length,
      interest_claims: claims.length,
      funnel_events: funnel.length,
      sign_in_accounts: signIn.accounts + raced.accounts,
      sign_in_sessions: signIn.sessions + raced.sessions,
      api_tokens: apiTokens.length,
      circle_visits: visits.length,
      survey_answers: surveyAnswers.length,
      survey_templates: surveyTemplates.length,
      person_conduct: conduct.length,
      person_availability: availability.length,
      site_backports: backports.length,
      empty_circles: emptyCircles.results.length
    },
    deletedAt: new Date().toISOString()
  }
}

/** The person's sign-in account and its sessions deleted: how many of each. */
/**
 * The sessions and passes of somebody without Discord, ahead of their data: no
 * request of theirs can make their person again (`welcomeStandIn`) while it
 * goes. Their account stays until the end, the one way back to them if this fails.
 */
async function signOutEverywhere(
  env: Env,
  person: PersonId
): Promise<{ accounts: number; sessions: number }> {
  const d = db(env)
  await d.delete(schema.signInPasses).where(eq(schema.signInPasses.accountId, person))
  const sessions = await d
    .delete(schema.signInSessions)
    .where(eq(schema.signInSessions.accountId, person))
    .returning({ id: schema.signInSessions.id })
  return { accounts: 0, sessions: sessions.length }
}

async function forgetSignIn(
  env: Env,
  person: PersonId,
  discordId: DiscordId | null
): Promise<{ accounts: number; sessions: number }> {
  const d = db(env)
  // Every account that signs in as them: their own, and one born by email
  // that attached this Discord.
  const accounts = await d
    .select({ accountId: schema.signInAccounts.accountId })
    .from(schema.signInAccounts)
    .where(signInAccountOf(person, discordId))
    .all()
  const removed = { accounts: 0, sessions: 0 }
  for (const { accountId } of accounts) {
    // Any Sign in with Kith pass still waiting for a site goes too (none is counted: it lives a minute).
    await d.delete(schema.signInPasses).where(eq(schema.signInPasses.accountId, accountId))
    const sessions = await d
      .delete(schema.signInSessions)
      .where(eq(schema.signInSessions.accountId, accountId))
      .returning({ id: schema.signInSessions.id })
    const gone = await d
      .delete(schema.signInAccounts)
      .where(eq(schema.signInAccounts.accountId, accountId))
      .returning({ accountId: schema.signInAccounts.accountId })
    removed.accounts += gone.length
    removed.sessions += sessions.length
  }
  return removed
}

export function describeReceipt(receipt: DeletionReceipt): string {
  const rows = Object.values(receipt.removed).reduce((total, n) => total + n, 0)
  if (rows === 0) {
    return 'Kith.town held no data for you — nothing to delete. Your Discord account is untouched.'
  }
  const tables = Object.entries(receipt.removed)
    .filter(([, n]) => n > 0)
    .map(([table, n]) => `${table} (${n})`)
    .join(', ')
  return `Deleted: ${tables}. Anything Kith.town learns about you from here on starts from nothing.`
}
