import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env, OutboxMessage } from '../src/env.ts'
import { gatewayFetch, VIEWER_HEADER } from '../src/gateway/index.ts'
import { inboxOf } from '../src/api/v1/inbox.ts'
import { switchOff, switchOn } from '../src/privacy/switch-off.ts'
import { answerGone, letGoAgain } from '../src/site-gone.ts'
import { tellSites } from '../src/site-shown.ts'
import { api, as } from './helpers.ts'
import { makeGm } from './gm.ts'
import { outboxInto } from './outbox.ts'
import { addCampaign, addMember, addPerson, addSession } from './rows.ts'

const GM = '111111111111111111'
const PLAYER = '222222222222222222'
const NOW = Math.floor(Date.now() / 1000)

let shown: ReturnType<typeof vi.fn>
let elsewhere: string | null
let linked: () => Promise<boolean>
const bindings = () =>
  ({
    ...env,
    SALVAGEUNION: {
      shown,
      linked: () => linked(),
      seated: async () => ({ seated: false, gm: null })
    },
    DUALITY_TOWN: { shown, seated: async () => ({ seated: false, gm: elsewhere }) }
  }) as unknown as Env

const state = (id = 'mine') =>
  env.DB.prepare('SELECT state FROM campaigns WHERE id = ?')
    .bind(id)
    .first<{ state: string }>()
    .then(row => row?.state)

beforeEach(async () => {
  shown = vi.fn(async () => ({ ok: true }))
  elsewhere = null
  linked = async () => false
  for (const table of [
    'site_gone',
    'site_shown',
    'jobs',
    'audit_log',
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
})

const answer = async (person: string, choice: string) =>
  api('POST', '/campaigns/mine/site-gone', await as(person), { answer: choice })

describe('a campaign deleted on its game site', () => {
  const gone = async (viewer = GM, body: unknown = { campaignId: 'mine' }) => {
    const ctx = createExecutionContext()
    const res = await gatewayFetch(
      new Request('https://kith/v1/site-campaign-gone', {
        method: 'POST',
        headers: { [VIEWER_HEADER]: viewer },
        body: JSON.stringify(body)
      }),
      bindings(),
      ctx,
      { site: 'salvageunion' }
    )
    await waitOnExecutionContext(ctx)
    return res.ok ? ((await res.json()) as { outcome: string }).outcome : res.status
  }

  it('kept by its GM, it shows none of the site’s characters any more; concluded, all of them', async () => {
    await addSession('played', 'mine', NOW - 86_400)
    const put = (site: string) =>
      env.DB.prepare(
        `UPDATE campaign_members SET character_name = 'Brick', character_sheet_url = 'https://x.test/b',
           character_site = ? WHERE user_id = ?`
      )
        .bind(site, PLAYER)
        .run()
    const left = async (choice: 'conclude' | 'keep') => {
      expect(await gone()).toBe('asked')
      expect(await answerGone(bindings(), 'mine', GM as never, choice === 'conclude')).toBe(true)
      const job = await env.DB.prepare(
        "SELECT payload FROM jobs WHERE id LIKE 'site.let-go:characters:s%:mine:%'"
      ).first<{ payload: string }>()
      expect(job === null).toBe(choice === 'conclude')
      if (job) await letGoAgain(bindings(), JSON.parse(job.payload))
      await env.DB.prepare('DELETE FROM jobs').run()
      const row = await env.DB.prepare(
        'SELECT character_name AS name FROM campaign_members WHERE user_id = ?'
      )
        .bind(PLAYER)
        .first<{ name: string | null }>()
      return row?.name
    }

    await put('duality-town')
    expect(await left('keep')).toBe('Brick')
    await put('salvageunion')
    linked = async () => true
    expect(await left('keep')).toBe('Brick')
    linked = async () => false
    expect(await left('keep')).toBeNull()
    // One of the other site's, deleted first, waits for the same answer; one saved since stays.
    await put('salvageunion')
    await env.DB.prepare(
      "INSERT INTO site_gone (campaign_id, site, gone_at) VALUES ('mine', 'duality-town', 5)"
    ).run()
    await env.DB.prepare('UPDATE campaign_members SET character_set_at = 6').run()
    expect(await gone()).toBe('asked')
    const other = { site: 'duality-town', campaignId: 'mine', goneAt: 5 }
    expect(
      await env.DB.prepare('SELECT payload FROM jobs')
        .first('payload')
        .then(p => JSON.parse(String(p)))
    ).toEqual(other)
    await expect(letGoAgain(bindings(), other)).rejects.toThrow('still asked')
    await env.DB.prepare('DELETE FROM jobs').run()
    await env.DB.prepare('UPDATE campaign_members SET character_set_at = unixepoch() + 9').run()
    expect(await left('keep')).toBe('Brick')
    await env.DB.prepare('UPDATE campaign_members SET character_set_at = NULL').run()
    expect(await left('conclude')).toBe('Brick')
  })

  it('goes from Kith too when it never met', async () => {
    expect(await gone()).toBe('removed')
    expect(await state()).toBeUndefined()
    expect(await gone()).toBe('kept')
  })

  it('leaves nothing behind for the next campaign of that name', async () => {
    await env.DB.prepare(
      "INSERT INTO links (id, target_type, target_id, label, url) VALUES ('l', 'campaign', 'mine', 'SU', 'https://salvageunion.io/')"
    ).run()
    for (const [kind, campaignId] of [
      ['site.seat', 'mine'],
      ['campaign.place', 'mine'],
      ['site.seat', 'another']
    ])
      await env.DB.prepare(
        'INSERT INTO jobs (id, kind, payload, run_at, idempotency_key) VALUES (?1, ?2, ?3, 9999999999, ?1)'
      )
        .bind(`${kind}:${campaignId}`, kind, JSON.stringify({ campaignId }))
        .run()
    expect(await gone()).toBe('removed')
    expect((await env.DB.prepare('SELECT * FROM links').all()).results).toEqual([])
    expect((await env.DB.prepare('SELECT id FROM jobs').all()).results).toEqual([
      { id: 'site.seat:another' }
    ])
  })

  it('asks when something was written for it here', async () => {
    await env.DB.prepare(
      "INSERT INTO wiki_pages (id, campaign_id, slug, title, kind, version, notes_version, changed_at) VALUES ('p', 'mine', 'npcs', 'NPCs', 'lore', 'v', 'n', 1)"
    ).run()
    expect(await gone()).toBe('asked')
    await env.DB.prepare('DELETE FROM wiki_pages').run()
  })

  it.each([
    [undefined, 'asked'],
    ['invite', 'asked'],
    ['site', 'removed']
  ])('with a player seated by %s is %s', async (via, outcome) => {
    await env.DB.prepare(
      "INSERT INTO audit_log (id, action, target_type, target_id, detail) VALUES ('a', 'member.add', 'campaign', 'mine', ?)"
    )
      .bind(JSON.stringify({ userId: PLAYER, via }))
      .run()
    expect(await gone()).toBe(outcome)
  })

  it('is no less empty for two accounts of its player having become one', async () => {
    await env.DB.prepare(
      "INSERT INTO audit_log (id, action, target_type, target_id, detail) VALUES ('a', 'member.add', 'campaign', 'mine', ?)"
    )
      .bind(JSON.stringify({ userId: PLAYER, after: { merged: true } }))
      .run()
    expect(await gone()).toBe('removed')
  })

  it('asks when its GM put a link of their own on it', async () => {
    await env.DB.prepare(
      "INSERT INTO links (id, target_type, target_id, label, url) VALUES ('l', 'campaign', 'mine', 'Rules', 'https://example.com/')"
    ).run()
    expect(await gone()).toBe('asked')
    await env.DB.prepare('DELETE FROM links').run()
  })

  it('asks when its GM wrote it a code of conduct', async () => {
    await env.DB.prepare(
      "INSERT INTO campaign_conduct (campaign_id, body) VALUES ('mine', 'Be kind.')"
    ).run()
    expect(await gone()).toBe('asked')
  })

  it('is left alone for anybody who does not run it, or while the other site plays it', async () => {
    expect(await gone(PLAYER)).toBe('kept')
    elsewhere = GM
    expect(await gone()).toBe('kept')
    expect(await state()).toBe('RUNNING')
    expect((await inboxOf(env, GM, new Date())).items).toEqual([])
    expect(await gone(GM, { campaignId: 7 })).toBe(400)
  })

  it('asks its GM when it has met, who may conclude it', async () => {
    await addSession('s1', 'mine', NOW - 40 * 86_400, { state: 'PLAYED' })
    expect(await gone()).toBe('asked')
    expect((await inboxOf(env, GM, new Date())).items).toMatchObject([
      { kind: 'site-gone', site: 'SalvageUnion.io', table: { id: 'mine' } }
    ])
    expect((await inboxOf(env, PLAYER, new Date())).items).toEqual([])
    expect((await answer(PLAYER, 'conclude')).status).toBe(404)
    expect((await answer(GM, 'conclude')).status).toBe(200)
    expect(await state()).toBe('CONCLUDED')
    expect((await inboxOf(env, GM, new Date())).items).toEqual([])
  })

  it('calls its Session 0 off without a word when concluded before it started, even on a second try', async () => {
    await env.DB.prepare("UPDATE campaigns SET state = 'FORMING' WHERE id = 'mine'").run()
    await addSession('s0', 'mine', NOW + 2 * 86_400)
    await env.DB.prepare(
      "INSERT INTO attendance (session_id, user_id, intent) VALUES ('s0', ?, 'out')"
    )
      .bind(PLAYER)
      .run()
    expect(await gone()).toBe('asked')
    await env.DB.batch([
      env.DB.prepare('DELETE FROM date_polls'),
      env.DB.prepare(
        "INSERT INTO date_polls (id, campaign_id, target_session_id, status) VALUES ('p', 'mine', 's0', 'open')"
      )
    ])
    const broken = { ...env, OUTBOX: { send: () => Promise.reject(new Error('queue down')) } }
    await expect(answerGone(broken as unknown as Env, 'mine', GM, true)).rejects.toThrow(
      'queue down'
    )
    const s0 = () => env.DB.prepare("SELECT state FROM sessions WHERE id = 's0'").first('state')
    expect(await s0()).not.toBe('CANCELLED')
    // Concluded, with its date still up: the question stays, to press again.
    expect(await state()).toBe('CONCLUDED')
    expect((await inboxOf(env, GM, new Date())).items).toMatchObject([{ kind: 'site-gone' }])
    const down: OutboxMessage[] = []
    const works = { ...env, OUTBOX: outboxInto(() => down) } as unknown as Env
    expect(await answerGone(works, 'mine', GM, false)).toBe(true)
    expect(await state()).toBe('CONCLUDED')
    expect(await s0()).toBe('CANCELLED')
    expect(down.map(message => message.kind)).toEqual(['discord.event.delete'])
    expect(await answerGone(works, 'mine', GM, true)).toBe(false)
    expect(await env.DB.prepare('SELECT status FROM date_polls').first('status')).toBe('closed')
    await env.DB.prepare('DELETE FROM date_polls').run()
  })

  it('asks too when it has a date coming, and may be kept', async () => {
    await addSession('s1', 'mine', NOW + 40 * 86_400)
    expect(await gone()).toBe('asked')
    expect((await answer(GM, 'keep')).status).toBe(200)
    expect(await state()).toBe('RUNNING')
    expect((await inboxOf(env, GM, new Date())).items).toEqual([])
  })
})

describe('telling the sites what is hidden', () => {
  const later = (minutes: number) => new Date(Date.now() + minutes * 60_000)

  it('hides a switched off GM’s campaign on each once, and shows it again', async () => {
    await tellSites(bindings(), new Date())
    expect(shown).not.toHaveBeenCalled()
    await switchOff(env, GM, new Date())
    await tellSites(bindings(), new Date())
    await tellSites(bindings(), later(60))
    expect(shown.mock.calls).toEqual(Array(2).fill([{ kithCampaignId: 'mine', shown: false }]))
    shown.mockClear()
    await switchOn(env, GM)
    await tellSites(bindings(), new Date())
    await tellSites(bindings(), later(60))
    expect(shown.mock.calls).toEqual(Array(2).fill([{ kithCampaignId: 'mine', shown: true }]))
  })

  it('asks a site that did not answer again, and puts right one it may have missed', async () => {
    shown.mockRejectedValue(new Error('no such method'))
    await switchOff(env, GM, new Date())
    await tellSites(bindings(), new Date())
    await tellSites(bindings(), later(1))
    expect(shown).toHaveBeenCalledTimes(2)
    await tellSites(bindings(), later(11))
    expect(shown).toHaveBeenCalledTimes(4)
    // Gone from Kith while hidden there: shown again.
    shown.mockClear()
    shown.mockResolvedValue({ ok: true })
    await env.DB.prepare('DELETE FROM campaigns').run()
    await tellSites(bindings(), later(12))
    expect(shown.mock.calls).toEqual(Array(2).fill([{ kithCampaignId: 'mine', shown: true }]))
  })
})
