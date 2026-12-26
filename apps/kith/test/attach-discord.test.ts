import { env } from 'cloudflare:test'
import { ACCOUNT_ID, type DiscordId, type PersonId } from '../src/people.ts'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/http/app.ts'
import { STATE_COOKIE } from '../src/console/cookies.ts'
import { ATTACH_COOKIE, MERGE_COOKIE } from '../src/console/attach.ts'
import { INVITE_JOB } from '../src/jobs/invite.ts'
import { openKithSession, stillHeld } from '../src/console/session.ts'
import { currentPerson, ensureUser, personOfDiscord } from '../src/db/users.ts'
import { startWatch, WATCH_JOB, watchJob } from '../src/hub/server-invite.ts'
import { PERSON_COLUMNS } from '../src/people-move.ts'
import { putSetting } from '../src/console/settings.ts'
import { getSetting, SETTING_KEYS } from '../src/db/settings.ts'
import { NO_SITES, testEnv, visitor } from './helpers.ts'
import { clearSetting } from './reset-settings.ts'

/**
 * Attaching Discord later (Jrvs, 16 Dec: "Offer to merge"): somebody who
 * signed up by email attaches their Discord from Account and stays who they
 * were; when Kith already knew that Discord as somebody, that somebody becomes
 * them, only once they say so.
 */
const app = createApp()
let me: { id: string; username: string; global_name: string | null }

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

/** Whom Kith holds under Ada's Discord. */
const adaIs = () => personOfDiscord(env, '1001' as DiscordId)

/** Kith's Discord sign-in coming back, from Account's Link Discord or not. */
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
    'audit_log',
    'publications',
    'attendance',
    'sessions',
    'feed_aliases',
    'campaign_members',
    'campaigns',
    'circles',
    'sign_in_sessions',
    'sign_in_tokens',
    'sign_in_attempts',
    'sign_in_accounts',
    'signups',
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

  it('leaves them who they were, now with that Discord, in the same session', async () => {
    const bea = await signUp()
    expect(bea.person).toMatch(ACCOUNT_ID)
    const circle = await circleOf(bea.cookie)

    const response = await callback(bea.cookie)
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/account?attached=discord')
    // No new session: the one they had stands.
    expect(pairOf(response, 'kith_session')).toBeUndefined()

    expect(await personOf(bea.cookie)).toBe(bea.person)
    expect(await ownerOf(circle)).toBe(bea.person)
    const rows = await env.DB.prepare(
      'SELECT discord_id AS id, discord_user_id AS discord, global_name AS name FROM users'
    ).all()
    expect(rows.results).toEqual([{ id: bea.person, discord: '1001', name: 'Ada' }])
    const session = await (await call('/api/v1/session', { cookie: bea.cookie })).json()
    expect(session).toMatchObject({ discord: true })
    // Signing in with that Discord is them too.
    const again = pairOf(await callback('', false), 'kith_session') ?? ''
    expect(await personOf(again)).toBe(bea.person)
  })

  it('can be DMed once attached, and the kit takes them to Delete permanently', async () => {
    const bea = await signUp()
    await callback(bea.cookie)
    const row = await env.DB.prepare('SELECT dm_state AS dm FROM users WHERE discord_id = ?')
      .bind(bea.person)
      .first<{ dm: string }>()
    expect(row?.dm).toBe('unknown')
    const kitDelete = await call('/auth/delete-account/', { method: 'POST', cookie: bea.cookie })
    expect(kitDelete.status).toBe(409)
  })

  it('opens the account it is attached to, in any browser, and a new password signs it out', async () => {
    const bea = await signUp()
    await callback(bea.cookie)
    const elsewhere = pairOf(await callback('', false), 'kith_session') ?? ''
    expect(await personOf(elsewhere)).toBe(bea.person)
    const rows = await env.DB.prepare(
      'SELECT account_id AS id, name, discord_id AS born FROM sign_in_accounts'
    ).all()
    // One account, still the one born by email, by its own name.
    expect(rows.results).toEqual([{ id: bea.person, name: 'Bea', born: null }])
    const reset = await call('/auth/password/change/', {
      method: 'POST',
      cookie: bea.cookie,
      body: { current: 'a long enough password', password: 'another long password' }
    })
    expect(reset.status).toBe(204)
    expect((await call('/console/me/feeds', { cookie: elsewhere })).status).toBe(401)
    // And signs in again as before.
    const again = pairOf(await callback('', false), 'kith_session') ?? ''
    expect(await personOf(again)).toBe(bea.person)
  })

  it('goes on opening the account it had first, once the two are merged', async () => {
    const first = pairOf(await callback('', false), 'kith_session') ?? ''
    const had = await adaIs()
    const bea = await signUp()
    const both = `${bea.cookie}; ${pairOf(await callback(bea.cookie), MERGE_COOKIE)}`
    await call('/console/me/merge', { method: 'POST', cookie: both, body: { merge: true } })
    const again = pairOf(await callback('', false), 'kith_session') ?? ''
    for (const cookie of [first, again]) expect(await personOf(cookie)).toBe(bea.person)
    const opened = await env.DB.prepare(
      'SELECT DISTINCT account_id AS id FROM sign_in_sessions ORDER BY account_id'
    ).all()
    expect(opened.results).toEqual([had, bea.person].sort().map(id => ({ id })))
  })

  it('is never forgotten for a sign-in that finds its Discord merged away meanwhile', async () => {
    const bea = await signUp()
    await callback(bea.cookie)
    const token = await openKithSession(bindings(), bea.person as PersonId, new Date())
    // Whoever that Discord was as the sign-in began is gone by the time it is open.
    expect(await stillHeld(bindings(), 'merged-away' as PersonId, token)).toBeUndefined()
    expect(await personOf(bea.cookie)).toBe(bea.person)
    expect((await call('/console/me/feeds', { cookie: `kith_session=${token}` })).status).toBe(401)
  })

  it('opens nothing for a Discord taken off as it signs in, and says so', async () => {
    const bea = await signUp()
    await callback(bea.cookie)
    // Taken off in another tab, just as the session is written.
    await env.DB.prepare(
      `CREATE TRIGGER taken_off AFTER INSERT ON sign_in_sessions
       BEGIN UPDATE sign_in_accounts SET linked_discord_id = NULL; END`
    ).run()
    try {
      const token = await openKithSession(bindings(), bea.person as PersonId, new Date())
      expect(await stillHeld(bindings(), bea.person as PersonId, token)).toBeUndefined()
      await env.DB.prepare("UPDATE sign_in_accounts SET linked_discord_id = '1001'").run()
      const back = await callback('', false)
      expect(back.status).toBe(409)
      expect(pairOf(back, 'kith_session')).toBeUndefined()
      expect(await back.text()).toContain('just taken off its account')
    } finally {
      await env.DB.prepare('DROP TRIGGER taken_off').run()
    }
    expect(await personOf(bea.cookie)).toBe(bea.person)
  })

  const detach = (cookie: string, method = 'discord') =>
    call('/console/me/sign-ins/detach', { method: 'POST', cookie, body: { method } })
  const signIns = async (cookie: string) => {
    const { attached, elsewhere } = (await (
      await call('/console/me/sign-ins', { cookie })
    ).json()) as { attached: string[]; elsewhere: boolean }
    return { attached, elsewhere }
  }

  it('takes the Discord off again, which then signs in as somebody apart', async () => {
    me = { id: '1001', username: 'ada', global_name: null }
    const bea = await signUp()
    const circle = await circleOf(bea.cookie)
    await callback(bea.cookie)
    const withDiscord = pairOf(await callback('', false), 'kith_session') ?? ''
    await env.DB.prepare(
      "INSERT INTO server_requests (user_id, circle_id, state, joined_at) VALUES (?, ?, 'approved', 1)"
    )
      .bind(bea.person, circle)
      .run()
    expect(await signIns(bea.cookie)).toEqual({ attached: ['discord'], elsewhere: false })
    // Signed in with the Discord is the same account, which changes only for a sign-in of its own.
    expect(await signIns(withDiscord)).toEqual({ attached: ['discord'], elsewhere: false })
    expect((await detach(withDiscord)).status).toBe(403)

    expect((await detach(bea.cookie)).status).toBe(200)
    expect(await personOf(bea.cookie)).toBe(bea.person)
    expect(await signIns(bea.cookie)).toEqual({ attached: [], elsewhere: false })
    const row = await env.DB.prepare(
      'SELECT discord_user_id AS discord, username, global_name AS name, dm_state AS dm FROM users WHERE discord_id = ?'
    )
      .bind(bea.person)
      .first()
    expect(row).toEqual({ discord: null, username: null, name: 'Bea', dm: 'closed' })
    const doors = await env.DB.prepare('SELECT count(*) AS n FROM server_requests').first()
    expect(doors).toEqual({ n: 0 })
    // The browser that Discord was signed in on is out, and signing in again is somebody apart.
    expect((await call('/console/me/sign-ins', { cookie: withDiscord })).status).toBe(401)
    expect((await call('/console/me/feeds', { cookie: withDiscord })).status).toBe(401)
    const again = pairOf(await callback('', false), 'kith_session') ?? ''
    // Somebody new, not who they were.
    expect(await personOf(again)).toBe(await adaIs())
    expect(await personOf(again)).not.toBe(bea.person)
    expect((await detach(bea.cookie)).status).toBe(409)
  })

  it('takes off neither the last way in, nor anything without a sign-in just now', async () => {
    const bea = await signUp()
    await callback(bea.cookie)
    const stale = bea.cookie.split('; ').find(pair => pair.startsWith('kith_session=')) ?? ''
    expect((await detach(stale)).status).toBe(403)
    // Google beside a password comes off; one the account came with does not.
    await env.DB.prepare("UPDATE sign_in_accounts SET google_id = 'g-1'").run()
    expect(await signIns(bea.cookie)).toMatchObject({ attached: ['discord', 'google'] })
    await env.DB.prepare('UPDATE sign_in_accounts SET password_hash = NULL').run()
    expect(await signIns(bea.cookie)).toMatchObject({ attached: ['discord'] })
    expect((await detach(bea.cookie, 'google')).status).toBe(409)
    await env.DB.prepare('UPDATE sign_in_accounts SET google_id = NULL').run()
    expect(await signIns(bea.cookie)).toEqual({ attached: [], elsewhere: false })
    expect((await detach(bea.cookie)).status).toBe(409)
    const session = await (await call('/api/v1/session', { cookie: bea.cookie })).json()
    expect(session).toMatchObject({ discord: true })
  })

  it('can be let into a server again: the watch from before ends', async () => {
    const bea = await signUp()
    const circle = await circleOf(bea.cookie)
    await startWatch(env, bea.person, circle)
    await startWatch(env, bea.person, circle)
    const jobs = await env.DB.prepare('SELECT id FROM jobs WHERE kind = ?').bind(WATCH_JOB).all()
    expect(jobs.results).toEqual([{ id: watchJob(bea.person, circle, 0).id }])
    await env.DB.prepare('DELETE FROM jobs').run()
  })

  it('makes them the admin when their Discord id is pasted in', async () => {
    const bea = await signUp()
    await callback(bea.cookie)
    const circle = await circleOf(bea.cookie)
    await putSetting(env, SETTING_KEYS.adminUserId, '1001', bea.person, circle)
    expect(await getSetting(env, SETTING_KEYS.adminUserId, circle)).toBe(bea.person)
    await clearSetting(env, SETTING_KEYS.adminUserId, circle)
  })

  it('never signs in as somebody apart when the account signed out on the way', async () => {
    const response = await callback('')
    expect(response.status).toBe(409)
    expect(pairOf(response, 'kith_session')).toBeUndefined()
    const anyone = await env.DB.prepare('SELECT count(*) AS n FROM users').first<{ n: number }>()
    expect(anyone?.n).toBe(0)
  })

  it('keeps them GM of a campaign both of them sat at, merged', async () => {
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
        "UPDATE campaign_members SET character_name = 'Wren' WHERE campaign_id = ? AND user_id = ?"
      ).bind(table, bea.person),
      // Long ago, as Discord: a seat gone ghost, with an old character.
      env.DB.prepare(
        "INSERT INTO campaign_members (campaign_id, user_id, role, ghost, character_name, joined_at) VALUES (?, ?, 'player', 1, 'Old', 1700000000)"
      ).bind(table, await adaIs())
    ])
    const response = await callback(bea.cookie)
    const both = `${bea.cookie}; ${pairOf(response, MERGE_COOKIE)}`
    await call('/console/me/merge', { method: 'POST', cookie: both, body: { merge: true } })
    const seats = await env.DB.prepare(
      'SELECT user_id AS who, role, ghost, character_name AS character, joined_at AS joined FROM campaign_members WHERE campaign_id = ?'
    )
      .bind(table)
      .all()
    // Counted from when the first of the two sat down.
    expect(seats.results).toEqual([
      { who: bea.person, role: 'gm', ghost: 0, character: 'Wren', joined: 1700000000 }
    ])
  })

  it('is invited to the servers of the campaigns they are in once they have a Discord', async () => {
    const bea = await signUp()
    const circle = await circleOf(bea.cookie)
    const made = await call(`/api/v1/circles/${circle}/campaigns`, {
      method: 'POST',
      cookie: bea.cookie,
      body: { name: 'Embers' }
    })
    expect(made.status).toBe(201)
    const invites = async () =>
      (
        await env.DB.prepare('SELECT payload FROM jobs WHERE kind = ?')
          .bind(INVITE_JOB)
          .all<{ payload: string }>()
      ).results.map(row => JSON.parse(row.payload))
    await env.DB.prepare('DELETE FROM jobs').run()
    await callback(bea.cookie)
    expect(await invites()).toEqual([{ userId: bea.person, circleId: circle }])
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
        "UPDATE campaign_members SET role = 'player' WHERE campaign_id = ? AND user_id = ?"
      ).bind(table, bea.person),
      env.DB.prepare(
        "INSERT INTO campaign_members (campaign_id, user_id, role, ghost, character_name) VALUES (?, ?, 'player', 1, 'Old')"
      ).bind(table, await adaIs())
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
    const ada = await adaIs()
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
      row('s-in', ada, null, 0, 'auto'),
      // The GM marked the email account present.
      row('s-gm', bea.person, null, 1, 'gm'),
      row('s-gm', ada, 'maybe', 0, 'auto'),
      // Out as Discord; assumed present by the email account's roster seat.
      row('s-out', bea.person, null, 1, 'auto'),
      row('s-out', ada, 'out', 0, 'auto'),
      // In on one, out on the other: the in stands, and so does its register.
      night('s-both'),
      row('s-both', bea.person, 'in', 1, 'auto'),
      row('s-both', ada, 'out', 0, 'auto'),
      // Out on both, and the GM plays without only one of them.
      night('s-still'),
      row('s-still', bea.person, 'out', 0, 'auto'),
      row('s-still', ada, 'out', 0, 'auto'),
      env.DB.prepare(
        "UPDATE attendance SET excused = 1 WHERE user_id = ? AND session_id IN ('s-out', 's-still')"
      ).bind(ada)
    ])
    const response = await callback(bea.cookie)
    const both = `${bea.cookie}; ${pairOf(response, MERGE_COOKIE)}`
    await call('/console/me/merge', { method: 'POST', cookie: both, body: { merge: true } })
    const rows = await env.DB.prepare(
      'SELECT session_id AS night, user_id AS who, intent, attended, attended_source AS source FROM attendance ORDER BY session_id'
    ).all()
    expect(rows.results).toEqual([
      { night: 's-both', who: bea.person, intent: 'in', attended: 1, source: 'auto' },
      { night: 's-gm', who: bea.person, intent: 'maybe', attended: 1, source: 'gm' },
      { night: 's-in', who: bea.person, intent: 'in', attended: 1, source: 'auto' },
      { night: 's-out', who: bea.person, intent: 'out', attended: 0, source: 'auto' },
      { night: 's-still', who: bea.person, intent: 'out', attended: 0, source: 'auto' }
    ])
    const excused = await env.DB.prepare(
      "SELECT session_id AS night, excused FROM attendance WHERE intent = 'out' ORDER BY session_id"
    ).all()
    expect(excused.results).toEqual([
      { night: 's-out', excused: 1 },
      { night: 's-still', excused: 0 }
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
    const before = await adaIs()
    expect(await personOf(ada)).toBe(before)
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

    const link = await env.DB.prepare(
      "SELECT feed_token AS t FROM users WHERE discord_user_id = '1001'"
    ).first<{ t: string }>()

    const merged = await call('/console/me/merge', {
      method: 'POST',
      cookie: both,
      body: { merge: true }
    })
    expect(await merged.json()).toEqual({ merged: true })
    // One person, the account they were in, by either way in.
    expect(await personOf(bea.cookie)).toBe(bea.person)
    expect(await personOf(ada)).toBe(bea.person)
    expect(await ownerOf(mine)).toBe(bea.person)
    expect(await ownerOf(hers)).toBe(bea.person)
    const rows = await env.DB.prepare(
      'SELECT discord_id AS id, discord_user_id AS discord, username, email_reminders AS reminders FROM users'
    ).all()
    expect(rows.results).toEqual([
      { id: bea.person, discord: '1001', username: 'ada', reminders: 1 }
    ])
    // The Discord person's calendar links still answer, and what was written
    // down under their old id (a button on a post, a job) finds them.
    expect((await call(`/ics/${link?.t}/all.ics`)).status).toBe(200)
    expect(await currentPerson(env, '1001')).toBe(bea.person)
    expect(await currentPerson(env, before)).toBe(bea.person)
    const emailed = await env.DB.prepare(
      "SELECT id FROM publications WHERE surface = 'email'"
    ).all<{ id: string }>()
    expect(emailed.results).toEqual([{ id: `email:message:s1:day-of:1:${bea.person}` }])

    // One person, so Delete permanently takes both ways in.
    const deleted = await call('/console/me/delete', { method: 'POST', cookie: bea.cookie })
    expect(deleted.status).toBe(200)
    const left = await env.DB.prepare('SELECT count(*) AS n FROM sign_in_accounts').first<{
      n: number
    }>()
    expect(left?.n).toBe(0)
  })

  it('keeps what was written down under the Discord person, merged', async () => {
    await callback('', false)
    const ada = await adaIs()
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE users SET bot_dms = 0, timezone = 'America/New_York' WHERE discord_id = ?"
      ).bind(ada),
      env.DB.prepare(
        "INSERT INTO publications (id, surface, kind, target_id, state) VALUES ('discord:message:server-request:' || ?1 || '.c2:ask:dm:' || ?1, 'discord', 'message', 'server-request:' || ?1 || '.c2', 'published')"
      ).bind(ada),
      env.DB.prepare(
        `INSERT INTO audit_log (id, action, target_type, target_id, detail) VALUES ('a1', 'member.remove', 'campaign', 'c1', json_object('userId', ?1))`
      ).bind(ada)
    ])
    const bea = await signUp()
    await env.DB.prepare("UPDATE users SET email_timezone = 'Asia/Tokyo' WHERE discord_id = ?")
      .bind(bea.person)
      .run()
    const response = await callback(bea.cookie)
    const both = `${bea.cookie}; ${pairOf(response, MERGE_COOKIE)}`
    await call('/console/me/merge', { method: 'POST', cookie: both, body: { merge: true } })

    const row = await env.DB.prepare(
      'SELECT bot_dms AS dms, timezone, email_timezone AS seen FROM users'
    ).first()
    expect(row).toEqual({ dms: 0, timezone: 'America/New_York', seen: null })
    // Not sent twice, and still taken off the table.
    const sent = await env.DB.prepare('SELECT id, target_id AS target FROM publications').all()
    expect(sent.results).toEqual([
      {
        id: `discord:message:server-request:${bea.person}.c2:ask:dm:${bea.person}`,
        target: `server-request:${bea.person}.c2`
      }
    ])
    const removed = await env.DB.prepare("SELECT detail FROM audit_log WHERE id = 'a1'").first<{
      detail: string
    }>()
    expect(JSON.parse(removed?.detail ?? '')).toEqual({ userId: bea.person })
  })

  it('brings the campaigns a game site made for a Discord Kith had never met', async () => {
    const bea = await signUp()
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('mine', 'My campaigns', 'tables-1', ?)"
    )
      .bind(await ensureUser(env, '1001'))
      .run()
    const response = await callback(bea.cookie)
    // Nobody Kith has met, so nothing to ask: theirs.
    expect(response.headers.get('location')).toBe('/account?attached=discord')
    expect(await personOf(bea.cookie)).toBe(bea.person)
    expect(await ownerOf('mine')).toBe(bea.person)
  })

  it('attaches one a game site named, to an account that never opened Kith', async () => {
    await ensureUser(env, '1001')
    const bea = await signUp()
    await env.DB.prepare('DELETE FROM users WHERE discord_id = ?').bind(bea.person).run()
    expect((await callback(bea.cookie)).headers.get('location')).toBe('/account?attached=discord')
    expect(await personOf(bea.cookie)).toBe(await adaIs())
  })

  it('asks first when that Discord has a place in a campaign still forming', async () => {
    const named = await ensureUser(env, '1001')
    await env.DB.prepare(
      "INSERT INTO signups (target_type, target_id, user_id, state) VALUES ('campaign_forming', 't', ?, 'in')"
    )
      .bind(named)
      .run()
    const bea = await signUp()
    expect((await callback(bea.cookie)).headers.get('location')).toBe('/account?merge=discord')
  })

  it('brings what is kept under that Discord id alone', async () => {
    const bea = await signUp()
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('left', 'Folk', 'folk', '1001')"
    ).run()
    await callback(bea.cookie)
    expect(await ownerOf('left')).toBe(bea.person)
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

describe('the person-keyed columns mergePeople knows', () => {
  /** Tables no code names, which the next migration drops (src/db/retired-tables.ts). */
  const retired = [
    'pages',
    'api_tokens',
    'interest_claims',
    'circle_organisers',
    'discord_tokens',
    'funnel_events',
    'seat_asks',
    'site_seats',
    'game_days'
  ]

  it('names every column that points at a person', async () => {
    const tables = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'"
    ).all<{ name: string }>()
    const pointing: string[] = []
    for (const { name } of tables.results.filter(table => !retired.includes(table.name))) {
      const keys = await env.DB.prepare(`PRAGMA foreign_key_list(${name})`).all<{
        table: string
        to: string
        from: string
      }>()
      for (const key of keys.results)
        if (key.table === 'users' && key.to === 'discord_id') pointing.push(`${name}.${key.from}`)
    }
    const known = new Set(PERSON_COLUMNS.map(([table, column]) => `${table}.${column}`))
    expect(pointing).not.toEqual([])
    expect(pointing.filter(column => !known.has(column))).toEqual([])
  })

  it('names every column called like one, foreign key or not', async () => {
    const tables = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' AND name NOT LIKE 'sign_in_%' AND name <> 'users'"
    ).all<{ name: string }>()
    const known = new Set(PERSON_COLUMNS.map(([table, column]) => `${table}.${column}`))
    const missing: string[] = []
    for (const { name } of tables.results.filter(table => !retired.includes(table.name))) {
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
