import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { publicPage, sweepFeedback } from '../src/feedback.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { fakeDiscord } from './discord.ts'
import { as, caller, testEnv } from './helpers.ts'
import { emailInto, type SentEmail } from './outbox.ts'
import { addPerson } from './rows.ts'

/** Suggest or report: a signed-in note waits in D1 and is emailed with no name. */
const app = createApp()
const discord = await fakeDiscord()

const bindings = () => discord.env(testEnv())

const ask = caller({ env: bindings, base: '/api/v1' })
const send = (body: unknown, cookie?: string) => ask('POST', '/feedback', cookie, body)

const notes = () => db(env).select().from(schema.feedback).all()

beforeEach(async () => {
  for (const t of ['feedback', 'users']) await env.DB.prepare(`DELETE FROM ${t}`).run()
  await addPerson('1001', 'Ana')
})

describe('POST /api/v1/feedback', () => {
  it('takes a signed-in note, keeping only the safe part of its page', async () => {
    const res = await send(
      {
        kind: 'report',
        text: 'The agenda shows the wrong day.',
        page: '/tables/abc123/roster?x=1'
      },
      await as('1001')
    )
    expect(res.status).toBe(200)
    expect(await notes()).toMatchObject([
      { sender: '1001', source: 'site', kind: 'report', page: '/tables/', issue: null }
    ])
  })

  it('refuses a stranger, a short note and the sixth of a day', async () => {
    expect((await send({ text: 'A long enough note.' })).status).toBe(401)
    const cookie = await as('1001')
    expect((await send({ text: 'short' }, cookie)).status).toBe(400)
    for (let i = 0; i < 5; i++)
      expect((await send({ text: `Idea number ${i}, please.` }, cookie)).status).toBe(200)
    const sixth = await send({ text: 'One idea too many.' }, cookie)
    expect(sixth.status).toBe(429)
    expect(await notes()).toHaveLength(5)
  })

  it('leaves with Delete permanently', async () => {
    await send({ text: 'An idea for the dashboard.' }, await as('1001'))
    const receipt = await deleteUserData(bindings(), '1001')
    expect(receipt.removed.feedback).toBe(1)
    expect(await notes()).toEqual([])
  })
})

describe('the sweep', () => {
  it('emails a waiting note to feedback@kith.town, with no name on it', async () => {
    await send({ text: 'An idea for the dashboard.' }, await as('1001'))
    const sent: SentEmail[] = []
    expect(await sweepFeedback({ ...bindings(), EMAIL: emailInto(() => sent) })).toMatchObject({
      sent: 1
    })
    expect(sent).toMatchObject([
      { to: 'feedback@kith.town', subject: 'Suggestion: An idea for the dashboard.' }
    ])
    expect(JSON.stringify(sent)).not.toMatch(/Ana|1001/)
    expect(await notes()).toMatchObject([{ text: null, issue: 0 }])
  })

  it('without the email binding, notes wait', async () => {
    await send({ text: 'An idea for the dashboard.' }, await as('1001'))
    const { EMAIL: _, ...without } = bindings()
    expect(await sweepFeedback(without)).toMatchObject({ sent: 0 })
    expect(await notes()).toHaveLength(1)
  })
})

describe('publicPage', () => {
  it('names only the first segment, never a query or an id', () => {
    expect(publicPage('/account/')).toBe('/account/')
    expect(publicPage('/tables/abc/roster')).toBe('/tables/')
    expect(publicPage('/')).toBe('/')
    expect(publicPage('https://evil.example/')).toBeNull()
    expect(publicPage(3)).toBeNull()
    expect(publicPage('/tables%2Fsecret-invite')).toBe('/')
    expect(publicPage('/abc123/')).toBe('/')
  })
})
