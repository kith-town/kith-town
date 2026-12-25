import { env } from 'cloudflare:test'
import type { DiscordId } from '../src/people.ts'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/http/app.ts'
import { db, schema } from '../src/db/index.ts'
import { encodeCustomId } from '../src/discord/custom-id.ts'
import { InteractionResponseType } from '../src/discord/types.ts'
import { getUser, personOfDiscord } from '../src/db/users.ts'
import { fakeDiscord } from './discord.ts'
import { seedRun } from './rows.ts'

const discord = await fakeDiscord()
const app = createApp()

interface Rewrite {
  type: number
  data: {
    content: string
    components?: { components: { custom_id: string }[] }[]
    allowed_mentions?: unknown
  }
}

const SESSION_ID = 'age-of-umbra-s12'

/**
 * A click, as Discord sends it — including a `message` whose content is a lie.
 * Kith must answer from D1; if it ever read the message it came from, this is
 * the test that would notice.
 */
async function click(
  arg: string,
  user: { id: string; name: string },
  sessionId = SESSION_ID
): Promise<Rewrite> {
  const res = await app.fetch(
    await discord.press(encodeCustomId({ action: 'attend', arg, target: sessionId }), {
      user: { id: user.id, username: user.name, global_name: user.name },
      message: { id: 'm1', channel_id: 'chan-1', content: '**In (99)** — Everybody' }
    }),
    discord.env(env)
  )
  expect(res.status).toBe(200)
  return (await res.json()) as Rewrite
}

function countIn(rewrite: Rewrite): number {
  return Number(rewrite.data.content.match(/\*\*Hell yeah \((\d+)\)\*\*/)?.[1] ?? 0)
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM attendance').run()
  await env.DB.prepare('DELETE FROM jobs').run()
  await env.DB.prepare('DELETE FROM sessions').run()
  await env.DB.prepare('DELETE FROM campaigns').run()
  await env.DB.prepare('DELETE FROM users').run()
  await seedRun()
})

describe('clicking In / Out / Maybe', () => {
  it('writes the intent and rewrites the message it came from', async () => {
    const rewrite = await click('in', { id: '1001', name: 'Ada' })

    expect(rewrite.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
    expect(rewrite.data.content).toContain('**Hell yeah (1)** — Ada')
    expect(await db(env).select().from(schema.attendance).get()).toMatchObject({
      sessionId: SESSION_ID,
      userId: await personOfDiscord(env, '1001' as DiscordId),
      intent: 'in'
    })
  })

  it('takes no answer from a ghost, and says why', async () => {
    await click('in', { id: '1001', name: 'Ada' })
    const ada = await personOfDiscord(env, '1001' as DiscordId)
    await db(env)
      .insert(schema.campaignMembers)
      .values({ campaignId: 'age-of-umbra', userId: ada, role: 'player', ghost: 1 })
      .onConflictDoUpdate({
        target: [schema.campaignMembers.campaignId, schema.campaignMembers.userId],
        set: { ghost: 1 }
      })
    const rewrite = await click('out', { id: '1001', name: 'Ada' })
    expect(rewrite.type).toBe(InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE)
    expect(rewrite.data.content).toContain('You’re marked as not playing in this campaign.')
    expect(await db(env).select().from(schema.attendance).all()).toMatchObject([{ intent: 'in' }])
  })

  it('renders from D1, never from the message the click came from', async () => {
    const rewrite = await click('in', { id: '1001', name: 'Ada' })
    // The incoming message claimed 99. The database said one.
    expect(countIn(rewrite)).toBe(1)
  })

  it('lets someone change their mind without leaving two rows', async () => {
    await click('in', { id: '1001', name: 'Ada' })
    const rewrite = await click('out', { id: '1001', name: 'Ada' })

    expect(rewrite.data.content).toContain('**Can’t make it (1)** — Ada')
    expect(rewrite.data.content).not.toContain('**Hell yeah (1)**')
    expect(await db(env).select().from(schema.attendance).all()).toHaveLength(1)
  })

  it('answers a repeat tap privately and leaves the post alone', async () => {
    await click('in', { id: '1001', name: 'Ada' })
    const again = await click('in', { id: '1001', name: 'Ada' })

    expect(again.type).toBe(InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE)
    expect(again.data.content).toContain('already in')
    expect(again.data.content).toContain('I can’t make it')

    await click('out', { id: '1001', name: 'Ada' })
    const out = await click('out', { id: '1001', name: 'Ada' })
    expect(out.type).toBe(InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE)
    expect(out.data.content).toContain('Hell yeah')

    // And switching back un-cancels: the post is derived, not stored.
    const back = await click('in', { id: '1001', name: 'Ada' })
    expect(back.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
    expect(back.data.content).not.toContain('CANCELLED')
  })

  it('serialises simultaneous clicks: no two of them read the same tally', async () => {
    const [first, second] = await Promise.all([
      click('in', { id: '1001', name: 'Ada' }),
      click('in', { id: '1002', name: 'Bob' })
    ])

    // Whichever went second saw both. Neither saw the other's reading.
    expect([countIn(first), countIn(second)].sort()).toEqual([1, 2])
    expect(await db(env).select().from(schema.attendance).all()).toHaveLength(2)
  })

  it('remembers the clicker and keeps their name cache current', async () => {
    await click('in', { id: '1001', name: 'Ada' })
    expect((await getUser(env, await personOfDiscord(env, '1001' as DiscordId)))?.globalName).toBe(
      'Ada'
    )

    await click('maybe', { id: '1001', name: 'Ada Lovelace' })
    expect((await getUser(env, await personOfDiscord(env, '1001' as DiscordId)))?.globalName).toBe(
      'Ada Lovelace'
    )
  })

  it('keeps its buttons, so the post stays clickable after every rewrite', async () => {
    const rewrite = await click('in', { id: '1001', name: 'Ada' })
    const ids = rewrite.data.components?.[0]?.components.map(c => c.custom_id)

    // A running campaign's session: the day-of reminder's two buttons, which are
    // the same `attend` ids as In and Out.
    expect(ids).toEqual(['o1:attend:in:age-of-umbra-s12', 'o1:attend:out:age-of-umbra-s12'])
  })
})

describe('Refresh', () => {
  it('re-renders without writing anything', async () => {
    await click('in', { id: '1001', name: 'Ada' })
    const before = await db(env).select().from(schema.attendance).get()

    const rewrite = await click('refresh', { id: '1002', name: 'Bob' })

    expect(rewrite.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
    expect(rewrite.data.content).toContain('**Hell yeah (1)** — Ada')
    // Refreshing is not answering: Bob said nothing by asking.
    expect(await db(env).select().from(schema.attendance).all()).toHaveLength(1)
    expect(await db(env).select().from(schema.attendance).get()).toEqual(before)
  })

  it('carries a fresh as-of line', async () => {
    const rewrite = await click('refresh', { id: '1001', name: 'Ada' })
    expect(rewrite.data.content).toMatch(/As of <t:\d+:R>/)
  })
})

describe('clicks that cannot be honoured', () => {
  it('retires a post whose session has been deleted', async () => {
    await env.DB.prepare('DELETE FROM sessions').run()
    const answer = await click('in', { id: '1001', name: 'Ada' })

    expect(answer.type).toBe(InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE)
    expect(answer.data.content).toMatch(/buttons don’t work/)
  })

  it('keeps a Session 0 to the people with a place, before the table starts', async () => {
    await db(env).update(schema.campaigns).set({ state: 'FORMING' })
    for (const arg of ['in', 'out', 'maybe', 'note']) {
      const answer = await click(arg, { id: '1001', name: 'Ada' })
      expect(answer.type).toBe(InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE)
      expect(answer.data.content).toBe('That is for the people in that campaign.')
    }
    expect(await db(env).select().from(schema.attendance).all()).toEqual([])
  })

  it('retires an id Kith minted but no longer understands', async () => {
    const answer = await click('sideways', { id: '1001', name: 'Ada' })
    expect(answer.data.content).toMatch(/buttons don’t work/)
  })

  it('retires a click with no session on it', async () => {
    const answer = await click('in', { id: '1001', name: 'Ada' }, '')
    expect(answer.data.content).toMatch(/buttons don’t work/)
  })
})
