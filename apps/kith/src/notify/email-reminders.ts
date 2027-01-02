import { discordOf } from '../db/users.ts'
import type { PersonId } from '../people.ts'
import { ORIGIN } from '../origins.ts'
import { and, eq, isNotNull, like, or } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { signInAccountOf } from '../console/session.ts'
import {
  claim,
  record,
  recordFailure,
  release,
  retakeUnfinished
} from '../projection/publications.ts'
import { takesIntent } from '../sessions/takes-intent.ts'
import { isOff } from '../privacy/switch-off.ts'
import { inWords, nudge } from '../attendance/render.ts'
import { quorumOf, type RuleKind } from '../attendance/quorum.ts'
import { attendanceRows } from '../attendance/rows.ts'
import { dayOf } from '../console/agenda.ts'
import { DM_NEVER } from './dm-choice.ts'
import { devicesOf, noticeOf, notify } from './push-devices.ts'
import type { Pushed } from './web-push.ts'
import { campaignZone, type ClockOf, readerZone } from '../campaigns/clock.ts'
import { sessionTitle, targetCircle, type ProjectionTarget } from '../projection/target.ts'

export const SITE = ORIGIN
export const DEFAULT_FROM = 'kith@kith.town'

/** A time, in the reader's own zone, or the campaign's when Kith doesn't know theirs. */
export async function localTime(
  env: Env,
  seconds: number,
  person: PersonId,
  campaign: ClockOf
): Promise<string> {
  return inZone(seconds, await zoneOfReader(env, person, campaign))
}

/** Every time in one email, as its reader's own clock has it. */
export async function timesFor(
  env: Env,
  person: PersonId,
  campaign: ClockOf
): Promise<(seconds: number) => string> {
  const zone = await zoneOfReader(env, person, campaign)
  return seconds => inZone(seconds, zone)
}

/** Falls back to the campaign's: one person's failed read never costs them, or the rest, a reminder. */
async function zoneOfReader(env: Env, person: PersonId, campaign: ClockOf): Promise<string> {
  try {
    return await readerZone(env, person, campaign)
  } catch (error) {
    console.error('reading a time zone failed', person, error)
    return campaignZone(env, campaign)
  }
}

/** Whose clock a session keeps: its campaign's, or the home circle's. */
export const clockOf = (target: ProjectionTarget): ClockOf =>
  target.campaign ?? { timezone: null, circleId: null }

function inZone(seconds: number, timeZone: string): string {
  return new Date(seconds * 1000).toLocaleString('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short'
  })
}

/**
 * Email reminders (Jrvs, 16 Dec: "Yes, off by default, configurable in
 * settings"): the attendance ladder's nudge, by email, to whoever turned them
 * on on Account. Beside the DM, not instead of it: somebody with Discord can
 * have both, and somebody without has the email and their Inbox. Whoever asked for
 * notifications on their devices has those in place of either (`push-devices.ts`).
 *
 * The address is the one they sign in with: an email account's own, once
 * confirmed, or the one Google gave. Kith asks for no other.
 */
export async function reminderAddressOf(env: Env, person: PersonId): Promise<string | null> {
  const accounts = await db(env)
    .select({
      passwordEmail: schema.signInAccounts.passwordEmail,
      verifiedAt: schema.signInAccounts.emailVerifiedAt,
      googleId: schema.signInAccounts.googleId,
      email: schema.signInAccounts.email
    })
    .from(schema.signInAccounts)
    .where(
      and(
        signInAccountOf(person, await discordOf(env, person)),
        or(
          isNotNull(schema.signInAccounts.passwordEmail),
          isNotNull(schema.signInAccounts.googleId)
        )
      )
    )
    .all()
  for (const account of accounts)
    if (account.passwordEmail && account.verifiedAt !== null) return account.passwordEmail
  for (const account of accounts) if (account.googleId && account.email) return account.email
  return null
}

/** `users.email_reminders` of somebody who picked email with no address yet to send it to. */
export const EMAIL_WAITS = 2

/**
 * Whether they turned email reminders on, and where those would go. Somebody who picked email
 * before they had an address gets them from the first look after they add one, in place of the
 * bot's DMs, which went on until then.
 */
export async function emailRemindersOf(
  env: Env,
  person: PersonId
): Promise<{ on: boolean; address: string | null } | undefined> {
  const user = await db(env)
    .select({ on: schema.users.emailReminders })
    .from(schema.users)
    .where(eq(schema.users.id, person))
    .get()
  if (!user) return undefined
  const address = await reminderAddressOf(env, person)
  if (user.on === EMAIL_WAITS && address !== null)
    await db(env)
      .update(schema.users)
      .set({ emailReminders: 1, botDms: DM_NEVER })
      .where(and(eq(schema.users.id, person), eq(schema.users.emailReminders, EMAIL_WAITS)))
  return { on: user.on !== 0, address }
}

/** A reminder, by `sendClaimed`: never on a locked night. */
async function emailOnce(
  env: Env,
  target: ProjectionTarget,
  person: PersonId,
  label: string,
  subject: string,
  lines: readonly string[]
): Promise<'sent' | 'off' | 'failed' | 'missed'> {
  if (!takesIntent(target.session)) return 'off'
  const about = {
    targetId: target.session.id,
    circleId: targetCircle(target)
  }
  return sendClaimed(env, about, person, label, subject, lines)
}

/** The label of "it's on hold", once per date asked about. `withdrawGmAsk` forgets it with the ask. */
export const onHoldLabel = (startsAt: number) => `on-hold:${startsAt}`

/** What an email is about: the session or poll its ledger row names, and whose. */
export interface EmailAbout {
  targetId: string
  circleId: string
}

/** An email, to whoever turned them on and has an address. Undefined for anybody else. */
async function emailTo(
  env: Env,
  person: PersonId,
  subject: string,
  lines: readonly string[]
): Promise<(() => Promise<Pushed>) | undefined> {
  const { EMAIL } = env
  if (!EMAIL) return undefined
  const choice = await emailRemindersOf(env, person)
  const to = choice?.on ? choice.address : null
  if (to === null) return undefined
  return async () => {
    await EMAIL.send({
      from: { name: 'Kith.town', email: env.EMAIL_FROM ?? DEFAULT_FROM },
      to,
      subject,
      text: [
        ...lines,
        '',
        `You get these because you turned on email reminders. Turn them off on your Account page: ${SITE}/account`
      ].join('\n')
    })
    return 'sent'
  }
}

/** The same to their devices, for whoever asked for that instead. */
async function notifyTo(
  env: Env,
  person: PersonId,
  subject: string,
  lines: readonly string[]
): Promise<(() => Promise<Pushed>) | undefined> {
  const { PUSH_KEY } = env
  const theirs = PUSH_KEY ? await devicesOf(env, person) : undefined
  if (!PUSH_KEY || !theirs?.on || theirs.devices.length === 0) return undefined
  return () => notify(env, PUSH_KEY, person, noticeOf(subject, lines))
}

/**
 * One email, or one notification on the devices of whoever asked for those instead, once per
 * person and label: claimed in the publications ledger
 * before the send, so a retried run never sends twice (one that errored is not
 * tried again, unless `again`: it may have gone). Both are claimed as `email`, so changing from
 * one to the other never says the same thing again. Never throws: one that fails must not
 * stop the post or the DMs beside it. `missed` is one that never got as far as
 * its claim, so a job with nothing else to do can try it again. Only to whoever turned them on.
 */
export async function sendClaimed(
  env: Env,
  about: EmailAbout,
  person: PersonId,
  label: string,
  subject: string,
  lines: readonly string[],
  /**
   * For news nothing else says: whether a send that errors now is tried again, since twice is
   * better than never. Set either way, a claim whose run died is taken over. Unset for a reminder.
   */
  again?: boolean
): Promise<'sent' | 'off' | 'failed' | 'missed'> {
  let claimed = false
  try {
    const send =
      (await notifyTo(env, person, subject, lines)) ?? (await emailTo(env, person, subject, lines))
    if (!send || (await isOff(env, person))) return 'off'
    const ref = {
      surface: 'email',
      kind: 'message',
      targetId: about.targetId,
      label: `${label}:${person}`
    } as const
    const { mine, publication } = await claim(env, ref)
    if (!mine) {
      const unfinished = publication.remoteId === null && publication.lastError === null
      if (again === undefined || !unfinished) return 'off'
      if (!(await retakeUnfinished(env, ref))) return 'missed'
    }
    claimed = true
    let went: Pushed
    try {
      went = await send()
    } catch (error) {
      // Kept claimed: a send that errored may still have gone (a timeout), and
      // a reminder twice is worse than one missed. Their Inbox still has it.
      if (again) {
        await release(env, ref)
        claimed = false
      } else await recordFailure(env, ref, String(error).slice(0, 200))
      throw error
    }
    if (went === 'gone') {
      // None of their devices is there any more: nobody was told.
      await release(env, ref)
      return 'off'
    }
    await record(env, ref, 'sent')
    return 'sent'
  } catch (error) {
    console.error('reminder failed', about.targetId, person, error)
    return claimed ? 'failed' : 'missed'
  }
}

/** One rung of the ladder (a one-off's lead-time reminders), by email. Never throws. */
export async function emailReminder(
  env: Env,
  target: ProjectionTarget,
  person: PersonId,
  hours: number,
  rule: RuleKind
): Promise<'sent' | 'off' | 'failed' | 'missed'> {
  try {
    if (!env.EMAIL) return 'off'
    const title = sessionTitle(target)
    const when = await localTime(env, target.session.startsAt, person, clockOf(target))
    return await emailOnce(
      env,
      target,
      person,
      `reminder-${hours}`,
      `${title}: ${inWords(hours)}`,
      [
        `${title}, ${inWords(hours)}: ${when}.`,
        nudge(rule).replaceAll('**', ''),
        '',
        `Answer on your Kith.town agenda: ${SITE}/agenda`
      ]
    )
  } catch (error) {
    console.error('reminder email failed', target.session.id, person, error)
    return 'failed'
  }
}

/**
 * A running table's reminder, on the day (`session.day-of`), by email: to
 * everybody it is for who hasn't said they can't make it, worded for each as
 * the rule reads them. Sent before the table's Discord post, which a table
 * without a channel never gets. Not while the evening is on hold (somebody
 * can't make it and its GM is deciding): "you're in" would be wrong. Never
 * throws: the post and DMs come after it.
 */
export async function emailDayOf(
  env: Env,
  target: ProjectionTarget,
  now = new Date()
): Promise<string[]> {
  if (!target.campaign || !env.EMAIL || target.session.state === 'JEOPARDY') return []
  try {
    const rows = await attendanceRows(env, target.session.id)
    const { rule } = quorumOf(target, rows)
    const title = sessionTitle(target)
    const sent: string[] = []
    for (const row of rows) {
      if (row.intent === 'out') continue
      const zone = await zoneOfReader(env, row.userId, clockOf(target))
      // The campaign's day: its evening may already be the reader's tomorrow.
      const { startsAt } = target.session
      const today = dayOf(Math.min(startsAt, now.getTime() / 1000), zone)
      const day = dayOf(startsAt, zone) === today ? 'today' : 'tomorrow'
      const theirs = row.onRoster ? rule : 'quorum'
      const ask =
        row.intent === 'in'
          ? 'You’re in. Can’t make it after all? Say so in your Kith.town inbox.'
          : `${nudge(theirs).replaceAll('**', '')} Answer in your Kith.town inbox.`
      const outcome = await emailOnce(
        env,
        target,
        row.userId,
        `day-of:${target.session.startsAt}`,
        `${title} is ${day}`,
        [
          `${title} is ${day}: ${inZone(startsAt, zone)}.`,
          ...(target.session.note ? ['', `Note: ${target.session.note}`, ''] : []),
          ask,
          '',
          `${SITE}/inbox`
        ]
      )
      if (outcome === 'sent') sent.push(row.userId)
    }
    return sent
  } catch (error) {
    console.error('day-of email failed', target.session.id, error)
    return []
  }
}

/**
 * The ledger rows of the reminders emailed to a person (label `...:<person>`),
 * for Download my data and Delete permanently.
 */
export const emailedTo = (env: Env, person: PersonId) =>
  db(env)
    .select({
      id: schema.publications.id,
      targetId: schema.publications.targetId,
      publishedAt: schema.publications.publishedAt
    })
    .from(schema.publications)
    .where(
      and(
        eq(schema.publications.surface, 'email'),
        like(schema.publications.id, `%:${person.replace(/[%_]/g, '')}`)
      )
    )
    .all()
