import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/http/app.ts'
import { STATE_COOKIE } from '../src/console/cookies.ts'
import { ATTACH_COOKIE, MERGE_COOKIE } from '../src/console/attach.ts'
import { PERSON_COLUMNS } from '../src/people-move.ts'
import { NO_SITES, testEnv, visitor } from './helpers.ts'

/**
 * Attaching Discord later (Jrvs, 16 Dec: "Offer to merge"): somebody who
 * signed up by email attaches their Discord from Account. Everything Kith held
 * for them moves onto that Discord; when Kith already knew that Discord as
 * somebody, the two become one only once they say so.
 */
const app = createApp()
let me: { id: string; username: string; global_name: string }

const bindings = () => testEnv(NO_SITES)

const call = visitor(bindings)

const pairOf = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find(line => line.startsWith(`${name}=`))
    ?.split(';')[0]

async function signUp(): Promise<{ cookie: string; person: string }> {
  const made = await call('/auth/sign-up/', {
    method: 'POST',
    body: { name: 'Bea', email: 'bea@example.com', password: 'a long enough password' }
  })
  expect(made.status).toBe(200)
  // The session and the kit's proof of a sign-in just now, which attaching asks for.
  const cookie = made.headers
    .getSetCookie()
    .map(line => line.split(';')[0])
    .filter(pair => pair?.startsWith('kith_session=') || pair?.startsWith('kith_fresh='))
    .join('; ')
  expect(cookie).toContain('kith_fresh=')
  await env.DB.prepare('UPDATE sign_in_accounts SET email_verified_at = ?').bind(Date.now()).run()
  return { cookie, person: await personOf(cookie) }
}

const personOf = async (cookie: string) =>
  ((await (await call('/api/v1/session', { cookie })).json()) as { user: { id: string } }).user.id

/** Something of theirs on Kith: a circle they own. */
async function circleOf(cookie: string): Promise<string> {
  const made = await call('/api/v1/circles', { method: 'POST', cookie, body: { name: 'Folk' } })
  expect(made.status).toBe(201)
  return ((await made.json()) as { id: string }).id
}

const ownerOf = async (circleId: string) =>
  (
    await env.DB.prepare('SELECT owner_user_id AS owner FROM circles WHERE id = ?')
      .bind(circleId)
      .first<{ owner: string }>()
  )?.owner

const standIns = async () =>
  (
    await env.DB.prepare(
      "SELECT count(*) AS n FROM users WHERE discord_id LIKE 'account:%'"
    ).first<{
      n: number
    }>()
  )?.n

/** Kith's Discord sign-in coming back, from Account's Attach Discord or not. */
const callback = (cookie = '', attach = true) =>
  call('/console/callback?code=c1&state=s1', {
    cookie: [`${STATE_COOKIE}=s1`, attach ? `${ATTACH_COOKIE}=1` : '', cookie]
      .filter(Boolean)
      .join('; ')
  })

beforeEach(async () => {
  me = { id: '1001', username: 'ada', global_name: 'Ada' }
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('/oauth2/token'))
      return Response.json({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 604_800 })
    if (url.includes('/users/@me')) return Response.json(me)
    return Response.json({})
  }) as typeof fetch
  for (const table of [
    'publications',
    'attendance',
    'sessions',
    'feed_aliases',
    'campaign_members',
    'campaigns',
    'circle_organisers',
    'circles',
    'sign_in_sessions',
    'sign_in_tokens',
    'sign_in_attempts',
    'sign_in_accounts',
    'users'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
})

describe('attaching Discord to an account born by email', () => {
  it('starts Discord sign-in marked to attach, for somebody who signed in just now', async () => {
    const bea = await signUp()
    const response = await call('/console/login?attach=1&to=/account', { cookie: bea.cookie })
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toContain('discord.com')
    expect(pairOf(response, ATTACH_COOKIE)).toBe(`${ATTACH_COOKIE}=1`)
  })

  it('asks for a sign-in first, without one just now', async () => {
    const bea = await signUp()
    const stale = bea.cookie.replace(/; ?kith_fresh=[^;]*/, '')
    const response = await call('/console/login?attach=1&to=/account', { cookie: stale })
    const to = new URL(response.headers.get('location') ?? '', 'https://kith.test')
    expect(to.pathname).toBe('/sign-in/')
    expect(to.searchParams.get('to')).toBe('/console/login?attach=1&to=%2Faccount')
    expect(pairOf(response, ATTACH_COOKIE)).toBeUndefined()
    // And the callback will not attach on a session alone.
    const back = await callback(stale)
    expect(back.status).toBe(409)
    expect(await personOf(bea.cookie)).toBe(bea.person)
  })

  it('moves everything they had onto the Discord, in the same session', async () => {
    const bea = await signUp()
    expect(bea.person.startsWith('account:')).toBe(true)
    const circle = await circleOf(bea.cookie)

    const response = await callback(bea.cookie)
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/account?attached=discord')
    // No new session: the one they had now signs in as the Discord.
    expect(pairOf(response, 'kith_session')).toBeUndefined()

    expect(await personOf(bea.cookie)).toBe('1001')
    expect(await ownerOf(circle)).toBe('1001')
    expect(await standIns()).toBe(0)
    const ada = await env.DB.prepare('SELECT global_name AS name FROM users WHERE discord_id = ?')
      .bind('1001')
      .first<{ name: string }>()
    expect(ada?.name).toBe('Ada')
  })

  it('can be DMed once attached, and the kit takes them to Delete my data', async () => {
    const bea = await signUp()
    await callback(bea.cookie)
    const row = await env.DB.prepare('SELECT dm_state AS dm FROM users WHERE discord_id = ?')
      .bind('1001')
      .first<{ dm: string }>()
    expect(row?.dm).toBe('unknown')
    // Their things are the Discord's now: the kit's own delete would find none.
    const kitDelete = await call('/auth/delete-account/', { method: 'POST', cookie: bea.cookie })
    expect(kitDelete.status).toBe(409)
  })

  it('never signs in as somebody apart when the account signed out on the way', async () => {
    const response = await callback('')
    expect(response.status).toBe(409)
    expect(pairOf(response, 'kith_session')).toBeUndefined()
    const anyone = await env.DB.prepare('SELECT count(*) AS n FROM users').first<{ n: number }>()
    expect(anyone?.n).toBe(0)
  })

  it('keeps them GM of a table both of them sat at, merged', async () => {
    await callback('', false)
    const bea = await signUp()
    const circle = await circleOf(bea.cookie)
    const made = await call(`/api/v1/circles/${circle}/campaigns`, {
      method: 'POST',
      cookie: bea.cookie,
      body: { name: 'Embers' }
    })
    const table = ((await made.json()) as { id: string }).id
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO campaign_members (campaign_id, user_id, role, character_name) VALUES (?, ?, 'gm', 'Wren')"
      ).bind(table, bea.person),
      // Long ago, as Discord: a seat gone ghost, with an old character.
      env.DB.prepare(
        "INSERT INTO campaign_members (campaign_id, user_id, role, ghost, character_name) VALUES (?, '1001', 'player', 1, 'Old')"
      ).bind(table)
    ])
    const response = await callback(bea.cookie)
    const both = `${bea.cookie}; ${pairOf(response, MERGE_COOKIE)}`
    await call('/console/me/merge', { method: 'POST', cookie: both, body: { merge: true } })
    const seats = await env.DB.prepare(
      'SELECT user_id AS who, role, ghost, character_name AS character FROM campaign_members WHERE campaign_id = ?'
    )
      .bind(table)
      .all()
    expect(seats.results).toEqual([{ who: '1001', role: 'gm', ghost: 0, character: 'Wren' }])
  })

  it('keeps the only character either had, merged', async () => {
    await callback('', false)
    const bea = await signUp()
    const circle = await circleOf(bea.cookie)
    const made = await call(`/api/v1/circles/${circle}/campaigns`, {
      method: 'POST',
      cookie: bea.cookie,
      body: { name: 'Embers' }
    })
    const table = ((await made.json()) as { id: string }).id
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO campaign_members (campaign_id, user_id, role) VALUES (?, ?, 'player')"
      ).bind(table, bea.person),
      env.DB.prepare(
        "INSERT INTO campaign_members (campaign_id, user_id, role, ghost, character_name) VALUES (?, '1001', 'player', 1, 'Old')"
      ).bind(table)
    ])
    const response = await callback(bea.cookie)
    const both = `${bea.cookie}; ${pairOf(response, MERGE_COOKIE)}`
    await call('/console/me/merge', { method: 'POST', cookie: both, body: { merge: true } })
    const seat = await env.DB.prepare(
      'SELECT ghost, character_name AS character FROM campaign_members WHERE campaign_id = ?'
    )
      .bind(table)
      .first()
    expect(seat).toEqual({ ghost: 0, character: 'Old' })
  })

  it("merges a night's answers: an in stands, a GM's word stands, an out fails downwards", async () => {
    await callback('', false)
    const bea = await signUp()
    const circle = await circleOf(bea.cookie)
    const made = await call(`/api/v1/circles/${circle}/campaigns`, {
      method: 'POST',
      cookie: bea.cookie,
      body: { name: 'Embers' }
    })
    const table = ((await made.json()) as { id: string }).id
    const night = (id: string) =>
      env.DB.prepare(
        "INSERT INTO sessions (id, kind, campaign_id, starts_at, ends_at) VALUES (?, 'campaign_session', ?, 1, 2)"
      ).bind(id, table)
    const row = (
      session: string,
      who: string,
      intent: string | null,
      attended: number | null,
      source: string | null
    ) =>
      env.DB.prepare(
        'INSERT INTO attendance (session_id, user_id, intent, attended, attended_source) VALUES (?, ?, ?, ?, ?)'
      ).bind(session, who, intent, attended, source)
    await env.DB.batch([
      night('s-in'),
      night('s-gm'),
      night('s-out'),
      // Said in on the email account; silent and assumed absent as Discord.
      row('s-in', bea.person, 'in', 1, 'auto'),
      row('s-in', '1001', null, 0, 'auto'),
      // The GM marked the email account present.
      row('s-gm', bea.person, null, 1, 'gm'),
      row('s-gm', '1001', 'maybe', 0, 'auto'),
      // Out as Discord; assumed present by the email account's roster seat.
      row('s-out', bea.person, null, 1, 'auto'),
      row('s-out', '1001', 'out', 0, 'auto'),
      // In on one, out on the other: the in stands, and so does its register.
      night('s-both'),
      row('s-both', bea.person, 'in', 1, 'auto'),
      row('s-both', '1001', 'out', 0, 'auto')
    ])
    const response = await callback(bea.cookie)
    const both = `${bea.cookie}; ${pairOf(response, MERGE_COOKIE)}`
    await call('/console/me/merge', { method: 'POST', cookie: both, body: { merge: true } })
    const rows = await env.DB.prepare(
      'SELECT session_id AS night, user_id AS who, intent, attended, attended_source AS source FROM attendance ORDER BY session_id'
    ).all()
    expect(rows.results).toEqual([
      { night: 's-both', who: '1001', intent: 'in', attended: 1, source: 'auto' },
      { night: 's-gm', who: '1001', intent: 'maybe', attended: 1, source: 'gm' },
      { night: 's-in', who: '1001', intent: 'in', attended: 1, source: 'auto' },
      { night: 's-out', who: '1001', intent: 'out', attended: 0, source: 'auto' }
    ])
  })

  it('keeps the calendar links they had, merged, until they make new ones', async () => {
    await callback('', false)
    const bea = await signUp()
    const token = (
      await env.DB.prepare('SELECT feed_token AS t FROM users WHERE discord_id = ?')
        .bind(bea.person)
        .first<{ t: string }>()
    )?.t
    const response = await callback(bea.cookie)
    const both = `${bea.cookie}; ${pairOf(response, MERGE_COOKIE)}`
    await call('/console/me/merge', { method: 'POST', cookie: both, body: { merge: true } })
    expect((await call(`/ics/${token}/all.ics`)).status).toBe(200)
    await call('/console/me/feeds/rotate', { method: 'POST', cookie: bea.cookie })
    expect((await call(`/ics/${token}/all.ics`)).status).toBe(404)
  })

  it('offers to merge with the somebody Kith already knew, and merges on yes', async () => {
    // Ada signed in with Discord before, and owns a circle as that.
    const adaSignIn = await callback('', false)
    const ada = pairOf(adaSignIn, 'kith_session') ?? ''
    expect(await personOf(ada)).toBe('1001')
    const hers = await circleOf(ada)

    const bea = await signUp()
    const mine = await circleOf(bea.cookie)
    const response = await callback(bea.cookie)
    expect(response.headers.get('location')).toBe('/account?merge=discord')
    const offerCookie = pairOf(response, MERGE_COOKIE) ?? ''
    expect(offerCookie).not.toBe('')
    // Nothing moves until they say so.
    expect(await personOf(bea.cookie)).toBe(bea.person)

    // A reminder emailed to the email account: theirs still, merged.
    await env.DB.prepare(
      "INSERT INTO publications (id, surface, kind, target_id, remote_id, state) VALUES (?1, 'email', 'message', 's1', 'sent', 'published')"
    )
      .bind(`email:message:s1:day-of:1:${bea.person}`)
      .run()
    // Email reminders, turned on as the email account: still on, merged.
    await env.DB.prepare('UPDATE users SET email_reminders = 1 WHERE discord_id = ?')
      .bind(bea.person)
      .run()
    const both = `${bea.cookie}; ${offerCookie}`
    const offer = (await (await call('/console/me/merge', { cookie: both })).json()) as {
      offer: { name: string } | null
    }
    expect(offer.offer?.name).toBe('Ada')
    // Only for the account it was made to.
    expect(
      (
        (await (await call('/console/me/merge', { cookie: `${ada}; ${offerCookie}` })).json()) as {
          offer: unknown
        }
      ).offer
    ).toBeNull()

    const merged = await call('/console/me/merge', {
      method: 'POST',
      cookie: both,
      body: { merge: true }
    })
    expect(await merged.json()).toEqual({ merged: true })
    expect(await personOf(bea.cookie)).toBe('1001')
    expect(await personOf(ada)).toBe('1001')
    expect(await ownerOf(mine)).toBe('1001')
    expect(await ownerOf(hers)).toBe('1001')
    expect(await standIns()).toBe(0)
    const reminders = await env.DB.prepare(
      "SELECT email_reminders AS on_ FROM users WHERE discord_id = '1001'"
    ).first<{ on_: number }>()
    expect(reminders?.on_).toBe(1)
    const emailed = await env.DB.prepare(
      "SELECT id FROM publications WHERE surface = 'email'"
    ).all<{ id: string }>()
    expect(emailed.results).toEqual([{ id: 'email:message:s1:day-of:1:1001' }])

    // One person, so Delete my data takes both ways in.
    const deleted = await call('/console/me/delete', { method: 'POST', cookie: bea.cookie })
    expect(deleted.status).toBe(200)
    const left = await env.DB.prepare('SELECT count(*) AS n FROM sign_in_accounts').first<{
      n: number
    }>()
    expect(left?.n).toBe(0)
  })

  it('keeps both apart on not now', async () => {
    await callback('', false)
    const bea = await signUp()
    const response = await callback(bea.cookie)
    const both = `${bea.cookie}; ${pairOf(response, MERGE_COOKIE)}`
    const answer = await call('/console/me/merge', {
      method: 'POST',
      cookie: both,
      body: { merge: false }
    })
    expect(await answer.json()).toEqual({ merged: false })
    expect(await personOf(bea.cookie)).toBe(bea.person)
    const linked = await env.DB.prepare(
      'SELECT count(*) AS n FROM sign_in_accounts WHERE linked_discord_id IS NOT NULL'
    ).first<{ n: number }>()
    expect(linked?.n).toBe(0)
  })

  it('refuses a merge nobody offered, and one from another site', async () => {
    const bea = await signUp()
    const refused = await call('/console/me/merge', {
      method: 'POST',
      cookie: bea.cookie,
      body: { merge: true }
    })
    expect(refused.status).toBe(409)
    const elsewhere = await app.fetch(
      new Request('https://kith.test/console/me/merge', {
        method: 'POST',
        headers: { origin: 'https://evil.test', cookie: bea.cookie },
        body: '{"merge":true}'
      }),
      bindings()
    )
    expect(elsewhere.status).toBe(403)
  })

  it('will not attach a Discord another account attached first', async () => {
    const bea = await signUp()
    await env.DB.prepare(
      "INSERT INTO sign_in_accounts (account_id, name, linked_discord_id, created_at, updated_at) VALUES ('other', 'Cy', '1001', ?1, ?1)"
    )
      .bind(Date.now())
      .run()
    const response = await callback(bea.cookie)
    expect(response.status).toBe(409)
    expect(await personOf(bea.cookie)).toBe(bea.person)
  })
})

describe('the person-keyed columns movePerson knows', () => {
  it('names every column that points at a person', async () => {
    const tables = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'"
    ).all<{ name: string }>()
    const pointing: string[] = []
    for (const { name } of tables.results) {
      const keys = await env.DB.prepare(`PRAGMA foreign_key_list(${name})`).all<{
        table: string
        to: string
        from: string
      }>()
      for (const key of keys.results)
        if (key.table === 'users' && key.to === 'id') pointing.push(`${name}.${key.from}`)
    }
    const known = new Set(PERSON_COLUMNS.map(([table, column]) => `${table}.${column}`))
    expect(pointing.filter(column => !known.has(column))).toEqual([])
  })

  it('names every column called like one, foreign key or not', async () => {
    const tables = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' AND name NOT LIKE 'sign_in_%' AND name <> 'users'"
    ).all<{ name: string }>()
    const known = new Set(PERSON_COLUMNS.map(([table, column]) => `${table}.${column}`))
    const missing: string[] = []
    for (const { name } of tables.results) {
      const columns = await env.DB.prepare(`PRAGMA table_info(${name})`).all<{ name: string }>()
      for (const column of columns.results)
        if (
          /(^|_)(user_id|author|sender|by)$/.test(column.name) &&
          !known.has(`${name}.${column.name}`)
        )
          missing.push(`${name}.${column.name}`)
    }
    expect(missing).toEqual([])
  })
})
