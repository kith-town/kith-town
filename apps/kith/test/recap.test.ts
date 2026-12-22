import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { createApp } from '../src/http/app.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { RECAP_POST_TRIES, inParts } from '../src/logs/recap.ts'
import { decodeCustomId, encodeCustomId } from '../src/discord/custom-id.ts'
import { InteractionResponseType, InteractionType, MessageFlags } from '../src/discord/types.ts'
import { correctionPost } from '../src/attendance/register-post.ts'
import { registerRows } from '../src/attendance/assume.ts'
import { loadProjectionTarget } from '../src/projection/target.ts'
import { sessionLogs } from '../src/logs/session-log.ts'
import { fakeDiscord } from './discord.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addPerson } from './rows.ts'

/**
 * The first of the recap's two doors.
 *
 * A recap is appended and never replaced, which is what makes this modal
 * different from the note modal in every way that matters: it is not prefilled,
 * an empty box writes nothing rather than clearing something, and submitting
 * twice is two recaps. The post it was launched from is never rewritten.
 */
const discord = await fakeDiscord()
const app = createApp()
const START = Math.floor(Date.parse('2026-09-20T18:00:00Z') / 1000)
const SESSION_ID = 'umbra-s12'
const GM = 'gm-1'
const PLAYER = 'p-1'

let posts: { path: string; body: Record<string, unknown> }[] = []

async function seed() {
  await addCampaign('umbra', { discordChannelId: 'chan-1' })
  for (const [id, role] of [
    [GM, 'gm'],
    [PLAYER, 'player']
  ] as const) {
    await addPerson(id)
    await db(env).insert(schema.campaignMembers).values({ campaignId: 'umbra', userId: id, role })
  }
  await db(env)
    .insert(schema.sessions)
    .values({
      id: SESSION_ID,
      kind: 'campaign_session',
      campaignId: 'umbra',
      number: 12,
      startsAt: START,
      endsAt: START + 4 * 3600,
      state: 'PLAYED',
      threadId: 'thread-1'
    })
}

const click = (userId: string) =>
  discord.press(encodeCustomId({ action: 'recap', target: SESSION_ID }), { user: { id: userId } })

function submit(userId: string, value: string, target = SESSION_ID) {
  return discord.request({
    type: InteractionType.MODAL_SUBMIT,
    data: {
      custom_id: encodeCustomId({ action: 'recap-body', target }),
      components: [{ components: [{ custom_id: 'recap', value }] }]
    },
    member: { user: { id: userId, username: userId }, roles: [] },
    message: { id: 'msg-1', channel_id: 'chan-1' }
  })
}

async function send(request: Request) {
  const res = await app.fetch(request, discord.env(env))
  expect(res.status).toBe(200)
  return (await res.json()) as { type: number; data: Record<string, unknown> }
}

beforeEach(async () => {
  posts = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    )
    posts.push({
      path: url.pathname.replace('/api/v10', ''),
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    })
    return Response.json({ id: `msg-${posts.length}`, channel_id: 'chan-1' })
  }) as typeof fetch

  for (const table of [
    'jobs',
    'publications',
    'session_logs',
    'attendance',
    'campaign_members',
    'sessions',
    'campaigns',
    'game_days',
    'users',
    'settings',
    'circle_settings'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await seed()
})

describe('the button and the modal', () => {
  it('is on the correction post, under the toggles', async () => {
    const target = (await loadProjectionTarget(env, SESSION_ID))!
    const post = correctionPost(target, await registerRows(env, SESSION_ID), new Date())

    const rows = post.components as { components: { custom_id: string }[] }[]
    const last = rows.at(-1)!.components
    expect(last.map(b => decodeCustomId(b.custom_id)?.action)).toEqual(['recap', 'nogame'])
  })

  it('opens a modal that is not prefilled', async () => {
    const answer = await send(await click(GM))

    expect(answer.type).toBe(InteractionResponseType.MODAL)
    const input = (answer.data.components as { components: Record<string, unknown>[] }[])[0]!
      .components[0]!
    // A note is prefilled because an empty box there means "clear it". A recap
    // is appended and never replaced, so an empty box means nothing was written
    // and there is nothing to clear.
    expect(input).not.toHaveProperty('value')
    expect(input).toMatchObject({ custom_id: 'recap', required: false })
  })

  it('refuses somebody who did not run it, before they type anything', async () => {
    const answer = await send(await click(PLAYER))

    expect(answer.type).toBe(InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE)
    expect(answer.data.flags).toBe(MessageFlags.EPHEMERAL)
    expect(answer.data.content).toContain('Only whoever ran it')
  })

  it('degrades a click on a post whose session is gone', async () => {
    await env.DB.prepare('DELETE FROM sessions').run()
    const answer = await send(await click(GM))
    expect(answer.data.content).toContain('don’t do anything now')
  })
})

describe('submitting one', () => {
  it('stores the row and posts a new message in the thread', async () => {
    const answer = await send(await submit(GM, 'They took the Wreck.\n\nThen the tide came in.'))

    expect(answer.data.flags).toBe(MessageFlags.EPHEMERAL)
    const logs = await sessionLogs(env, SESSION_ID)
    expect(logs).toHaveLength(1)
    // Newlines survive: a recap is a message of its own, not a note rendered
    // inline on a post.
    expect(logs[0]?.body).toBe('They took the Wreck.\n\nThen the tide came in.')
    expect(logs[0]?.author).toBe(GM)

    await drainJobs(env)

    expect(posts).toMatchObject([{ path: '/channels/thread-1/messages' }])
    expect(posts[0]?.body).toMatchObject({
      content: expect.stringContaining('They took the Wreck.'),
      allowed_mentions: { parse: [], roles: [] }
    })
  })

  it('never rewrites the post it was launched from', async () => {
    const answer = await send(await submit(GM, 'a recap'))

    // The correction post's toggles are everybody else's to use. An
    // UPDATE_MESSAGE here would replace them with one person's confirmation,
    // permanently, because the post is never edited again.
    expect(answer.type).toBe(InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE)
    expect(answer.type).not.toBe(InteractionResponseType.UPDATE_MESSAGE)
  })

  it('appends, so submitting twice is two recaps', async () => {
    await send(await submit(GM, 'first'))
    await send(await submit(GM, 'second'))

    expect((await sessionLogs(env, SESSION_ID)).map(row => row.body)).toEqual(['first', 'second'])
  })

  it('writes nothing and posts nothing for an empty box', async () => {
    const answer = await send(await submit(GM, '   \n\n '))

    expect(answer.data.content).toContain('The box was empty')
    expect(await sessionLogs(env, SESSION_ID)).toEqual([])
    expect(posts).toEqual([])
  })

  it('refuses somebody who did not run it, and writes nothing', async () => {
    const answer = await send(await submit(PLAYER, 'I was there too'))

    // Asked again on submit: a permission checked only at the first step of a
    // multi-step interaction is a permission not checked at all.
    expect(answer.data.content).toContain('Only whoever ran it')
    expect(await sessionLogs(env, SESSION_ID)).toEqual([])
    expect(posts).toEqual([])
  })

  it('escapes what somebody wrote', async () => {
    await send(await submit(GM, '**not bold** and `not code`'))

    await drainJobs(env)
    // Somebody else's free text on a post Kith can never edit. A stray
    // backtick would break that post's layout permanently.
    expect(posts[0]?.body).toMatchObject({
      content: expect.stringContaining('\\*\\*not bold\\*\\*')
    })
  })

  it('falls back to the campaign channel for a session with no thread', async () => {
    await db(env)
      .update(schema.sessions)
      .set({ threadId: null })
      .where(eq(schema.sessions.id, SESSION_ID))

    await send(await submit(GM, 'a recap'))
    await drainJobs(env)

    expect(posts).toMatchObject([{ path: '/channels/chan-1/messages' }])
  })

  it('goes up whole when it is longer than one message', async () => {
    const long = Array.from({ length: 40 }, (_, n) => `Scene ${n}. ${'They ran. '.repeat(9)}`)
    await send(await submit(GM, long.join('\n\n')))
    await drainJobs(env)

    const said = posts.map(post => String(post.body.content))
    expect(said.length).toBeGreaterThan(1)
    for (const part of said) expect(part.length).toBeLessThanOrEqual(2000)
    expect(said.join('\n\n').match(/Scene \d+\./g)).toHaveLength(40)
  })

  it('goes on from the part Discord refused, once, however often it is sent', async () => {
    const inner = globalThis.fetch
    const long = `${'a '.repeat(900)}\n\n${'b '.repeat(900)}`
    let calls = 0
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      ++calls === 2 ? new Response('down', { status: 503 }) : inner(input, init)) as typeof fetch

    await send(await submit(GM, long))
    await drainJobs(env)
    expect(posts).toHaveLength(1)

    // The GM presses it again, not having seen the rest arrive.
    await send(await submit(GM, long))
    await drainJobs(env)
    expect(await sessionLogs(env, SESSION_ID)).toHaveLength(1)
    expect(posts.map(post => /b b/.test(String(post.body.content)))).toEqual([false, true])
  })

  it('stops trying after about two days, until it is sent again', async () => {
    await send(await submit(GM, 'a recap'))
    await db(env).update(schema.jobs).set({ attempts: RECAP_POST_TRIES })
    await drainJobs(env)
    expect(posts).toEqual([])
    expect(await db(env).select().from(schema.jobs).get()).toMatchObject({ state: 'done' })

    await send(await submit(GM, 'a recap'))
    await drainJobs(env)
    expect(posts).toHaveLength(1)
  })

  it('never cuts inside an escape or an emoji', () => {
    expect(inParts('aaa\\*b', 4)).toEqual(['aaa', '\\*b'])
    expect(inParts('aaa😀b', 4)).toEqual(['aaa', '😀b'])
    expect(inParts('short', 10)).toEqual(['short'])
  })

  it('degrades a submit whose session is gone', async () => {
    await env.DB.prepare('DELETE FROM sessions').run()
    const answer = await send(await submit(GM, 'a recap'))
    expect(answer.data.content).toContain('don’t do anything now')
  })
})
