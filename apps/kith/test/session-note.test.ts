import { env } from 'cloudflare:test'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { SESSION_NOTED } from '../src/db/audit.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { renderDayOfPost } from '../src/attendance/render.ts'
import { createApp } from '../src/http/app.ts'
import { emailDayOf } from '../src/notify/email-reminders.ts'
import { loadProjectionTarget } from '../src/projection/target.ts'
import { NO_SITES, api, as, testEnv } from './helpers.ts'
import { emailInto } from './outbox.ts'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addMember, addSession } from './rows.ts'

/** The one note a GM puts on a session, and who reads it where. */
const AT = Math.floor(Date.now() / 1000) + 3 * 86_400
const ID = 'umbra-s4'
/** Somebody whose account is an email address. */
const ANA = '00000000-0000-4000-8000-0000000000a1'
const NOTE = 'Level up before Saturday'

const write = async (note: string, who = 'gm-1') =>
  api('PUT', `/sessions/${ID}/note`, await as(who), { note })
const stored = async () =>
  (await db(env).select().from(schema.sessions).where(eq(schema.sessions.id, ID)).get())?.note
const feed = async (path: string) => {
  const res = await createApp().fetch(new Request(`https://kith.test${path}`), env as never)
  // As a calendar reads it: a long line is folded.
  return (await res.text()).replaceAll('\r\n ', '')
}

beforeEach(async () => {
  for (const table of [
    'audit_log',
    'publications',
    'attendance',
    'jobs',
    'sessions',
    'campaign_members',
    'campaigns',
    'sign_in_sessions',
    'sign_in_accounts',
    'users'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await setSetting(env, SETTING_KEYS.timezone, 'Europe/London', FIRST_CIRCLE_ID)
  await addCampaign('umbra', { visibility: 'public' })
  await addMember('umbra', 'gm-1', { role: 'gm' })
  await addMember('umbra', 'p-1')
  await addSession(ID, 'umbra', AT, { number: 4, location: 'The Wreck' })
})

describe('writing it', () => {
  it('keeps one line, changes it, and takes it off when empty, each in the campaign’s history', async () => {
    const res = await write('  Level up\nbefore Saturday ')
    expect([res.status, await res.json()]).toEqual([200, { note: NOTE }])
    expect(await stored()).toBe(NOTE)
    await write(NOTE)
    await write('')
    expect(await stored()).toBeNull()
    const rows = await db(env)
      .select()
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, SESSION_NOTED), eq(schema.auditLog.targetId, ID)))
      .all()
    // The one that changed nothing left no row.
    expect(rows.map(row => row.detail)).toEqual(
      expect.arrayContaining([
        { before: null, after: NOTE },
        { before: NOTE, after: null }
      ])
    )
    expect(rows).toHaveLength(2)
  })

  it('is for whoever runs it, short, and for a session still to come', async () => {
    expect((await write(NOTE, 'p-1')).status).toBe(404)
    expect((await write('x'.repeat(301))).status).toBe(400)
    await db(env).update(schema.sessions).set({ state: 'CANCELLED' })
    expect((await write(NOTE)).status).toBe(409)
    expect(await stored()).toBeNull()
  })
})

describe('reading it', () => {
  beforeEach(async () => {
    await write(NOTE)
  })

  it('is on a player’s agenda and the session’s own page', async () => {
    const cookie = await as('p-1')
    expect(JSON.stringify(await (await api('GET', '/me/agenda', cookie)).json())).toContain(NOTE)
    const page = (await (await api('GET', `/sessions/${ID}`, cookie)).json()) as { note?: string }
    expect(page.note).toBe(NOTE)
  })

  it('goes out with the Discord post and the email of the day', async () => {
    const target = (await loadProjectionTarget(env, ID))!
    const post = renderDayOfPost({ target, rows: [], asOf: new Date((AT - 3600) * 1000) })
    expect(JSON.stringify(post)).toContain(NOTE)
    await addMember('umbra', ANA)
    await db(env).update(schema.users).set({ emailReminders: 1 }).where(eq(schema.users.id, ANA))
    await env.DB.prepare(
      "INSERT INTO sign_in_accounts (account_id, name, password_email, email_verified_at, created_at, updated_at) VALUES (?1, 'Ana', 'ana@example.com', 1, 1, 1)"
    )
      .bind(ANA)
      .run()
    const emails: { text: string }[] = []
    await emailDayOf(
      testEnv({ ...NO_SITES, EMAIL: emailInto(() => emails as never) }),
      target,
      new Date((AT - 3600) * 1000)
    )
    expect(emails.map(mail => mail.text).join()).toContain(`Note: ${NOTE}`)
  })

  it('is in its people’s calendars, and in nobody else’s', async () => {
    expect(await feed('/ics/t-p-1/campaign/umbra.ics')).toContain(NOTE)
    const outside = await feed('/ics/table/umbra.ics')
    expect(outside).toContain('BEGIN:VEVENT')
    expect(outside).not.toContain(NOTE)
  })
})
