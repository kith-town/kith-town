import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/http/app.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { writeRecap } from '../src/logs/recap.ts'
import { hearBy, hearingOf } from '../src/notify/hearing.ts'
import {
  addDevice,
  deviceId,
  devicesOf,
  isPushAddress,
  noticeOf
} from '../src/notify/push-devices.ts'
import { newPair, publicHalf } from '../src/notify/web-push.ts'
import { mergePeople } from '../src/people-move.ts'
import type { DiscordId, PersonId } from '../src/people.ts'
import { NO_SITES, as, caller, testEnv } from './helpers.ts'
import { type SentEmail, emailInto } from './outbox.ts'
import { resetSettings } from './reset-settings.ts'
import { addMember, bothIds, seedRun } from './rows.ts'

/** Notifications on somebody's devices, in place of emails and the bot's DMs. */
const SESSION_ID = 'age-of-umbra-s12'
const GM = '300000000000000001' as PersonId
const BEA = '300000000000000003' as PersonId
const KEY = await newPair()
const KEYS = {
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg'
}
const PHONE = 'https://web.push.apple.com/phone'
const LAPTOP = 'https://fcm.googleapis.com/fcm/send/laptop'

let emails: SentEmail[] = []
let pushed: string[] = []
/** What a push service answers for an address, 201 unless said. */
let answers: Record<string, number> = {}
let key: string | undefined
const bindings = () => {
  const made = testEnv({ ...NO_SITES, EMAIL: emailInto(() => emails) })
  return key === undefined ? made : { ...made, PUSH_KEY: key }
}
const app = createApp()
const api = caller({ env: bindings, base: '/api/v1' })
const add = (endpoint: string, who = BEA) => addDevice(env, who, { endpoint, ...KEYS })
const recap = async () => {
  await writeRecap(bindings(), {
    sessionId: SESSION_ID,
    authorId: GM,
    body: 'The Wreck went down.'
  })
  await drainJobs(bindings())
}
const ledger = async () =>
  (await env.DB.prepare("SELECT id FROM publications WHERE surface = 'email'").all()).results

beforeEach(async () => {
  emails = []
  pushed = []
  answers = {}
  key = KEY
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!isPushAddress(url)) return Response.json({ id: 'msg-1', channel_id: 'chan-1' })
    pushed.push(url)
    return new Response(null, { status: answers[url] ?? 201 })
  }) as typeof fetch
  for (const table of [
    'push_devices',
    'unread_recaps',
    'session_logs',
    'publications',
    'attendance',
    'campaign_members',
    'jobs',
    'sessions',
    'campaigns',
    'sign_in_sessions',
    'sign_in_tokens',
    'sign_in_accounts',
    'users'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await seedRun()
  await addMember('age-of-umbra', GM, { role: 'gm' })
  await addMember('age-of-umbra', BEA)
  await env.DB.prepare(
    'INSERT INTO sign_in_accounts (account_id, discord_id, name, password_email, email_verified_at, created_at, updated_at) VALUES (?1, ?2, ?1, ?3, 1, 1, 1)'
  )
    .bind(BEA, bothIds(BEA).discordId, 'bea@example.com')
    .run()
})

describe('turning notifications on', () => {
  it('takes the place of email, and ends with another pick', async () => {
    await hearBy(env, BEA, 'email')
    const cookie = await as(BEA)
    const put = await api('PUT', '/me/devices', cookie, { endpoint: PHONE, ...KEYS })
    expect(await put.json()).toEqual({
      key: publicHalf(KEY),
      on: true,
      devices: [await deviceId(PHONE)]
    })
    expect(await hearingOf(env, BEA)).toMatchObject({ by: null, answered: true })
    await recap()
    expect(pushed).toEqual([PHONE])
    expect(emails).toEqual([])
    expect(await hearBy(env, BEA, 'email')).toMatchObject({ by: 'email', answered: true })
    expect(await devicesOf(env, BEA)).toMatchObject({ on: false, devices: [] })
  })

  it('sends to push services alone', async () => {
    const cookie = await as(BEA)
    for (const endpoint of [
      'http://web.push.apple.com/phone',
      'https://example.com/web.push.apple.com',
      'https://evilpush.apple.com/a',
      'https://web.push.apple.com:8443/a',
      'https://fcm.googleapis.com.example.com/a',
      'nonsense'
    ])
      expect(
        (await api('PUT', '/me/devices', cookie, { endpoint, ...KEYS })).status,
        endpoint
      ).toBe(400)
    expect(await devicesOf(env, BEA)).toMatchObject({ on: false, devices: [] })
  })

  it('isn’t offered without a key, and nobody is told that way', async () => {
    await add(PHONE)
    key = undefined
    const cookie = await as(BEA)
    expect(await (await api('GET', '/me/devices', cookie)).json()).toMatchObject({ key: null })
    const put = await api('PUT', '/me/devices', cookie, { endpoint: LAPTOP, ...KEYS })
    expect(put.status).toBe(409)
    await recap()
    expect(pushed).toEqual([])
    expect(emails).toEqual([])
    expect((await api('GET', '/me/devices')).status).toBe(401)
  })

  it('makes a browser whoever added it last’s, and only theirs to take off', async () => {
    await add(PHONE)
    const cookie = await as(GM)
    await api('POST', '/me/devices/forget', cookie, { endpoint: PHONE })
    expect((await devicesOf(env, BEA))?.devices).toHaveLength(1)
    await add(PHONE, GM)
    expect((await devicesOf(env, BEA))?.devices).toHaveLength(0)
    expect((await devicesOf(env, GM))?.devices).toHaveLength(1)
  })

  it('keeps the ten added last', async () => {
    for (let n = 0; n < 12; n++) {
      await add(`${PHONE}-${n}`)
      await env.DB.prepare('UPDATE push_devices SET created_at = created_at - 10').run()
    }
    const { devices = [] } = (await devicesOf(env, BEA)) ?? {}
    expect(devices).toHaveLength(10)
    expect(devices).toContain(await deviceId(`${PHONE}-11`))
    expect(devices).not.toContain(await deviceId(`${PHONE}-1`))
  })
})

describe('a browser changing hands', () => {
  it('is forgotten as it signs out, and only by whoever it is', async () => {
    await add(PHONE)
    const out = (cookie: string) =>
      app.fetch(
        new Request('https://kith.test/console/logout', {
          method: 'POST',
          redirect: 'manual',
          headers: { cookie, 'content-type': 'application/json', origin: 'https://kith.test' },
          body: JSON.stringify({ device: PHONE })
        }),
        bindings()
      )
    await out(await as(GM))
    expect((await devicesOf(env, BEA))?.devices).toHaveLength(1)
    expect((await out(await as(BEA))).status).toBe(302)
    expect((await devicesOf(env, BEA))?.devices).toHaveLength(0)
  })

  it('goes along when two accounts become one, in place of the other’s email', async () => {
    await hearBy(env, BEA, 'email')
    await add(PHONE, GM)
    await mergePeople(env, GM, BEA, '300000000000000001' as DiscordId, [
      env.DB.prepare('UPDATE users SET discord_user_id = NULL WHERE person_id = ?').bind(BEA)
    ])
    expect(await devicesOf(env, BEA)).toMatchObject({ on: true, devices: [await deviceId(PHONE)] })
    expect(
      await env.DB.prepare('SELECT email_reminders AS n FROM users WHERE person_id = ?')
        .bind(BEA)
        .first('n')
    ).toBe(0)
  })

  it('keeps one account’s email when the other’s devices are all gone', async () => {
    await hearBy(env, BEA, 'email')
    await add(PHONE, GM)
    await env.DB.prepare('DELETE FROM push_devices').run()
    await mergePeople(env, GM, BEA, '300000000000000001' as DiscordId, [
      env.DB.prepare('UPDATE users SET discord_user_id = NULL WHERE person_id = ?').bind(BEA)
    ])
    expect(await devicesOf(env, BEA)).toMatchObject({ on: false })
    expect(await hearingOf(env, BEA)).toMatchObject({ by: 'email' })
  })
})

describe('a notification', () => {
  it('goes once to each device, and forgets one that is gone', async () => {
    await add(PHONE)
    await add(LAPTOP)
    answers = { [LAPTOP]: 410 }
    await recap()
    await drainJobs(bindings())
    expect(pushed.sort()).toEqual([LAPTOP, PHONE])
    expect((await devicesOf(env, BEA))?.devices).toEqual([await deviceId(PHONE)])
  })

  it('asks again how they want to hear once no device is left', async () => {
    await add(PHONE)
    answers = { [PHONE]: 410 }
    await recap()
    expect(await devicesOf(env, BEA)).toMatchObject({ on: true, devices: [] })
    expect(await hearingOf(env, BEA)).toMatchObject({ by: null, answered: false })
    // Nobody was told, so nothing says they were.
    expect(await ledger()).toEqual([])
  })

  it('is tried again when no device took it', async () => {
    await add(PHONE)
    answers = { [PHONE]: 503 }
    await recap()
    expect(pushed).toEqual([PHONE])
    answers = {}
    await env.DB.prepare("UPDATE jobs SET run_at = 0 WHERE state = 'pending'").run()
    await drainJobs(bindings())
    expect(pushed).toEqual([PHONE, PHONE])
    expect(await ledger()).toHaveLength(1)
  })

  it('says what the email says, up to its first gap, and opens its last link', () => {
    expect(
      noticeOf('When can you play Umbra?', [
        'Umbra needs a new date.',
        'Pick every date you can make, in your Kith.town inbox:',
        'https://kith.town/inbox'
      ])
    ).toEqual({
      title: 'When can you play Umbra?',
      body: 'Umbra needs a new date.\nPick every date you can make, in your Kith.town inbox.',
      path: '/inbox'
    })
    const long = noticeOf('Recap', [
      'So '.repeat(200),
      '',
      'The campaign: https://kith.town/campaigns/umbra'
    ])
    expect(long.path).toBe('/campaigns/umbra')
    expect(long.body.length).toBeLessThanOrEqual(240)
    expect(noticeOf('Not this time', ['No seat.'])).toMatchObject({ path: '/inbox' })
  })
})
