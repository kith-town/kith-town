import { createExecutionContext, env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { inboxOf } from '../src/api/v1/inbox.ts'
import { campaignTableOf } from '../src/api/v1/campaigns.ts'
import { gatewayFetch } from '../src/gateway/index.ts'
import { writeRecap } from '../src/logs/recap.ts'
import { waiveRecap } from '../src/logs/no-recap.ts'
import { NO_SITES, testEnv } from './helpers.ts'
import { cancelPlayed } from '../src/sessions/lifecycle.ts'
import type { PersonId } from '../src/people.ts'
import { addCampaign, addMember, addPerson, addSession } from './rows.ts'

/** A game site tells Kith a group has played, and what its GM and players are shown after. */
const GM = '300000000000000001' as PersonId
const PLAYER = '300000000000000002' as PersonId
const QUIET = '300000000000000003' as PersonId
const STRANGER = '300000000000000004' as PersonId
const HOUR = 3600
const now = Math.floor(Date.now() / 1000)
const ended = now - 4 * HOUR
const played = { startsAt: ended - 3 * HOUR, endsAt: ended, people: [GM, PLAYER] as string[] }

async function tell(body: unknown = played, link = 'link-1', site = 'salvageunion') {
  const response = await gatewayFetch(
    new Request(`https://kith/v1/site-campaigns/${link}/played`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }),
    env,
    createExecutionContext(),
    { site }
  )
  return { status: response.status, ...((await response.json()) as { recorded?: boolean }) }
}
const sessions = async () =>
  (
    await env.DB.prepare(
      'SELECT id, number, state, starts_at FROM sessions ORDER BY starts_at'
    ).all<{ id: string; number: number | null; state: string; starts_at: number }>()
  ).results
const afterFor = async (who: PersonId) =>
  (await campaignTableOf(testEnv(NO_SITES), 'mine', who, 'https://kith.test', new Date()))?.sessions
    .after
const recapItem = async () =>
  (await inboxOf(env, GM, new Date())).items.find(item => item.kind === 'recap')

beforeEach(async () => {
  for (const table of [
    'unread_recaps',
    'named_invites',
    'session_logs',
    'attendance',
    'audit_log',
    'jobs',
    'date_polls',
    'sessions',
    'signups',
    'site_links',
    'campaign_members',
    'campaigns'
  ])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await addCampaign('mine', { circleId: 'kith' })
  await addMember('mine', GM, { role: 'gm' })
  await addMember('mine', PLAYER)
  await addMember('mine', QUIET)
  await addPerson(STRANGER)
  await env.DB.prepare(
    `INSERT INTO site_links (id, campaign_id, site, site_campaign_id, gm_user_id, number)
     VALUES ('link-1', 'mine', 'salvageunion', 'g1', ?, 1)`
  )
    .bind(GM)
    .run()
})

describe('a group a game site saw play', () => {
  it('has its session written down once, and who came', async () => {
    expect(await tell()).toEqual({ status: 200, recorded: true })
    expect(await tell()).toEqual({ status: 200, recorded: false })
    expect(await sessions()).toEqual([
      { id: `link-1-${played.startsAt}`, number: 1, state: 'PLAYED', starts_at: played.startsAt }
    ])
    const { results } = await env.DB.prepare(
      'SELECT user_id, attended, attended_source FROM attendance ORDER BY user_id'
    ).all()
    expect(results).toEqual([
      { user_id: GM, attended: 1, attended_source: 'auto' },
      { user_id: PLAYER, attended: 1, attended_source: 'auto' },
      { user_id: QUIET, attended: null, attended_source: null }
    ])
    const job = await env.DB.prepare('SELECT kind FROM jobs').all()
    expect(job.results).toEqual([{ kind: 'attendance.assume' }])
  })

  it('makes nothing of play in or near a session on the calendar', async () => {
    await addSession('s1', 'mine', played.startsAt - 5 * HOUR, {
      endsAt: played.startsAt - HOUR,
      number: 1
    })
    expect(await tell()).toMatchObject({ recorded: false })
    expect(await sessions()).toHaveLength(1)
  })

  it('writes down one played on a night that was called off, and none a GM said never happened', async () => {
    await addSession('s1', 'mine', played.startsAt, { state: 'CANCELLED', number: 1 })
    expect(await tell()).toMatchObject({ recorded: true })
    expect(await cancelPlayed(env, `link-1-${played.startsAt}`, GM)).toBe('cancelled')
    expect(await tell()).toMatchObject({ recorded: false })
    expect(await tell({ ...played, startsAt: played.startsAt + 60 })).toMatchObject({
      recorded: false
    })
  })

  it('numbers none ahead of a later one, at a regular table or before it starts', async () => {
    await addSession('s1', 'mine', now + 24 * HOUR, { number: 1 })
    await tell()
    expect((await sessions())[0]).toMatchObject({ state: 'PLAYED', number: null })
    await env.DB.prepare('DELETE FROM sessions').run()
    await env.DB.prepare("UPDATE campaigns SET state = 'FORMING'").run()
    await tell()
    expect(await sessions()).toMatchObject([{ state: 'PLAYED', number: null }])
    const { state } = (await env.DB.prepare('SELECT state FROM campaigns').first()) ?? {}
    expect(state).toBe('FORMING')
  })

  it('takes nobody’s word but a linked site’s, for people in it, about play that is over', async () => {
    expect(await tell(played, 'link-1', 'duality-town')).toMatchObject({ status: 404 })
    expect(await tell(played, 'gone')).toMatchObject({ status: 404 })
    expect(await tell({ ...played, people: [STRANGER] })).toMatchObject({ recorded: false })
    expect(await tell({ ...played, people: [] })).toMatchObject({ status: 400 })
    expect(await tell({ ...played, endsAt: now + HOUR })).toMatchObject({ status: 400 })
    expect(await tell({ ...played, endsAt: played.startsAt })).toMatchObject({ status: 400 })
    const old = { startsAt: now - 21 * 24 * HOUR, endsAt: now - 21 * 24 * HOUR + HOUR }
    expect(await tell({ ...played, ...old })).toMatchObject({ recorded: false })
    await env.DB.prepare("UPDATE campaigns SET state = 'CONCLUDED'").run()
    expect(await tell()).toMatchObject({ recorded: false })
    expect(await sessions()).toEqual([])
  })
})

describe('after a session', () => {
  const id = `link-1-${played.startsAt}`
  const page = 'https://kith.test/campaigns/mine'

  it('asks its GM for the recap and the next date, until each is there', async () => {
    await tell()
    expect(await afterFor(GM)).toMatchObject({
      sessionId: id,
      number: 1,
      recap: null,
      url: `${page}/sessions#past-${id}`,
      writeUrl: `${page}/sessions/${id}`,
      dateUrl: `${page}/sessions#add-session`,
      next: null
    })
    expect(await recapItem()).toMatchObject({ dateUrl: '/campaigns/mine/sessions#add-session' })
    expect(await afterFor(PLAYER)).toMatchObject({ writeUrl: null, dateUrl: null })
    expect(await afterFor(STRANGER)).toBeUndefined()

    await writeRecap(env, { sessionId: id, authorId: GM, body: 'We won.' })
    const next = now + 24 * HOUR
    await addSession('s2', 'mine', next, { number: 2 })
    const done = { recap: { body: 'We won.' }, writeUrl: null, dateUrl: null, next }
    expect(await afterFor(GM)).toMatchObject(done)
    expect(await afterFor(PLAYER)).toMatchObject(done)
    await env.DB.prepare("UPDATE sessions SET state = 'JEOPARDY' WHERE id = 's2'").run()
    expect(await afterFor(PLAYER)).toMatchObject({ next: null })
  })

  it('leaves the date alone while days are voted on, and a recap its GM won’t write', async () => {
    await tell()
    await env.DB.prepare(
      "INSERT INTO date_polls (id, circle_id, campaign_id) VALUES ('p1', 'kith', 'mine')"
    ).run()
    await waiveRecap(env, id, GM)
    expect(await afterFor(GM)).toMatchObject({ writeUrl: null, dateUrl: null })
  })

  it('sends a campaign that hasn’t started to its checklist', async () => {
    await env.DB.prepare("UPDATE campaigns SET state = 'FORMING'").run()
    await tell()
    expect(await afterFor(GM)).toMatchObject({ dateUrl: `${page}#find-a-date` })
  })

  it('is over two weeks on, and while another is being played', async () => {
    await addSession('old', 'mine', now - 15 * 24 * HOUR, { state: 'PLAYED' })
    expect(await afterFor(GM)).toBeNull()
    await tell()
    await addSession('now', 'mine', now - HOUR)
    expect(await afterFor(GM)).toBeNull()
  })
})
