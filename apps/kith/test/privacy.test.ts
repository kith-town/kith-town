import { signedIn as kitSession } from './sign-in.ts'
import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/http/app.ts'
import { deleteUserData, describeReceipt } from '../src/privacy/delete.ts'
import { SESSION_COOKIE } from '../src/console/cookies.ts'
import { encodeCustomId } from '../src/discord/custom-id.ts'
import { InteractionResponseType, InteractionType } from '../src/discord/types.ts'
import { fakeDiscord } from './discord.ts'
import { addPerson, seedRun } from './rows.ts'

const discord = await fakeDiscord()
const app = createApp()

interface Response4Or7 {
  type: number
  data: {
    content: string
    components?: { components: { custom_id: string }[] }[]
  }
}

async function interact(body: unknown): Promise<Response4Or7> {
  const res = await app.fetch(await discord.request(body), discord.env(env))
  expect(res.status).toBe(200)
  return (await res.json()) as Response4Or7
}

function click(customId: string, userId = '1001') {
  return interact({
    type: InteractionType.MESSAGE_COMPONENT,
    data: { custom_id: customId, component_type: 2 },
    member: { user: { id: userId, username: 'ada' }, roles: [] },
    message: { id: 'm1', channel_id: 'c1' }
  })
}

async function userCount(discordId: string) {
  const row = await env.DB.prepare('SELECT count(*) AS n FROM users WHERE discord_id = ?')
    .bind(discordId)
    .first<{ n: number }>()
  return row?.n ?? 0
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM users').run()
  await env.DB.prepare('DELETE FROM funnel_events').run()
})

describe('the privacy policy page', () => {
  it('serves the policy at /privacy, not the console shell', async () => {
    const res = await app.fetch(new Request('https://kith.test/privacy'), env)
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toMatch(/Privacy at Kith.town/)
    // The things Discord's terms require it to name.
    for (const stored of [/Discord user id/, /feed token/i, /Delete account permanently/]) {
      expect(html).toMatch(stored)
    }
  })

  it('refuses an unauthenticated HTTP delete and says where the real one is', async () => {
    const res = await app.fetch(new Request('https://kith.test/me', { method: 'DELETE' }), env)
    expect(res.status).toBe(405)
    expect(await res.text()).toMatch(/\/console/)
  })
})

describe('delete-my-data', () => {
  it('hands out a login link that the front door actually accepts', async () => {
    const json = await interact({
      type: InteractionType.APPLICATION_COMMAND,
      data: { name: 'console' },
      member: { user: { id: '1001', username: 'ada' }, roles: [] }
    })

    const link = json.data.content.match(/<(https:\/\/kith\.test\/console\/login)>/)?.[1]
    expect(link).toBeTruthy()

    // The command and the route agree: the link it posts is the public sign-in.
    const response = await app.fetch(new Request(link!, { redirect: 'manual' }), discord.env(env))
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toContain('discord.com/oauth2/authorize')
  })

  it('hands a sign-in link button that signs that person in', async () => {
    const json = (await interact({
      type: InteractionType.APPLICATION_COMMAND,
      data: { name: 'console' },
      member: { user: { id: '1001', username: 'ada' }, roles: [] }
    })) as unknown as { data: { flags: number; components: { components: { url?: string }[] }[] } }
    expect(json.data.flags & 64).toBe(64)
    const url = json.data.components[0]!.components.find(c => c.url)?.url
    expect(url).toMatch(/^https:\/\/kith\.test\/console\/login\/discord\?t=/)

    const page = await app.fetch(new Request(url!, { redirect: 'manual' }), discord.env(env))
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('ada')
  })

  it('offers the delete button on /console, with a link to the policy', async () => {
    const json = await interact({
      type: InteractionType.APPLICATION_COMMAND,
      data: { name: 'console' },
      member: { user: { id: '1001', username: 'ada' }, roles: [] }
    })
    expect(json.data.content).toMatch(/https:\/\/kith\.test\/privacy/)
    const ids = json.data.components?.[0]?.components?.map(c => c.custom_id)
    expect(ids).toContain('o1:privacy:delete')
  })

  it('asks once before deleting, and keeps the data if told to', async () => {
    await addPerson('1001')

    const confirm = await click(encodeCustomId({ action: 'privacy', arg: 'delete' }))
    expect(confirm.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
    expect(confirm.data.content).toMatch(/can’t be undone/)
    expect(await userCount('1001')).toBe(1)

    const kept = await click(encodeCustomId({ action: 'privacy', arg: 'cancel' }))
    expect(kept.data.content).toMatch(/Nothing deleted/)
    expect(await userCount('1001')).toBe(1)
  })

  it("deletes the clicker's row on confirm, and reports what went", async () => {
    await addPerson('1001')
    await addPerson('2002')

    const done = await click(encodeCustomId({ action: 'privacy', arg: 'confirm' }), '1001')
    expect(done.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
    expect(done.data.content).toMatch(/users \(1\)/)

    expect(await userCount('1001')).toBe(0)
    // Nobody else's data moves.
    expect(await userCount('2002')).toBe(1)
  })

  it('is honest when Kith held nothing', async () => {
    const done = await click(encodeCustomId({ action: 'privacy', arg: 'confirm' }), '3003')
    expect(done.data.content).toMatch(/held no data/)
  })

  it('counts every user-keyed campaign, so a later phase cannot silently skip one', async () => {
    await addPerson('1001')

    // Phase 1's table. It cascades off the user row either way — what is being
    // tested is that the receipt says so, because a receipt that undercounts is
    // how a later phase's table goes unnoticed.
    await seedRun(
      { name: 'Age of Umbra' },
      {
        number: 12,
        startsAt: Date.parse('2026-09-20T19:00:00Z') / 1000,
        endsAt: Date.parse('2026-09-20T23:00:00Z') / 1000,
        location: 'The Wreck'
      }
    )
    await env.DB.prepare(
      "INSERT INTO attendance (session_id, user_id, intent, note) VALUES ('age-of-umbra-s12', '1001', 'in', 'bringing snacks')"
    ).run()

    // Phase 2's two. This test is the reason they are not missed: it names the
    // table set, so adding one without adding its delete fails here.
    await env.DB.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role, character_name) VALUES ('age-of-umbra', '1001', 'player', 'Hollow')"
    ).run()
    await env.DB.prepare(
      "INSERT INTO signups (target_type, target_id, user_id, state) VALUES ('campaign_forming', 'age-of-umbra', '1001', 'in')"
    ).run()

    // Their sign-in: the kit's account and a session in a browser.
    await kitSession(env, '1001')

    await env.DB.prepare(
      "INSERT INTO session_logs (session_id, author, body) VALUES ('age-of-umbra-s12', '1001', 'a recap')"
    ).run()

    // A stop sign they pressed, a suggestion they signed, and one left anonymously, which stays.
    await env.DB.prepare(
      "INSERT INTO stop_signs (id, game_kind, game_id, user_id) VALUES ('s1', 'campaign', 'age-of-umbra', '1001')"
    ).run()
    await env.DB.prepare(
      "INSERT INTO suggestions (id, game_kind, game_id, author_user_id, body, created_at) VALUES ('g1', 'campaign', 'age-of-umbra', '1001', 'more snacks', 1), ('g2', 'campaign', 'age-of-umbra', NULL, 'fewer puns', 1)"
    ).run()

    await env.DB.prepare(
      "INSERT INTO funnel_events (id, user_id, step) VALUES ('f1', '1001', 'signin.done')"
    ).run()

    // An Interested they left by username before signing in, confirmed since.
    await env.DB.prepare(
      "INSERT INTO interest_claims (id, target_type, target_id, username, confirmed_by) VALUES ('c1', 'campaign_forming', 'age-of-umbra', 'ada', '1001')"
    ).run()

    // An API token they made (only its hash is held).
    await env.DB.prepare(
      "INSERT INTO api_tokens (id, user_id, name, hash) VALUES ('k1', '1001', 'script', 'h1')"
    ).run()
    // A server Kith saw them act in.
    await env.DB.prepare(
      "INSERT INTO circle_visits (user_id, circle_id, seen_at) VALUES ('1001', 'kith', 1)"
    ).run()
    // Their answers to a survey.
    await env.DB.prepare(
      "INSERT INTO surveys (id, circle_id, campaign_id, title, questions, created_by) VALUES ('sv1', 'kith', 'age-of-umbra', 'Zero', '[]', '1009')"
    ).run()
    await env.DB.prepare(
      "INSERT INTO survey_answers (survey_id, user_id, answers) VALUES ('sv1', '1001', '{}')"
    ).run()
    // A survey template they kept.
    await env.DB.prepare(
      "INSERT INTO survey_templates (id, user_id, title, questions) VALUES ('st1', '1001', 'Mine', '[]')"
    ).run()
    // Their code of conduct.
    await env.DB.prepare(
      "INSERT INTO person_conduct (user_id, body) VALUES ('1001', 'Be kind.')"
    ).run()
    // When they can play.
    await env.DB.prepare(
      "INSERT INTO person_availability (user_id, days, timezone) VALUES ('1001', '[5]', 'UTC')"
    ).run()

    // A campaign of theirs on a game site, waiting to be linked to its table here.
    await env.DB.prepare(
      "INSERT INTO site_backports (site, site_campaign_id, campaign_id, gm_user_id, uncovered_at) VALUES ('salvageunion', 'g-1', 'age-of-umbra', '1001', 1)"
    ).run()

    // A suggest-or-report note waiting to be emailed.
    await env.DB.prepare(
      "INSERT INTO feedback (sender, source, kind, text, created_at) VALUES ('1001', 'site', 'suggestion', 'An idea.', 1)"
    ).run()

    // A place they asked for, and the game site that has them there for it.
    await env.DB.batch([
      env.DB.prepare("INSERT INTO seat_asks VALUES ('age-of-umbra', '1001', 1)"),
      env.DB.prepare("INSERT INTO site_seats VALUES ('age-of-umbra', '1001', 'salvageunion')"),
      env.DB.prepare(
        "INSERT INTO unread_news SELECT id, '1001', 1, 0, 1, 0, 0, 1 FROM sessions LIMIT 1"
      ),
      env.DB.prepare(
        "INSERT INTO join_requests (id, campaign_id, user_id) VALUES ('ask-1', 'age-of-umbra', '1001')"
      )
    ])

    const receipt = await deleteUserData(env, '1001')
    expect(Object.keys(receipt.removed).sort()).toEqual([
      'api_tokens',
      'attendance',
      'campaign_members',
      'circle_visits',
      'empty_circles',
      'feedback',
      'funnel_events',
      'interest_claims',
      'join_requests',
      'person_availability',
      'person_conduct',
      'seat_asks',
      'session_logs',
      'sign_in_accounts',
      'sign_in_sessions',
      'signups',
      'site_backports',
      'site_seats',
      'stop_signs',
      'suggestions',
      'survey_answers',
      'survey_templates',
      'unread_news',
      'users',
      'wiki_pages'
    ])
    expect(receipt.removed).toEqual({
      users: 1,
      attendance: 1,
      campaign_members: 1,
      signups: 1,
      seat_asks: 1,
      join_requests: 1,
      site_seats: 1,
      unread_news: 1,
      sign_in_accounts: 1,
      sign_in_sessions: 1,
      session_logs: 1,
      wiki_pages: 0,
      interest_claims: 1,
      funnel_events: 1,
      stop_signs: 1,
      suggestions: 1,
      api_tokens: 1,
      circle_visits: 1,
      survey_answers: 1,
      survey_templates: 1,
      person_conduct: 1,
      person_availability: 1,
      site_backports: 1,
      feedback: 1,
      empty_circles: 0
    })
    // The table back-ported for them stays: shown to them, it became theirs like any other.
    const kept = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM campaigns WHERE id = 'age-of-umbra'"
    ).first<{ n: number }>()
    expect(kept?.n).toBe(1)
    const anonymous = await env.DB.prepare('SELECT COUNT(*) AS n FROM suggestions').first<{
      n: number
    }>()
    expect(anonymous?.n).toBe(1)

    for (const table of [
      'api_tokens',
      'circle_visits',
      'feedback',
      'survey_answers',
      'survey_templates',
      'attendance',
      'campaign_members',
      'signups',
      'sign_in_sessions',
      'sign_in_accounts',
      'funnel_events',
      'interest_claims',
      'join_requests',
      'session_logs',
      'site_backports',
      'stop_signs'
    ]) {
      const left = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>()
      expect(left?.n, table).toBe(0)
    }
  })

  it('takes the campaign back-ported for them that nobody has seen yet', async () => {
    await addPerson('1001')
    await env.DB.prepare(
      "INSERT INTO campaigns (id, name, kind, circle_id, state, visibility) VALUES ('their-crawl', 'Their Crawl', 'run', 'kith', 'FORMING', 'organisers')"
    ).run()
    await env.DB.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role) VALUES ('their-crawl', '1001', 'gm')"
    ).run()
    await env.DB.prepare(
      "INSERT INTO site_backports (site, site_campaign_id, campaign_id, gm_user_id, state) VALUES ('salvageunion', 'g-9', 'their-crawl', '1001', 'waiting')"
    ).run()

    const receipt = await deleteUserData(env, '1001')
    expect(receipt.removed.site_backports).toBe(1)
    const left = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM campaigns WHERE id = 'their-crawl'"
    ).first<{ n: number }>()
    expect(left?.n).toBe(0)
  })

  it('takes the empty circle made to hold their site campaigns, and no other', async () => {
    await addPerson('1001')
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('mine1', 'My tables', 'tables-mine1', '1001'), ('full1', 'Theirs', 'theirs-full1', '1001'), ('own1', 'Our crew', 'our-crew', '1001')"
    ).run()
    await env.DB.prepare(
      "INSERT INTO campaigns (id, name, kind, circle_id, state, visibility) VALUES ('kept-one', 'Kept', 'run', 'full1', 'FORMING', 'members'), ('hidden-one', 'Hidden', 'run', 'mine1', 'FORMING', 'organisers')"
    ).run()
    await env.DB.prepare(
      "INSERT INTO site_backports (site, site_campaign_id, campaign_id, gm_user_id) VALUES ('salvageunion', 'g-7', 'hidden-one', '1001')"
    ).run()
    await addPerson('1002')
    await env.DB.batch([
      env.DB.prepare("INSERT INTO seat_asks VALUES ('hidden-one', '1002', 1)"),
      env.DB.prepare("INSERT INTO site_seats VALUES ('hidden-one', '1002', 'salvageunion')")
    ])

    const receipt = await deleteUserData(env, '1001')
    expect(receipt.removed.empty_circles).toBe(1)
    // Nor is anything left of who had a seat there, for another campaign of its name.
    for (const table of ['seat_asks', 'site_seats'])
      expect(
        await env.DB.prepare(`SELECT * FROM ${table} WHERE campaign_id = 'hidden-one'`).first()
      ).toBeNull()
    const circles = await env.DB.prepare(
      "SELECT id FROM circles WHERE id IN ('mine1', 'full1', 'own1') ORDER BY id"
    ).all<{ id: string }>()
    // `own1` is empty too, but they started it themselves: it stays.
    expect(circles.results.map(c => c.id)).toEqual(['full1', 'own1'])
  })

  it('hands a circle they ran to the longest-seated GM of one of its campaigns', async () => {
    for (const id of ['1001', '1002', '1003']) await addPerson(id)
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('ran1', 'Ran', 'ran', '1001'), ('lone1', 'Lone', 'lone', '1001'), ('mine2', 'My campaigns', 'tables-mine2', '1001')"
    ).run()
    await env.DB.prepare(
      "INSERT INTO campaigns (id, name, kind, circle_id, state, visibility) VALUES ('t1', 'One', 'run', 'ran1', 'FORMING', 'members'), ('t2', 'Two', 'run', 'lone1', 'FORMING', 'members'), ('t3', 'Three', 'run', 'mine2', 'FORMING', 'members')"
    ).run()
    await env.DB.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role, joined_at) VALUES ('t1', '1001', 'gm', 1), ('t1', '1003', 'gm', 30), ('t1', '1002', 'gm', 20), ('t2', '1002', 'player', 5), ('t3', '1002', 'gm', 5)"
    ).run()

    await deleteUserData(env, '1001')
    const owners = await env.DB.prepare(
      "SELECT id, owner_user_id AS owner FROM circles WHERE id IN ('ran1', 'lone1', 'mine2') ORDER BY id"
    ).all<{ id: string; owner: string | null }>()
    // A player is not a GM: a circle with no table GM keeps the owner it had.
    // Their own "My campaigns" circle passes to nobody: its tables keep their own GMs.
    expect(owners.results).toEqual([
      { id: 'lone1', owner: '1001' },
      { id: 'mine2', owner: '1001' },
      { id: 'ran1', owner: '1002' }
    ])
  })

  it("counts a campaign with no circle as the first circle's when it picks an heir", async () => {
    for (const id of ['1001', '1003']) await addPerson(id)
    await env.DB.prepare(
      "INSERT INTO circles (id, name, slug, owner_user_id) VALUES ('kith', 'Kith.town', 'kith', '1001') ON CONFLICT(id) DO UPDATE SET owner_user_id = '1001'"
    ).run()
    await env.DB.prepare(
      "INSERT INTO campaigns (id, name, kind, state, visibility) VALUES ('old1', 'Old', 'run', 'RUNNING', 'members')"
    ).run()
    await env.DB.prepare(
      "INSERT INTO campaign_members (campaign_id, user_id, role) VALUES ('old1', '1003', 'gm')"
    ).run()

    await deleteUserData(env, '1001')
    const kith = await env.DB.prepare(
      "SELECT owner_user_id AS owner FROM circles WHERE id = 'kith'"
    ).first<{
      owner: string | null
    }>()
    expect(kith?.owner).toBe('1003')
  })

  it('forgets the person in the audit log without erasing what happened', async () => {
    await addPerson('1001')
    await env.DB.prepare(
      "INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id) VALUES ('a1', '1001', 'campaign.conclude', 'campaign', 'age-of-umbra')"
    ).run()

    await deleteUserData(env, '1001')

    // The actor is `set null` on delete: the person is forgotten, the fact that
    // the campaign was concluded is not. Deleting the entry outright would erase
    // somebody else's history as well as their own.
    const row = await env.DB.prepare(
      "SELECT actor_user_id, action FROM audit_log WHERE id = 'a1'"
    ).first<{ actor_user_id: string | null; action: string }>()
    expect(row).toMatchObject({
      actor_user_id: null,
      action: 'campaign.conclude'
    })
  })
})

/**
 * The console half of the path, which is the half a person can actually reach.
 *
 * The deleted id comes from the session cookie and from nowhere else. An
 * endpoint that accepts an id is an endpoint that erases somebody else's data,
 * which is precisely why phase 0 left `DELETE /me` at 405 rather than
 * implementing it — and that 405 stays.
 */
describe('delete my data, from the console', () => {
  const NOW = new Date('2026-09-14T12:00:00Z')

  function consoleEnv() {
    return {
      ...env,
      CONSOLE_SESSION_SECRET: 'a-secret',
      DISCORD_APPLICATION_ID: 'app-1',
      DISCORD_CLIENT_SECRET: 'shh',
      DISCORD_BOT_TOKEN: 'bot-token'
    }
  }

  /** A person Kith holds; `deleteMe` signs them in. */
  async function signedIn(discordId: string) {
    await addPerson(discordId)
  }

  async function deleteMe(userId: string | null, body?: unknown, cookie?: string) {
    const signIn =
      cookie ??
      (userId ? `${SESSION_COOKIE}=${await kitSession(consoleEnv(), userId, new Date())}` : null)
    return app.fetch(
      new Request('https://kith.test/console/me/delete', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://kith.test',
          ...(signIn ? { cookie: signIn } : {})
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      }),
      consoleEnv()
    )
  }

  it("deletes only the caller's rows, whatever id the body names", async () => {
    await signedIn('1001')
    await signedIn('2002')

    const res = await deleteMe('1001', { discordId: '2002', userId: '2002' })

    expect(res.status).toBe(200)
    // The body is not read at all. If it were, this is the request that would
    // erase somebody else.
    expect(await userCount('1001')).toBe(0)
    expect(await userCount('2002')).toBe(1)
  })

  it('says back what it held, campaign by campaign', async () => {
    await signedIn('1001')

    const body = (await (await deleteMe('1001')).json()) as {
      receipt: { removed: Record<string, number> }
      said: string
    }

    // The counts come from `src/privacy/delete.ts`, which is where every phase
    // that adds a user-keyed table adds its own delete and its own count. Phase
    // 6 added none; phase 7 adds `session_logs`; phase 13 `api_tokens`.
    expect(Object.keys(body.receipt.removed).sort()).toEqual([
      'api_tokens',
      'attendance',
      'campaign_members',
      'circle_visits',
      'empty_circles',
      'feedback',
      'funnel_events',
      'interest_claims',
      'join_requests',
      'person_availability',
      'person_conduct',
      'seat_asks',
      'session_logs',
      'sign_in_accounts',
      'sign_in_sessions',
      'signups',
      'site_backports',
      'site_seats',
      'stop_signs',
      'suggestions',
      'survey_answers',
      'survey_templates',
      'unread_news',
      'users',
      'wiki_pages'
    ])
    expect(body.said).toContain('users (1)')
  })

  it('says Kith held nothing rather than erroring, when there is nothing', async () => {
    await signedIn('1001')
    await deleteMe('1001')

    // The receipt for somebody Kith holds nothing about is zeroes and a
    // sentence, not a failure. Reaching it through the console a second time is
    // not possible (the session the cookie names went with everything else),
    // so this asks the function the route calls.
    expect(describeReceipt(await deleteUserData(env, '1001'))).toContain('no data for you')
  })

  it('stops recognising the session, because it went with everything else', async () => {
    await signedIn('1001')
    const cookie = `${SESSION_COOKIE}=${await kitSession(consoleEnv(), '1001', new Date())}`
    await deleteMe('1001', undefined, cookie)

    // Not an error: a 401 here is Kith correctly not knowing somebody it holds
    // nothing about. The session ending at once is the point of deleting it.
    expect((await deleteMe('1001', undefined, cookie)).status).toBe(401)
  })

  it('clears the cookie, because the row it authenticated is gone', async () => {
    await signedIn('1001')

    const res = await deleteMe('1001')

    // A console that goes on greeting somebody it holds nothing about is a
    // console disagreeing with its own receipt.
    expect(res.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=`)
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0|Expires=/i)
  })

  it('refuses without a session, and deletes nothing', async () => {
    await signedIn('1001')

    expect((await deleteMe(null, { discordId: '1001' })).status).toBe(401)
    expect(await userCount('1001')).toBe(1)
  })

  it('leaves DELETE /me answering 405 and pointing at the console', async () => {
    await signedIn('1001')

    const res = await app.fetch(
      new Request('https://kith.test/me', { method: 'DELETE' }),
      consoleEnv()
    )

    expect(res.status).toBe(405)
    expect(await userCount('1001')).toBe(1)
  })
})

describe('the privacy page', () => {
  it('serves the page rather than a redirect back to itself', async () => {
    // As Workers assets do: a `.html` address redirects to its clean one.
    const assets = {
      fetch: async (request: Request) => {
        const { pathname } = new URL(request.url)
        return pathname.endsWith('.html')
          ? Response.redirect(new URL(pathname.slice(0, -5), request.url).toString(), 307)
          : new Response(`page ${pathname}`, { headers: { 'content-type': 'text/html' } })
      }
    }
    const response = await app.fetch(new Request('https://kith.test/privacy'), {
      ...env,
      ASSETS: assets
    })
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('page /privacy')
  })
})
