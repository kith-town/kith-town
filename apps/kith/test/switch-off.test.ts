import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { NEXT_COOKIE, SESSION_COOKIE, STATE_COOKIE } from '../src/console/cookies.ts'
import { HAND_OFF_PATH } from '../src/console/hand-off.ts'
import { db, schema } from '../src/db/index.ts'
import { backOn, onAgain, passingThrough } from '../src/http/account-routes.ts'
import { gmOf } from '../src/campaigns/roster.ts'
import { adminUser } from '../src/discord/admin-dm.ts'
import { setSetting, SETTING_KEYS } from '../src/db/settings.ts'
import { FIRST_CIRCLE_ID } from '../src/db/schema.ts'
import type { PersonId } from '../src/people.ts'
import { project } from '../src/queue/consumer.ts'
import { openDmTo } from '../src/discord/to-person.ts'
import type { Env } from '../src/env.ts'
import { drainJobs } from '../src/jobs/drain.ts'
import { createApp } from '../src/http/app.ts'
import { heldBack } from '../src/jobs/held.ts'
import { CANCELLED_NOTICE_JOB } from '../src/sessions/lifecycle.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { isOff, switchOff, switchOn } from '../src/privacy/switch-off.ts'
import { loadProjectionTarget } from '../src/projection/target.ts'
import { testEnv } from './helpers.ts'
import { makeGm } from './gm.ts'
import { addCampaign, addMember, addPerson, addSession } from './rows.ts'
import { signedIn } from './sign-in.ts'

/**
 * Deleting a Kith.town account switches it off: nothing is erased, nobody sees
 * the campaigns only they run, and signing in on Kith.town brings it all back.
 */
const app = createApp()
const GM = '1001'
const PLAYER = '1002'
const SOON = Math.floor(Date.now() / 1000) + 3 * 86_400

const get = (path: string, cookie?: string) =>
  app.fetch(
    new Request(`https://kith.test${path}`, {
      redirect: 'manual',
      ...(cookie ? { headers: { cookie } } : {})
    }),
    testEnv({ DISCORD_BOT_TOKEN: undefined })
  )
const session = async (id: string) => `${SESSION_COOKIE}=${await signedIn(env, id)}`
const hidden = async (id = 'mine') =>
  (await env.DB.prepare('SELECT off_at FROM campaigns WHERE id = ?')
    .bind(id)
    .first<{ off_at: number | null }>())!.off_at !== null
const count = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())!.n

const jobs = async () =>
  (
    await env.DB.prepare(
      'SELECT id, state, run_at > unixepoch() AS later FROM jobs ORDER BY id'
    ).all<{ id: string; state: string; later: number }>()
  ).results

beforeEach(async () => {
  for (const table of [
    'jobs',
    'audit_log',
    'api_tokens',
    'sign_in_passes',
    'sign_in_sessions',
    'sign_in_accounts',
    'sessions',
    'campaign_members',
    'campaigns',
    'users'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await makeGm(env, null)
  await addPerson(GM, 'Ada')
  await addPerson(PLAYER, 'Bo')
  await addCampaign('mine')
  await addMember('mine', GM, { role: 'gm' })
  await addMember('mine', PLAYER)
  await addSession('mine-s1', 'mine', SOON)
})

describe('switching an account off', () => {
  it('erases nothing, signs them out everywhere and hides the campaigns only they run', async () => {
    const cookie = await session(GM)
    const res = await app.fetch(
      new Request('https://kith.test/console/me/off', {
        method: 'POST',
        headers: { cookie, origin: 'https://kith.test' }
      }),
      testEnv()
    )
    expect(res.status).toBe(200)
    expect(((await res.json()) as { said: string }).said).toContain('brings it all back')
    expect(res.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=;`)

    expect(await isOff(env, GM)).toBe(true)
    expect(await hidden()).toBe(true)
    expect(await count('SELECT count(*) AS n FROM sign_in_sessions')).toBe(0)
    expect(await count('SELECT count(*) AS n FROM campaign_members')).toBe(2)
    expect(await loadProjectionTarget(env, 'mine-s1')).toBeUndefined()
    expect(await loadProjectionTarget(env, 'mine-s1', { evenOff: true })).toBeDefined()

    const theirs = await get('/api/v1/campaigns/mine', await session(PLAYER))
    expect(theirs.status).toBe(404)
  })

  it('holds the jobs of a hidden campaign until it is back', async () => {
    await addSession('gone', 'mine', SOON - 30 * 86_400)
    const job = (id: string, kind: string, sessionId: string) =>
      db(env)
        .insert(schema.jobs)
        .values({ id, kind, payload: { sessionId }, idempotencyKey: id, runAt: SOON })
    await job('late', 'reminder.step', 'gone')
    await job('register', 'attendance.assume', 'gone')
    await job('changes', 'reminder.step', 'mine-s1')
    await switchOff(env, GM, new Date())
    await env.DB.prepare('UPDATE jobs SET run_at = 1').run()
    const sent: unknown[] = []
    const OUTBOX = {
      send: async (body: unknown) => void sent.push(body)
    } as unknown as Env['OUTBOX']
    await drainJobs(testEnv({ OUTBOX }))
    expect(await jobs()).toEqual([
      { id: 'changes', state: 'pending', later: 1 },
      // A reminder of an evening already past has nobody to reach.
      { id: 'late', state: 'done', later: 0 },
      { id: 'register', state: 'pending', later: 1 },
      // Projecting it takes it down.
      { id: 'session.project:mine-s1', state: 'done', later: 0 }
    ])
    expect(sent).toHaveLength(1)

    // Back: what was held is let go, and a reminder that is late by now is dropped.
    await env.DB.prepare('UPDATE sessions SET starts_at = 5 WHERE id = ?').bind('mine-s1').run()
    await switchOn(env, GM)
    expect((await jobs()).map(row => row.later)).toEqual([0, 0, 0, 0])
    await env.DB.prepare("UPDATE jobs SET state = 'done' WHERE id = 'register'").run()
    await drainJobs(testEnv())
    expect((await jobs())[0]).toMatchObject({ id: 'changes', state: 'done' })
  })

  it('still tells the table of an evening called off just before', async () => {
    await setSetting(env, SETTING_KEYS.guildId, 'g-off', FIRST_CIRCLE_ID)
    await env.DB.prepare("UPDATE campaigns SET discord_channel_id = 'chan-off'").run()
    await env.DB.prepare("UPDATE sessions SET state = 'CANCELLED'").run()
    await db(env)
      .insert(schema.jobs)
      .values({
        id: 'off',
        kind: CANCELLED_NOTICE_JOB,
        payload: { sessionId: 'mine-s1' },
        idempotencyKey: 'off',
        runAt: 0
      })
    await switchOff(env, GM, new Date())
    const real = globalThis.fetch
    const posted: string[] = []
    globalThis.fetch = (async (at: RequestInfo | URL) => {
      posted.push(String(at instanceof Request ? at.url : at))
      return Response.json({ id: 'msg-off' })
    }) as typeof fetch
    try {
      await drainJobs(testEnv())
    } finally {
      globalThis.fetch = real
    }
    expect(posted.filter(url => url.endsWith('/channels/chan-off/messages'))).toHaveLength(1)
    expect((await jobs()).find(row => row.id === 'off')).toMatchObject({ state: 'done' })
  })

  it('leaves alone a job let go while it was being held', async () => {
    await env.DB.prepare(
      "INSERT INTO jobs (id, kind, payload, idempotency_key, run_at) VALUES ('dm', 'reminder.step', ?, 'dm', 5)"
    )
      .bind(JSON.stringify({ sessionId: 'mine-s1' }))
      .run()
    await switchOff(env, GM, new Date())
    const taken = {
      id: 'dm',
      kind: 'reminder.step',
      payload: { sessionId: 'mine-s1' },
      attempts: 0
    }
    const now = Math.floor(Date.now() / 1000)
    expect(await heldBack(env, taken as never, now)).toBe(true)
    const at = () => env.DB.prepare("SELECT run_at FROM jobs WHERE id = 'dm'").first('run_at')
    expect(await at()).toBe(5)
    await env.DB.prepare("UPDATE jobs SET state = 'claimed', attempts = 1 WHERE id = 'dm'").run()
    expect(await heldBack(env, taken as never, now)).toBe(true)
    expect(await at()).toBe(now + 3600)
  })

  it('needs somebody signed in', async () => {
    const res = await app.fetch(
      new Request('https://kith.test/console/me/off', {
        method: 'POST',
        headers: { origin: 'https://kith.test' }
      }),
      testEnv()
    )
    expect(res.status).toBe(401)
  })

  it('leaves a campaign another GM can run, until they go too', async () => {
    await addPerson('1003', 'Cy')
    await addMember('mine', '1003', { role: 'gm' })
    await switchOff(env, GM, new Date())
    expect(await hidden()).toBe(false)
    await switchOff(env, '1003', new Date())
    expect(await hidden()).toBe(true)
    await switchOn(env, GM)
    expect(await hidden()).toBe(false)
  })

  it('is no longer who runs a table with another GM', async () => {
    await addPerson('1003', 'Cy')
    await addMember('mine', '1003', { role: 'gm', joinedAt: SOON })
    expect(await gmOf(env, 'mine')).toBe(GM)
    await switchOff(env, GM, new Date())
    expect(await gmOf(env, 'mine')).toBe('1003')
    await expect(openDmTo(env, GM)).rejects.toMatchObject({ code: 50007 })
  })

  it('settles again when who runs it changes, and once its GM is erased', async () => {
    await addPerson('1003', 'Cy')
    await addMember('mine', '1003', { role: 'gm' })
    await switchOff(env, GM, new Date())
    await deleteUserData(env, '1003')
    expect(await hidden()).toBe(true)
    // Erased from a session that passed through to a game site, still switched off.
    const res = await app.fetch(
      new Request('https://kith.test/console/me/delete', {
        method: 'POST',
        headers: { cookie: await session(GM), origin: 'https://kith.test' }
      }),
      testEnv()
    )
    expect(res.status).toBe(200)
    // Nobody is left to come back, so its players have it again.
    expect(await hidden()).toBe(false)
  })

  it('shows a campaign that came to somebody whose account is on, once they sign in', async () => {
    await switchOff(env, GM, new Date())
    await addPerson('1003', 'Cy')
    await addMember('mine', '1003', { role: 'gm' })
    expect(await hidden()).toBe(true)
    await switchOn(env, '1003')
    expect(await hidden()).toBe(false)
  })

  it('leaves the campaigns they only play in', async () => {
    await switchOff(env, PLAYER, new Date())
    expect(await hidden()).toBe(false)
  })
})

describe('coming back', () => {
  const signIn = (next?: string) => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input)
      if (url.includes('/oauth2/token'))
        return Response.json({ access_token: 'at', refresh_token: 'rt', expires_in: 604_800 })
      if (url.includes('/users/@me'))
        return Response.json({ id: GM, username: 'ada', global_name: 'Ada' })
      return new Response('unexpected', { status: 500 })
    }) as typeof fetch
    const cookies = [`${STATE_COOKIE}=s1`]
    if (next) cookies.push(`${NEXT_COOKIE}=${encodeURIComponent(next)}`)
    return get('/console/callback?code=c1&state=s1', cookies.join('; '))
  }

  it('is a sign-in to Kith.town, and shows and posts everything again', async () => {
    await switchOff(env, GM, new Date())
    expect((await signIn()).status).toBe(302)
    expect(await isOff(env, GM)).toBe(false)
    expect(await hidden()).toBe(false)
    expect(await count("SELECT count(*) AS n FROM jobs WHERE id = 'session.project:mine-s1'")).toBe(
      1
    )
  })

  it('is not a sign-in passing through to a game site, which still works', async () => {
    await switchOff(env, GM, new Date())
    const onward = `${HAND_OFF_PATH}?for=salvageunion&state=${'S'.repeat(22)}&challenge=${'a'.repeat(64)}`
    const res = await signIn(onward)
    expect(res.status).toBe(302)
    expect(await isOff(env, GM)).toBe(true)
    expect(await hidden()).toBe(true)

    // Signed out of Kith.town with that cookie, and still handed on to the site.
    const cookie = (res.headers.getSetCookie().find(c => c.startsWith(SESSION_COOKIE)) ?? '').split(
      ';'
    )[0]!
    const me = (await (await get('/api/v1/me', cookie)).json()) as { signedIn?: boolean }
    expect(me.signedIn).not.toBe(true)
    const handed = await get(onward, cookie)
    expect(handed.status).toBe(302)
    expect(new URL(handed.headers.get('location')!).searchParams.get('code')).toMatch(
      /^[0-9a-f]{64}$/
    )
  })

  it('is told apart by where an email or Google sign-in goes', async () => {
    expect(passingThrough(undefined)).toBe(false)
    expect(passingThrough('/account')).toBe(false)
    expect(passingThrough(encodeURIComponent(`${HAND_OFF_PATH}?for=x`))).toBe(true)

    await switchOff(env, GM, new Date())
    const headers = { 'set-cookie': `${await session(GM)}; Path=/; HttpOnly` }
    await backOn(
      env,
      '/auth/sign-in/',
      Response.json({ to: `${HAND_OFF_PATH}?for=x` }, { headers })
    )
    expect(await isOff(env, GM)).toBe(true)
    await backOn(env, '/auth/sign-in/', Response.json({ to: '/signed-in' }))
    expect(await isOff(env, GM)).toBe(true)
    await backOn(env, '/auth/session/', Response.json({ person: GM }, { headers }))
    expect(await isOff(env, GM)).toBe(true)
    // A forgotten password set anew, which nothing says was asked for on Kith.town.
    await backOn(env, '/auth/password/reset/', Response.json({ to: '/signed-in' }, { headers }))
    expect(await isOff(env, GM)).toBe(true)
    await backOn(env, '/auth/sign-in/', Response.json({ to: '/signed-in' }, { headers }))
    expect(await isOff(env, GM)).toBe(false)
    // One asked for on Kith.town's own sign-in page, on the way to a page of its own.
    for (const to of ['/account', '/signed-in/?to=/']) {
      await env.DB.prepare('update users set off_at = 1 where discord_id = ?').bind(GM).run()
      await backOn(env, '/auth/password/reset/', Response.json({ to }, { headers }))
      expect(await isOff(env, GM)).toBe(false)
    }
  })
})

describe('Delete permanently, in the change history', () => {
  it('takes their characters out, and keeps only that they were added or taken off', async () => {
    const line = (action: string, by: string, detail: object) =>
      db(env)
        .insert(schema.auditLog)
        .values({
          id: `${action}-${by}`,
          action,
          actorUserId: by,
          targetType: 'campaign',
          targetId: 'mine',
          detail: detail as never
        })
    const played = {
      characterName: 'Wren',
      characterSheetUrl: 'https://duality.town/build/c/wren/',
      characterSite: 'duality-town'
    }
    await line('member.character', PLAYER, { userId: PLAYER, before: played, after: played })
    await line('member.remove', GM, { userId: PLAYER, before: { role: 'player', ...played } })
    await deleteUserData(env, PLAYER)
    const { results } = await env.DB.prepare(
      'SELECT action, detail FROM audit_log ORDER BY action'
    ).all<{ action: string; detail: string }>()
    expect(results.map(row => [row.action, JSON.parse(row.detail)])).toEqual([
      ['member.character', { before: {}, after: {} }],
      ['member.remove', { userId: PLAYER, before: { role: 'player' } }]
    ])
  })
})

describe('the edges of switching off', () => {
  const post = async (path: string, origin?: string) =>
    app.fetch(
      new Request(`https://kith.test${path}`, {
        method: 'POST',
        headers: { cookie: await session(GM), ...(origin ? { origin } : {}) }
      }),
      testEnv()
    )

  it('leaves only from Kith.town’s own page', async () => {
    for (const path of ['/console/me/off', '/console/me/delete'])
      for (const origin of [undefined, 'https://dev.kith.town'])
        expect((await post(path, origin)).status).toBe(403)
    expect(await isOff(env, GM)).toBe(false)
  })

  it('lets a sign-in through when switching back on fails', async () => {
    const broken = {
      DB: {
        prepare: () => {
          throw new Error('D1 is away')
        }
      }
    } as unknown as Env
    await expect(onAgain(broken, GM as PersonId)).resolves.toBeUndefined()
  })

  it('does not turn to an admin who is switched off', async () => {
    await setSetting(env, SETTING_KEYS.adminUserId, GM, FIRST_CIRCLE_ID)
    expect(await adminUser(env, FIRST_CIRCLE_ID)).toBe(GM)
    await switchOff(env, GM, new Date())
    expect(await adminUser(env, FIRST_CIRCLE_ID)).toBeUndefined()
  })

  it('voids a take-down that comes after the campaign shows again', async () => {
    // A test's, so nothing would put it back up: the take-down itself has to be dropped.
    await env.DB.batch([
      env.DB.prepare("UPDATE campaigns SET staging = 1 WHERE id = 'mine'"),
      env.DB.prepare("UPDATE sessions SET discord_event_id = 'e1' WHERE id = 'mine-s1'")
    ])
    await project({ kind: 'discord.event.delete', sessionId: 'mine-s1', hidden: true }, testEnv())
    const { event } = (await env.DB.prepare(
      "SELECT discord_event_id AS event FROM sessions WHERE id = 'mine-s1'"
    ).first<{ event: string | null }>())!
    expect(event).toBe('e1')
  })
})
