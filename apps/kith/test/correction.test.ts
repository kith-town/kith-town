import { env } from 'cloudflare:test'
import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { createApp } from '../src/http/app.ts'
import { encodeCustomId, decodeCustomId } from '../src/discord/custom-id.ts'
import { InteractionResponseType } from '../src/discord/types.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { armAssume, registerRows } from '../src/attendance/assume.ts'
import { correctionPost, toggleKey } from '../src/attendance/register-post.ts'
import { loadProjectionTarget } from '../src/projection/target.ts'
import { fakeDiscord } from './discord.ts'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { resetSettings } from './reset-settings.ts'
import { AGE_OF_UMBRA, addAnswer, addMember, addPerson, seedRun } from './rows.ts'

/**
 * The register is what flake memory reads, so a register anybody can edit is a
 * register nobody can rely on. These are mostly about who may not touch it.
 */
const discord = await fakeDiscord()
const app = createApp()
const SESSION_ID = 'age-of-umbra-s12'
const STARTS_AT = Date.parse('2026-09-20T19:00:00Z') / 1000
const GM = 'gm-1'

let posts: { path: string; body: Record<string, unknown> }[] = []

const session = {
  number: 12,
  startsAt: STARTS_AT,
  endsAt: STARTS_AT + 4 * 3600,
  location: 'The Wreck'
}

interface Reply {
  type: number
  data: { content?: string; components?: { components: { custom_id: string; label: string }[] }[] }
}

async function click(
  customId: string,
  userId: string,
  components?: { components: { custom_id: string; style?: number }[] }[]
): Promise<Reply> {
  const res = await app.fetch(
    await discord.press(customId, {
      user: { id: userId },
      message: { id: 'm1', channel_id: 'thread-1', ...(components ? { components } : {}) }
    }),
    discord.env(env)
  )
  expect(res.status).toBe(200)
  return (await res.json()) as Reply
}

async function member(id: string, role: 'gm' | 'player', intent: 'in' | 'out' | null) {
  await addPerson(id, id)
  await addMember('age-of-umbra', id, { role })
  if (intent !== null) await addAnswer(SESSION_ID, id, intent)
}

function register(userId: string) {
  return db(env)
    .select()
    .from(schema.attendance)
    .where(and(eq(schema.attendance.sessionId, SESSION_ID), eq(schema.attendance.userId, userId)))
    .get()
}

const toggleFor = (userId: string) =>
  encodeCustomId({ action: 'attended', arg: userId, target: SESSION_ID })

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
    return Response.json({ id: `msg-${posts.length}`, channel_id: 'thread-1' })
  }) as typeof fetch

  for (const table of [
    'publications',
    'attendance',
    'campaign_members',
    'jobs',
    'sessions',
    'campaigns',
    'users',
    'settings',
    'circle_settings'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await seedRun(AGE_OF_UMBRA, session)
  await env.DB.prepare('DELETE FROM jobs').run()
  await env.DB.prepare("UPDATE sessions SET thread_id = 'thread-1'").run()
})

describe('the post', () => {
  it('goes up when the session is assumed, with a toggle each', async () => {
    await member(GM, 'gm', 'in')
    await member('p-1', 'player', 'in')
    await member('p-2', 'player', null)
    await armAssume(env, SESSION_ID, Math.floor(Date.now() / 1000) - 60)

    await drainJobs(env)

    // The register is the GM's alone, so it goes to them by DM.
    expect(posts[0]).toMatchObject({ path: '/users/@me/channels', body: { recipient_id: GM } })
    const post = posts.at(-1)!
    expect(post.path).toBe('/channels/msg-1/messages')
    expect(post.body.content).toContain('Who came?')
    // Three of three: the campaign has a roster and no quorum, so the evening ran
    // under the veto rule, and `p-2` saying nothing was the rule's own yes rather
    // than an absence to assume. The toggles are how the GM says otherwise.
    expect(post.body.content).toContain('3 of 3')

    const buttons = (post.body.components as { components: { custom_id: string }[] }[]).flatMap(
      row => row.components
    )
    // A toggle each, and Recap and Game was cancelled underneath them.
    expect(buttons).toHaveLength(5)
    const toggles = buttons.filter(b => decodeCustomId(b.custom_id)?.action === 'attended')
    expect(toggles.map(b => decodeCustomId(b.custom_id)?.arg).sort()).toEqual([GM, 'p-1', 'p-2'])
    expect(buttons.some(b => decodeCustomId(b.custom_id)?.action === 'recap')).toBe(true)
  })

  it('says nothing for a session nobody was on', async () => {
    await armAssume(env, SESSION_ID, Math.floor(Date.now() / 1000) - 60)
    await drainJobs(env)

    // A post with no buttons is a post that says nothing.
    expect(posts).toEqual([])
  })

  it('is posted once, however often the job runs', async () => {
    await member(GM, 'gm', 'in')
    await armAssume(env, SESSION_ID, Math.floor(Date.now() / 1000) - 60)
    await drainJobs(env)

    await armAssume(env, SESSION_ID, Math.floor(Date.now() / 1000) - 60)
    await drainJobs(env)

    // Opening the DM, and the one message in it.
    expect(posts.map(p => p.path)).toEqual(['/users/@me/channels', '/channels/msg-1/messages'])
  })

  it("goes in the thread instead when the GM's DMs are closed", async () => {
    await member(GM, 'gm', 'in')
    const healthy = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      )
      if (url.pathname.endsWith('/channels/msg-1/messages')) {
        posts.push({ path: 'refused', body: {} })
        return Response.json(
          { code: 50007, message: 'Cannot send messages to this user' },
          { status: 403 }
        )
      }
      return healthy(input, init)
    }) as typeof fetch
    await armAssume(env, SESSION_ID, Math.floor(Date.now() / 1000) - 60)
    await drainJobs(env)

    expect(posts.at(-1)?.path).toBe('/channels/thread-1/messages')
    expect(String(posts.at(-1)?.body.content)).toContain('Who came?')
  })
})

describe('the toggle', () => {
  beforeEach(async () => {
    // Under a count, so that `out` is somebody who is not coming rather than a veto
    // that says the evening could not run — which would assume everybody absent and
    // make this a test about the veto rule instead of about the toggle. The toggle
    // itself is rule-agnostic, and `test/assume.test.ts` is where each rule's
    // register is pinned.
    await db(env)
      .update(schema.campaigns)
      .set({ quorum: 3 })
      .where(eq(schema.campaigns.id, 'age-of-umbra'))
    await member(GM, 'gm', 'in')
    await member('p-1', 'player', 'out')
    await armAssume(env, SESSION_ID, Math.floor(Date.now() / 1000) - 60)
    await drainJobs(env)
  })

  it('flips one person and says a person decided it', async () => {
    expect(await register('p-1')).toMatchObject({ attended: 0, attendedSource: 'auto' })

    const reply = await click(toggleFor('p-1'), GM)

    expect(reply.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
    expect(await register('p-1')).toMatchObject({ attended: 1, attendedSource: 'gm' })
  })

  it('rewrites its own message with what was just written', async () => {
    const reply = await click(toggleFor('p-1'), GM)

    expect(reply.data.content).toContain('2 of 2')
    const buttons = reply.data.components!.flatMap(row => row.components)
    expect(buttons.find(b => decodeCustomId(b.custom_id)?.arg === 'p-1')?.label).toContain('✓')
  })

  it('says what the button offered, though the site has said it since', async () => {
    // The post still shows them as absent; the GM ticked them on the session's page.
    const post = { components: [{ custom_id: toggleFor('p-1'), style: 2 }] }
    await db(env)
      .update(schema.attendance)
      .set({ attended: 1, attendedSource: 'gm' })
      .where(eq(schema.attendance.userId, 'p-1'))
    await click(toggleFor('p-1'), GM, [post])
    expect(await register('p-1')).toMatchObject({ attended: 1, attendedSource: 'gm' })
    post.components[0]!.style = 3
    await click(toggleFor('p-1'), GM, [post])
    expect(await register('p-1')).toMatchObject({ attended: 0, attendedSource: 'gm' })
  })

  it('flips back', async () => {
    await click(toggleFor('p-1'), GM)
    await click(toggleFor('p-1'), GM)

    expect(await register('p-1')).toMatchObject({ attended: 0, attendedSource: 'gm' })
  })

  it('turns away anybody who is not running it, and says why', async () => {
    const reply = await click(toggleFor('p-1'), 'p-1')

    // A button that appears to do nothing reads as broken rather than as
    // forbidden, so this is a sentence and not a silent no-op.
    expect(reply.type).toBe(InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE)
    expect(reply.data.content).toContain('Only whoever ran the session')
    expect(await register('p-1')).toMatchObject({ attended: 0, attendedSource: 'auto' })
  })

  it('survives the assume job running again afterwards', async () => {
    await click(toggleFor('p-1'), GM)

    await armAssume(env, SESSION_ID, Math.floor(Date.now() / 1000) - 60)
    await drainJobs(env)

    // `gm` is the point of the flag: it is what stops a re-run putting Kith's
    // guess back over somebody's answer.
    expect(await register('p-1')).toMatchObject({ attended: 1, attendedSource: 'gm' })
  })

  it('degrades to the retired-post response for a session that is gone', async () => {
    await env.DB.prepare('DELETE FROM sessions').run()

    const reply = await click(toggleFor('p-1'), GM)
    expect(reply.data.content).toContain('retired')
  })
})

describe('a post Discord refused', () => {
  it('goes up on the retry, so the register is still correctable', async () => {
    await member(GM, 'gm', 'in')
    await member('p-1', 'player', 'in')
    await armAssume(env, SESSION_ID, Math.floor(Date.now() / 1000) - 60)

    // Discord refuses the post. `assumeAttendance` has already marked the
    // session PLAYED inside the same call.
    const healthy = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      )
      if (/\/channels\/(thread-1|msg-\d+)\/messages$/.test(url.pathname)) {
        return Response.json({ code: 50001, message: 'Missing Access' }, { status: 403 })
      }
      return healthy(input, init)
    }) as typeof fetch

    await drainJobs(env)
    expect(
      await db(env)
        .select({ state: schema.sessions.state })
        .from(schema.sessions)
        .where(eq(schema.sessions.id, SESSION_ID))
        .get()
    ).toMatchObject({ state: 'PLAYED' })

    globalThis.fetch = healthy
    posts = []
    await db(env).update(schema.jobs).set({ state: 'pending', attempts: 0 })

    await drainJobs(env)

    // Returning nothing for an already-PLAYED session made the state write the
    // thing that enforced "once", and left the organiser with a register they
    // could never correct — assumed for everybody, with no post to flip anyone
    // on. The claim in postNoticeOnce is what makes the post once.
    const post = posts.at(-1)
    expect(post?.path).toMatch(/^\/channels\/msg-\d+\/messages$/)
    expect(String(post?.body.content)).toContain('Who came?')
  })

  it('still posts only one when the first attempt landed', async () => {
    await member(GM, 'gm', 'in')
    await armAssume(env, SESSION_ID, Math.floor(Date.now() / 1000) - 60)
    await drainJobs(env)
    posts = []

    await db(env).update(schema.jobs).set({ state: 'pending', attempts: 0 })
    await drainJobs(env)

    expect(posts.filter(post => post.path === '/channels/thread-1/messages')).toEqual([])
  })

  it('does not rewrite a register the GM has already corrected', async () => {
    await member(GM, 'gm', 'in')
    await member('p-1', 'player', 'in')
    await armAssume(env, SESSION_ID, Math.floor(Date.now() / 1000) - 60)
    await drainJobs(env)

    await click(toggleFor('p-1'), GM)
    await db(env).update(schema.jobs).set({ state: 'pending', attempts: 0 })

    await drainJobs(env)

    expect(await register('p-1')).toMatchObject({ attended: 0, attendedSource: 'gm' })
  })
})

describe('Game was cancelled', () => {
  async function played() {
    await member(GM, 'gm', 'in')
    await member('p-1', 'player', 'in')
    await armAssume(env, SESSION_ID, Math.floor(Date.now() / 1000) - 60)
    await drainJobs(env)
    posts = []
  }
  const state = () =>
    db(env)
      .select({ state: schema.sessions.state })
      .from(schema.sessions)
      .where(eq(schema.sessions.id, SESSION_ID))
      .get()
      .then(r => r?.state)

  it('turns a played evening into a cancelled one, with nobody down as having come, and posts nothing', async () => {
    await played()
    expect(await state()).toBe('PLAYED')

    const reply = await click(encodeCustomId({ action: 'nogame', target: SESSION_ID }), GM)

    expect(reply.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
    expect(String(reply.data.content)).toContain('marked as cancelled')
    expect(reply.data.components).toEqual([])
    expect(await state()).toBe('CANCELLED')
    const rows = await db(env)
      .select()
      .from(schema.attendance)
      .where(eq(schema.attendance.sessionId, SESSION_ID))
      .all()
    expect(rows.every(r => r.attended === null)).toBe(true)
    expect(posts.filter(p => p.path.endsWith('/messages'))).toEqual([])
  })

  it("is the GM's alone", async () => {
    await played()
    const reply = await click(encodeCustomId({ action: 'nogame', target: SESSION_ID }), 'p-1')
    expect(reply.type).toBe(InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE)
    expect(await state()).toBe('PLAYED')
  })
})

describe('somebody whose id is not a Discord id', () => {
  it('is toggled by the button the post gives them', async () => {
    const bea = 'account:0b6c8f0e-6f1e-4c39-9d0a-5a4f1c2b3d4e'
    await member(GM, 'gm', 'in')
    await member(bea, 'player', 'in')
    const target = await loadProjectionTarget(env, SESSION_ID)
    if (!target) throw new Error('no session')
    const post = correctionPost(target, await registerRows(env, SESSION_ID), new Date())
    const ids = JSON.stringify(post.components).match(/o1:attended:[^"]+/g) ?? []
    const hers = ids.find(id => id.includes('5a4f1c2b3d4e')) ?? ''
    await click(hers, GM)
    expect((await register(bea))?.attendedSource).toBe('gm')
  })

  it('is still toggled by it once they have merged into another account', async () => {
    const before = '1c7d9f1f-7a2f-4d4a-8e1b-6b5a2d3c4e5f'
    const cy = 'account:2d8e0a20-8b30-4e5b-9f2c-7c6b3e4d5f60'
    await member(GM, 'gm', 'in')
    await member(cy, 'player', 'in')
    await env.DB.prepare('INSERT INTO person_ids (old_id, user_id) VALUES (?, ?)')
      .bind(before, cy)
      .run()
    await click(
      encodeCustomId({ action: 'attended', arg: toggleKey(before), target: SESSION_ID }),
      GM
    )
    expect((await register(cy))?.attendedSource).toBe('gm')
  })
})
