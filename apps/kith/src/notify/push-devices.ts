import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.ts'
import { pushDevices } from '../db/push-table.ts'
import type { Env } from '../env.ts'
import { ORIGIN } from '../origins.ts'
import type { PersonId } from '../people.ts'
import { DM_NEVER } from './dm-choice.ts'
import {
  type PushDevice,
  type Pushed,
  areDeviceKeys,
  publicHalf,
  push,
  toBase64url
} from './web-push.ts'

/**
 * Notifications on somebody's phone or computer: one more way to hear about sessions, in place of
 * email or the bot's DMs, and only for whoever turned it on in a browser of theirs. It says what
 * the emails say, once each by the same ledger (`sendClaimed`, email-reminders.ts).
 */

/** More browsers than anybody uses: past it, the one added longest ago goes. */
const MOST_DEVICES = 10

/**
 * The push services browsers use: Chrome's and its kin's, Firefox's, Safari's and Edge's. The
 * address comes from the browser, and Kith sends to it, so it is one of these or it isn't kept.
 */
const SERVICES = [
  /^fcm\.googleapis\.com$/,
  /^jmt17\.google\.com$/,
  /\.push\.services\.mozilla\.com$/,
  /\.push\.apple\.com$/,
  /\.notify\.windows\.com$/
]

export function isPushAddress(endpoint: string): boolean {
  try {
    const { protocol, hostname, port, username } = new URL(endpoint)
    return (
      protocol === 'https:' &&
      port === '' &&
      username === '' &&
      SERVICES.some(service => service.test(hostname))
    )
  } catch {
    return false
  }
}

export interface Devices {
  /** What a browser asks its push service with. Null while Kith has no key to send with. */
  key: string | null
  /** They asked for notifications. */
  on: boolean
  /**
   * The browsers that get them, each as `deviceId` names it, so one knows whether it is among them.
   * None while `on`: each is gone, so they are asked again.
   */
  devices: string[]
}

/** A browser's address as its SHA-256, base64url: `web/src/notices.ts` makes the same of its own. */
export async function deviceId(endpoint: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint))
  return toBase64url(new Uint8Array(hash))
}

export async function devicesOf(env: Env, person: PersonId): Promise<Devices | undefined> {
  const d = db(env)
  const user = await d
    .select({ on: schema.users.pushNotices })
    .from(schema.users)
    .where(eq(schema.users.id, person))
    .get()
  if (!user) return undefined
  const rows = await d
    .select({ endpoint: pushDevices.endpoint })
    .from(pushDevices)
    .where(eq(pushDevices.userId, person))
    .all()
  return {
    key: env.PUSH_KEY ? publicHalf(env.PUSH_KEY) : null,
    on: user.on === 1,
    devices: await Promise.all(rows.map(({ endpoint }) => deviceId(endpoint)))
  }
}

/**
 * Notify them in this browser, in place of emails and DMs. A browser is one person's: signed in as
 * somebody else since, it is theirs now. False for an address or keys no browser gives.
 */
export async function addDevice(env: Env, person: PersonId, device: PushDevice): Promise<boolean> {
  if (!isPushAddress(device.endpoint) || !areDeviceKeys(device)) return false
  const d = db(env)
  const { users } = schema
  const { endpoint, p256dh, auth } = device
  const mine = { userId: person, p256dh, auth }
  const newest = d
    .select({ endpoint: pushDevices.endpoint })
    .from(pushDevices)
    .where(eq(pushDevices.userId, person))
    .orderBy(desc(pushDevices.createdAt), desc(eq(pushDevices.endpoint, endpoint)))
    .limit(MOST_DEVICES)
  await d.batch([
    d
      .insert(pushDevices)
      .values({ endpoint, ...mine })
      .onConflictDoUpdate({
        target: pushDevices.endpoint,
        set: { ...mine, createdAt: sql`(unixepoch())` }
      }),
    d
      .delete(pushDevices)
      .where(and(eq(pushDevices.userId, person), notInArray(pushDevices.endpoint, newest))),
    d
      .update(users)
      .set({ pushNotices: 1, emailReminders: 0, botDms: DM_NEVER })
      .where(eq(users.id, person))
  ])
  return true
}

/** Theirs alone: another person's browser isn't theirs to take off. */
export async function dropDevices(
  env: Env,
  person: PersonId,
  endpoints: readonly string[]
): Promise<void> {
  if (endpoints.length === 0) return
  await db(env)
    .delete(pushDevices)
    .where(and(eq(pushDevices.userId, person), inArray(pushDevices.endpoint, [...endpoints])))
}

/** They picked another way to hear: no browser of theirs is notified any more. */
export async function stopNotices(env: Env, person: PersonId): Promise<void> {
  const d = db(env)
  await d.batch([
    d.delete(pushDevices).where(eq(pushDevices.userId, person)),
    d.update(schema.users).set({ pushNotices: 0 }).where(eq(schema.users.id, person))
  ])
}

/** Past this a phone cuts it anyway. */
const LONGEST = 240

const cut = (text: string) => {
  const letters = [...text]
  return letters.length > LONGEST
    ? `${letters
        .slice(0, LONGEST - 1)
        .join('')
        .trimEnd()}…`
    : text
}

/**
 * An email's subject and lines as a notification: what it says up to its first gap, and the page
 * its last link names, which a tap opens.
 */
export function noticeOf(
  subject: string,
  lines: readonly string[]
): { title: string; body: string; path: string } {
  const gap = lines.indexOf('')
  const link = lines.filter(line => line.includes(`${ORIGIN}/`)).at(-1)
  const said = (gap === -1 ? lines : lines.slice(0, gap))
    .filter(line => !line.startsWith(`${ORIGIN}/`))
    .join('\n')
  return {
    title: cut(subject),
    // The link it led to is the notification itself.
    body: cut(said.replace(/:$/, '.')),
    path: link?.slice(link.lastIndexOf(`${ORIGIN}/`) + ORIGIN.length) ?? '/inbox'
  }
}

/**
 * To every browser of theirs. `sent` once any took it; `gone` with none left to take it, each
 * forgotten. Throws where none took it and one might yet.
 */
export async function notify(
  env: Env,
  pair: string,
  person: PersonId,
  notice: ReturnType<typeof noticeOf>
): Promise<Pushed> {
  const devices = await db(env)
    .select()
    .from(pushDevices)
    .where(eq(pushDevices.userId, person))
    .all()
  const text = JSON.stringify(notice)
  const went = await Promise.allSettled(devices.map(device => push(pair, device, text)))
  const ended = (how: Pushed) =>
    devices.filter((_, i) => {
      const one = went[i]
      return one?.status === 'fulfilled' && one.value === how
    })
  await dropDevices(
    env,
    person,
    ended('gone').map(device => device.endpoint)
  )
  const failed = went.find(one => one.status === 'rejected')
  if (ended('sent').length > 0) {
    if (failed) console.error('a notification reached only some devices', person, failed.reason)
    return 'sent'
  }
  if (failed) throw failed.reason
  return 'gone'
}
