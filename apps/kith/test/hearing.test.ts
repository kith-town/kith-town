import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { inboxOf } from '../src/api/v1/inbox.ts'
import { db, schema } from '../src/db/index.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { writeRecap } from '../src/logs/recap.ts'
import { type Hearing, hearBy, hearingOf } from '../src/notify/hearing.ts'
import type { PersonId } from '../src/people.ts'
import { NO_SITES, as, caller, testEnv } from './helpers.ts'
import { emailInto } from './outbox.ts'
import { resetSettings } from './reset-settings.ts'
import { addMember, bothIds, seedRun } from './rows.ts'

/** How somebody hears about sessions, as one question, and the recaps that go by the answer. */
const SESSION_ID = 'age-of-umbra-s12'
const GM = '300000000000000001' as PersonId
const ON_DISCORD = '300000000000000003' as PersonId
const BY_EMAIL = '00000000-0000-4000-8000-0000000000a1' as PersonId

let emails: { to: unknown; subject: string; text: string }[] = []
const bindings = () => testEnv({ ...NO_SITES, EMAIL: emailInto(() => emails) })
const api = caller({ env: bindings, base: '/api/v1' })

const address = (person: string, email: string) =>
  env.DB.prepare(
    'INSERT INTO sign_in_accounts (account_id, discord_id, name, password_email, email_verified_at, created_at, updated_at) VALUES (?1, ?2, ?1, ?3, 1, 1, 1)'
  )
    .bind(person, bothIds(person).discordId, email)
    .run()

beforeEach(async () => {
  emails = []
  globalThis.fetch = (async () =>
    Response.json({ id: 'msg-1', channel_id: 'chan-1' })) as typeof fetch
  for (const table of [
    'unread_recaps',
    'named_invites',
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
  await addMember('age-of-umbra', ON_DISCORD)
  await addMember('age-of-umbra', BY_EMAIL)
})

describe('how somebody hears about sessions', () => {
  it('is asked until it is answered', async () => {
    const cookie = await as(ON_DISCORD)
    const read = async () => (await (await api('GET', '/me/hearing', cookie)).json()) as Hearing
    expect(await read()).toEqual({ by: null, answered: false, address: null, discord: true })
    const put = await api('PUT', '/me/hearing', cookie, { by: 'discord' })
    expect(await put.json()).toMatchObject({ by: 'discord', answered: true })
    expect(await read()).toMatchObject({ by: 'discord', answered: true })
    expect((await api('PUT', '/me/hearing', cookie, { by: 'pigeon' })).status).toBe(400)
    // A browser that doesn't know its own zone still has its pick kept.
    const odd = { by: 'here', timezone: 'Etc/Nowhere' }
    expect((await api('PUT', '/me/hearing', cookie, odd)).status).toBe(200)
    expect((await api('GET', '/me/hearing')).status).toBe(401)
  })

  it('keeps email for somebody with no address, and asks them to add one', async () => {
    expect(await hearBy(env, ON_DISCORD, 'email')).toEqual({
      by: 'email',
      answered: false,
      address: null,
      discord: true
    })
    // Until then the bot tells them as it did.
    const { botDms } = (await db(env).select().from(schema.users).all()).find(
      ({ id }) => id === ON_DISCORD
    )!
    expect(botDms).not.toBe(0)
    await address(ON_DISCORD, 'rowan@example.com')
    // From here the emails take the DMs' place, as they picked.
    expect(await hearingOf(env, ON_DISCORD)).toMatchObject({
      by: 'email',
      answered: true,
      address: 'rowan@example.com'
    })
  })

  it('never says Discord for somebody without one', async () => {
    await address(BY_EMAIL, 'bea@example.com')
    expect(await hearBy(env, BY_EMAIL, 'discord')).toMatchObject({ by: null, answered: false })
    expect(await hearBy(env, BY_EMAIL, 'here')).toMatchObject({ by: 'here', answered: true })
    expect(await hearBy(env, BY_EMAIL, 'email')).toMatchObject({ by: 'email', answered: true })
  })
})

describe('a new recap', () => {
  const write = (body: string) =>
    writeRecap(bindings(), { sessionId: SESSION_ID, authorId: GM, body })
  const waiting = async (person: PersonId) =>
    (await inboxOf(env, person, new Date())).items.filter(({ kind }) => kind === 'new-recap')

  it('waits in each player’s Inbox until they have read it, and never in its GM’s', async () => {
    await write('The Wreck went down.')
    expect(await waiting(GM)).toEqual([])
    const [item] = await waiting(ON_DISCORD)
    expect(item).toMatchObject({
      table: { id: 'age-of-umbra', name: 'Age of Umbra' },
      session: { id: SESSION_ID }
    })
    const { recapId } = item as unknown as { recapId: number }
    const cookie = await as(ON_DISCORD)
    expect((await api('POST', `/recaps/${recapId}/read`, cookie, {})).status).toBe(200)
    expect((await api('POST', `/recaps/${recapId}/read`, cookie, {})).status).toBe(404)
    expect(await waiting(ON_DISCORD)).toEqual([])
    expect(await waiting(BY_EMAIL)).toHaveLength(1)
  })

  it('goes by email, whole and once, only to whoever picked that', async () => {
    await address(BY_EMAIL, 'bea@example.com')
    await address(ON_DISCORD, 'rowan@example.com')
    await hearBy(env, BY_EMAIL, 'email')
    await write('The Wreck went down.')
    await drainJobs(bindings())
    await drainJobs(bindings())
    expect(emails.map(({ to }) => to)).toEqual(['bea@example.com'])
    expect(emails[0]?.subject).toContain('Recap')
    expect(emails[0]?.text).toContain('The Wreck went down.')
    expect(emails[0]?.text).toContain('https://kith.town/campaigns/age-of-umbra')
    // One written before recaps went by email, sent again for its post.
    await env.DB.prepare("DELETE FROM jobs WHERE id LIKE 'campaign.news-email:%'").run()
    await env.DB.prepare("DELETE FROM publications WHERE surface = 'email'").run()
    await write('The Wreck went down.')
    await drainJobs(bindings())
    expect(emails).toHaveLength(1)
  })
})
