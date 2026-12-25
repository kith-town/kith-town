import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { alsoMakeOn } from '../src/also-make.ts'
import { bringOnto, sweepBackports } from '../src/backport.ts'
import { type CampaignCopy, copyFor, sendCopies } from '../src/campaign-copy.ts'
import { isFull, joinForming } from '../src/campaigns/forming-signup.ts'
import { resetInvite } from '../src/campaigns/invites.ts'
import { putMember, removeMember } from '../src/campaigns/roster-write.ts'
import { updateCampaign } from '../src/campaigns/write.ts'
import { db, schema } from '../src/db/index.ts'
import type { Env } from '../src/env.ts'
import { listingFor } from '../src/hub/listings.ts'
import { gameWordsOf, putGameWords } from '../src/cms/game-words.ts'
import { makeLink } from '../src/site-linking.ts'
import { gatewayFetch, VIEWER_HEADER } from '../src/gateway/index.ts'
import { tellRenames } from '../src/site-changed.ts'
import { linkBetween } from '../src/site-links.ts'
import { syncSites } from '../src/site-seats.ts'
import { tellSites } from '../src/site-shown.ts'
import type { Site } from '../src/sites.ts'
import { makeGm } from './gm.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'

const GM = '111111111111111111'
const PLAYER = '222222222222222222'
const NEW = '333333333333333333'
const STRANGER = '444444444444444444'

/** A game site that keeps copies, as the contract has it do. */
const keeper = (over: Record<string, unknown> = {}) => {
  const held = new Map<string, CampaignCopy>()
  const site = {
    held,
    up: true,
    campaign: vi.fn(async (copy: CampaignCopy) => {
      if (!site.up) throw new Error('away')
      const has = held.get(copy.campaignId)
      if (!has || copy.number > has.number) held.set(copy.campaignId, copy)
      return { number: held.get(copy.campaignId)?.number ?? 0 }
    }),
    link: vi.fn(
      async (_ask: unknown): Promise<unknown> => ({
        ok: true,
        siteCampaignId: 'g1',
        url: 'https://salvageunion.io/campaigns/g1/',
        name: 'Theirs',
        takes: null,
        players: [{ person: NEW, name: 'Cy' }]
      })
    ),
    linked: vi.fn(async () => true),
    seated: vi.fn(async () => ({ seated: false, gm: GM as string | null })),
    seat: vi.fn(),
    unseat: vi.fn(),
    renamed: vi.fn(),
    shown: vi.fn(),
    adopt: vi.fn(),
    characters: vi.fn(async () => ({ ok: true, characters: [] })),
    provision: vi.fn(),
    ...over
  }
  return site
}
let su: ReturnType<typeof keeper>
let dt: ReturnType<typeof keeper>
const bindings = (over: object = {}) =>
  ({ ...env, SALVAGEUNION: su, DUALITY_TOWN: dt, ...over }) as unknown as Env

const link = async (over: { site?: Site; takes?: number | null; id?: string } = {}) => {
  const { site = 'salvageunion', takes = null, id = 'link-1' } = over
  await env.DB.prepare(
    `INSERT INTO site_links (id, campaign_id, site, site_campaign_id, gm_user_id, takes, number)
     VALUES (?, 'mine', ?, 'g1', ?, ?, 1)`
  )
    .bind(id, site, GM, takes)
    .run()
}
const row = async () => {
  const kept = await linkBetween(env, 'salvageunion', 'mine')
  if (!kept) throw new Error('not linked')
  return kept
}
const copyOf = async (id = 'link-1') => {
  const copy = await copyFor(env, id)
  if (!copy) throw new Error('no copy')
  return copy
}
const roster = async () =>
  Object.fromEntries(
    (
      await env.DB.prepare(
        "SELECT user_id, role FROM campaign_members WHERE campaign_id = 'mine'"
      ).all<{ user_id: string; role: string }>()
    ).results.map(one => [one.user_id, one.role])
  )

const call = async (
  method: string,
  path: string,
  { viewer, body, site = 'salvageunion' }: { viewer?: string; body?: unknown; site?: Site } = {}
) => {
  const ctx = createExecutionContext()
  const res = await gatewayFetch(
    new Request(`https://kith/v1${path}`, {
      method,
      headers: viewer === undefined ? {} : { [VIEWER_HEADER]: viewer },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    }),
    bindings(),
    ctx,
    { site }
  )
  await waitOnExecutionContext(ctx)
  // biome-ignore lint/suspicious/noExplicitAny: each test reads what its own call answers.
  return { status: res.status, body: (await res.json()) as any }
}
const ask = (viewer: string, body: Record<string, unknown>, id = 'link-1', site?: Site) =>
  call('POST', `/site-campaigns/${id}/changes`, { viewer, body, ...(site ? { site } : {}) })
const people = (copy: CampaignCopy | undefined) => copy?.players.map(({ person }) => person)

const signIn = (id: string) =>
  env.DB.prepare(
    'INSERT INTO sign_in_accounts (account_id, discord_id, created_at, updated_at) VALUES (?, ?, 1, 1)'
  )
    .bind(`k${id}`, id)
    .run()

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  su = keeper()
  dt = keeper({
    linked: vi.fn(async () => false),
    seated: vi.fn(async () => ({ seated: false, gm: null }))
  })
  for (const table of [
    'site_links',
    'site_backports',
    'site_renames',
    'site_shown',
    'site_gone',
    'site_making',
    'audit_log',
    'jobs',
    'signups',
    'links',
    'campaign_invites',
    'campaign_members',
    'campaigns',
    'circles',
    'sign_in_accounts',
    'person_ids',
    'users'
  ])
    await env.DB.prepare(
      `DELETE FROM ${table}${table === 'circles' ? " WHERE id != 'kith'" : ''}`
    ).run()
  await env.DB.prepare(
    "INSERT OR IGNORE INTO circles (id, name, slug) VALUES ('kith', 'Kith', 'kith')"
  ).run()
  await env.DB.prepare("UPDATE circles SET guild_id = 'server' WHERE id = 'kith'").run()
  await makeGm(env, null)
  await addPerson(GM, 'Ada')
  await addPerson(PLAYER, 'Bo')
  await addCampaign('mine')
  await addMember('mine', GM, { role: 'gm', joinedAt: 1 })
  await addMember('mine', PLAYER, { joinedAt: 2 })
})

describe('a copy', () => {
  it('has the whole campaign, and an invite made for it', async () => {
    await link()
    await env.DB.prepare(
      "UPDATE campaigns SET discord_channel_id = 'chan', state = 'HIATUS' WHERE id = 'mine'"
    ).run()
    const copy = await copyOf()
    expect(copy).toMatchObject({
      link: 'link-1',
      campaignId: 'mine',
      siteCampaignId: 'g1',
      state: 'running',
      shown: true,
      gm: { person: GM, discordId: GM, name: 'Ada' },
      channel: { guildId: 'server', channelId: 'chan' }
    })
    expect(people(copy)).toEqual([PLAYER])
    expect(copy.invite).toMatch(/^[\w-]{22}$/)
    // Made as it was asked for, which this copy's number is already past.
    expect(copy.number).toBe((await row()).number)
  })

  it('leaves out ghosts, and has who is signed up In and who else runs it', async () => {
    await link()
    await addMember('mine', NEW, { ghost: 1 })
    await addMember('mine', STRANGER, { role: 'gm', joinedAt: 0 })
    await env.DB.prepare("UPDATE campaigns SET state = 'FORMING' WHERE id = 'mine'").run()
    await addPerson('555555555555555555')
    for (const [who, state] of [
      ['555555555555555555', 'in'],
      [NEW, 'waitlisted']
    ])
      await env.DB.prepare(
        "INSERT INTO signups (target_type, target_id, user_id, state) VALUES ('campaign_forming', 'mine', ?, ?)"
      )
        .bind(who, state)
        .run()
    const copy = await copyOf()
    // Whoever it was linked under stays its GM, though another has run it longer.
    expect(copy.gm.person).toBe(GM)
    expect(people(copy)).toEqual([STRANGER, PLAYER, '555555555555555555'])
  })

  it('names another who runs it once its GM no longer does', async () => {
    await link()
    await addMember('mine', NEW, { role: 'gm' })
    await env.DB.prepare("UPDATE campaign_members SET role = 'player' WHERE user_id = ?")
      .bind(GM)
      .run()
    expect((await copyFor(env, 'link-1'))?.gm.person).toBe(NEW)
    expect((await row()).gmUserId).toBe(NEW)
  })
})

describe('its number', () => {
  const rises = async (change: () => Promise<unknown>) => {
    const before = (await row()).number
    await change()
    return (await row()).number > before
  }
  const sql = (statement: string) => () => env.DB.prepare(statement).run()

  it('rises with whatever a copy says', async () => {
    await link()
    await signIn(PLAYER)
    const changes: Record<string, () => Promise<unknown>> = {
      name: () => updateCampaign(env, 'mine', { name: 'New' }, GM),
      state: sql("UPDATE campaigns SET state = 'HIATUS' WHERE id = 'mine'"),
      hidden: sql("UPDATE campaigns SET off_at = 5 WHERE id = 'mine'"),
      channel: sql("UPDATE campaigns SET discord_channel_id = 'c9' WHERE id = 'mine'"),
      server: sql("UPDATE circles SET guild_id = 'other' WHERE id = 'kith'"),
      seat: () => addMember('mine', NEW),
      role: sql(`UPDATE campaign_members SET role = 'gm' WHERE user_id = '${NEW}'`),
      ghost: sql(`UPDATE campaign_members SET ghost = 1 WHERE user_id = '${PLAYER}'`),
      'off it': sql(`DELETE FROM campaign_members WHERE user_id = '${NEW}'`),
      'signed up': sql(
        `INSERT INTO signups (target_type, target_id, user_id, state) VALUES ('campaign_forming', 'mine', '${NEW}', 'in')`
      ),
      'signup given up': sql("UPDATE signups SET state = 'out'"),
      invite: () => resetInvite(env, 'mine', GM),
      'new invite': () => resetInvite(env, 'mine', GM),
      'their name': sql(`UPDATE users SET global_name = 'Bobo' WHERE discord_id = '${PLAYER}'`),
      'their account': sql(
        `UPDATE sign_in_accounts SET discord_id = NULL, linked_discord_id = '${PLAYER}'`
      ),
      'their account gone': sql('DELETE FROM sign_in_accounts')
    }
    for (const [what, change] of Object.entries(changes))
      expect([what, await rises(change)]).toEqual([what, true])
  })

  it('stays with what a copy doesn’t say, or another campaign', async () => {
    await link()
    await addCampaign('another')
    expect(
      await rises(async () => {
        await updateCampaign(env, 'mine', { capacity: 9 }, GM)
        await env.DB.prepare("UPDATE campaign_members SET character_name = 'Wren'").run()
        await addMember('another', NEW)
        await env.DB.prepare('UPDATE users SET dm_state = dm_state').run()
      })
    ).toBe(false)
  })

  it('is never lower than the clock, so none from before a restore is higher', async () => {
    await link()
    await updateCampaign(env, 'mine', { name: 'New' }, GM)
    expect((await row()).number).toBeGreaterThan(Date.now() - 60_000)
  })
})

describe('the sender', () => {
  it('sends a change once, and nothing when there is none', async () => {
    await link()
    await sendCopies(bindings())
    expect(su.held.get('mine')?.number).toBe((await row()).number)
    await sendCopies(bindings())
    expect(su.campaign).toHaveBeenCalledTimes(1)
    await updateCampaign(env, 'mine', { name: 'New' }, GM)
    await sendCopies(bindings())
    expect(su.held.get('mine')?.name).toBe('New')
    expect(su.campaign).toHaveBeenCalledTimes(2)
  })

  it('tries a site that is away again, further apart, and then sends only the newest', async () => {
    await link()
    // Its invite is made the first time.
    await copyFor(env, 'link-1')
    su.up = false
    const at = (seconds: number) =>
      sendCopies(bindings(), new Date(1_800_000_000_000 + seconds * 1000))
    await at(0)
    const tries = () => su.campaign.mock.calls.length
    await at(59)
    expect(tries()).toBe(1)
    await at(60)
    expect(tries()).toBe(2)
    await at(179)
    expect(tries()).toBe(2)
    // A new change goes at once, whatever became of the last.
    await updateCampaign(env, 'mine', { name: 'One' }, GM)
    await at(180)
    expect(tries()).toBe(3)
    await updateCampaign(env, 'mine', { name: 'Two' }, GM)
    su.up = true
    await at(181)
    expect(tries()).toBe(4)
    expect(su.held.get('mine')?.name).toBe('Two')
    expect(await row()).toMatchObject({ fails: 0, confirmed: (await row()).number })
  })

  it('goes past the number a site has from before this database was put back', async () => {
    await link()
    const ahead = Date.now() + 1_000_000
    su.held.set('mine', { number: ahead } as CampaignCopy)
    await sendCopies(bindings())
    expect((await row()).number).toBe(ahead + 1)
    await sendCopies(bindings())
    expect(su.held.get('mine')).toMatchObject({ number: ahead + 1, campaignId: 'mine' })
  })

  it('lets go of a campaign its site has no more', async () => {
    await link()
    su.campaign.mockResolvedValue({ gone: true } as never)
    await sendCopies(bindings())
    expect(await linkBetween(env, 'salvageunion', 'mine')).toBeUndefined()
    expect(Object.keys(await roster())).toHaveLength(2)
  })

  it('takes the place of the older calls for that site, and for no other', async () => {
    await link()
    await env.DB.prepare("UPDATE campaigns SET off_at = 5 WHERE id = 'mine'").run()
    await tellSites(bindings(), new Date())
    expect([su.shown.mock.calls.length, dt.shown.mock.calls.length]).toEqual([0, 1])
    await env.DB.prepare("UPDATE campaigns SET off_at = NULL WHERE id = 'mine'").run()
    await updateCampaign(env, 'mine', { name: 'New' }, GM)
    await tellRenames(bindings(), new Date())
    expect([su.renamed.mock.calls.length, dt.renamed.mock.calls.length]).toEqual([0, 1])
    await syncSites(bindings(), 'mine', PLAYER as never)
    expect([su.seated.mock.calls.length, dt.seated.mock.calls.length]).toEqual([0, 1])
  })
})

describe('what a site asks to change', () => {
  it('seats whoever follows the campaign’s invite, once', async () => {
    await link()
    await addPerson(NEW, 'Cy')
    const { invite } = await copyOf()
    const first = await ask(NEW, { change: 'join', invite })
    expect(first.status).toBe(200)
    expect(first.body.outcome).toBe('done')
    expect(people(first.body.copy)).toEqual([PLAYER, NEW])
    expect(people((await ask(NEW, { change: 'join', invite })).body.copy)).toEqual([PLAYER, NEW])
    // Its site has it from the answer's own copy, or this one, whichever comes first.
    expect(people(su.held.get('mine'))).toEqual([PLAYER, NEW])
  })

  it('refuses another campaign’s invite, or one that was replaced', async () => {
    await link()
    await addCampaign('another')
    const other = await resetInvite(env, 'another', GM)
    expect((await ask(NEW, { change: 'join', invite: other })).status).toBe(409)
    const old = await resetInvite(env, 'mine', GM)
    await resetInvite(env, 'mine', GM)
    const replaced = await ask(NEW, { change: 'join', invite: old })
    expect(replaced.body.error).toMatchObject({ code: 'conflict' })
    expect(replaced.body.error.message).toContain('replaced')
  })

  it('refuses a player past the fewest any of its sites takes', async () => {
    await link({ takes: 1 })
    await link({ id: 'link-2', site: 'duality-town', takes: 9 })
    expect(
      (await ask(NEW, { change: 'join' }, 'link-2', 'duality-town')).body.error.message
    ).toContain('full')
    await expect(putMember(env, 'mine', { userId: NEW }, GM)).rejects.toThrow(/SalvageUnion.io too/)
    // Who has a seat already is no more than there was.
    await putMember(env, 'mine', { userId: PLAYER, characterName: 'Wren' }, GM)
  })

  it('queues for a forming one that is full', async () => {
    await link({ takes: 1 })
    await addPerson(NEW, 'Cy')
    await env.DB.prepare("UPDATE campaigns SET state = 'FORMING' WHERE id = 'mine'").run()
    expect(await isFull(env, 'mine')).toBe(true)
    const queued = await ask(NEW, { change: 'join' })
    expect(queued.body.outcome).toBe('waitlisted')
    expect(people(queued.body.copy)).toEqual([PLAYER])
    // And the seat that comes free is theirs.
    await ask(PLAYER, { change: 'leave' })
    expect(people(await copyOf())).toEqual([NEW])
  })

  it('takes them off as they leave, however often they ask', async () => {
    await link()
    for (const _ of [1, 2]) {
      const left = await ask(PLAYER, { change: 'leave' })
      expect([left.status, people(left.body.copy)]).toEqual([200, []])
    }
    expect((await ask(GM, { change: 'leave' })).status).toBe(409)
    // They may come back.
    expect(people((await ask(PLAYER, { change: 'join' })).body.copy)).toEqual([PLAYER])
  })

  it('takes somebody off for its GM alone', async () => {
    await link()
    expect((await ask(NEW, { change: 'remove', person: PLAYER })).status).toBe(403)
    expect((await ask(PLAYER, { change: 'remove', person: PLAYER })).status).toBe(403)
    const off = await ask(GM, { change: 'remove', person: PLAYER })
    expect(people(off.body.copy)).toEqual([])
    // By that site's GM, so its own invite may seat them again; Kith's own says no.
    expect((await ask(PLAYER, { change: 'join' })).status).toBe(200)
    await removeMember(env, 'mine', PLAYER, GM)
    expect((await ask(PLAYER, { change: 'join' })).body.error.message).toContain('taken off')
  })

  it('renames it, and hands it over', async () => {
    await link()
    await link({ id: 'link-2', site: 'duality-town' })
    expect((await ask(GM, { change: 'rename', name: ' New ' })).body.copy.name).toBe('New')
    expect((await ask(GM, { change: 'rename', name: ' ' })).status).toBe(400)
    const handed = await ask(GM, { change: 'hand-over', person: PLAYER })
    expect(handed.body.copy.gm.person).toBe(PLAYER)
    expect(people(handed.body.copy)).toEqual([GM])
    // The other site has a copy too, so it is no reason to refuse, and hears of it.
    expect(dt.held.get('mine')?.gm.person).toBe(PLAYER)
    expect((await ask(GM, { change: 'hand-over', person: GM })).status).toBe(403)
  })

  it('is not handed on from a site that would keep the old GM', async () => {
    await link()
    dt.seated.mockResolvedValue({ seated: true, gm: GM })
    expect((await ask(GM, { change: 'hand-over', person: PLAYER })).status).toBe(409)
    expect(await roster()).toEqual({ [GM]: 'gm', [PLAYER]: 'player' })
  })

  it('replaces the invite once for however many asks', async () => {
    await link()
    const { invite } = await copyOf()
    const one = await ask(GM, { change: 'new-invite', replaces: invite })
    const two = await ask(GM, { change: 'new-invite', replaces: invite })
    expect(one.body.copy.invite).not.toBe(invite)
    expect(two.body.copy.invite).toBe(one.body.copy.invite)
  })

  it('deletes it with one nobody would miss, and says so again', async () => {
    await link()
    await env.DB.prepare('DELETE FROM campaign_members WHERE user_id = ?').bind(PLAYER).run()
    const gone = await ask(GM, { change: 'delete' })
    expect(gone.body).toEqual({ outcome: 'removed', copy: null })
    expect((await ask(GM, { change: 'delete' })).status).toBe(200)
    expect((await ask(GM, { change: 'rename', name: 'New' })).status).toBe(404)
  })

  it('unlinks one that is kept, for its GM or another site', async () => {
    await link()
    await env.DB.prepare(
      "INSERT INTO sessions (id, kind, campaign_id, starts_at, ends_at, state) VALUES ('s1', 'campaign_session', 'mine', 1, 2, 'PLAYED')"
    ).run()
    expect((await ask(GM, { change: 'delete' })).body.outcome).toBe('asked')
    expect(await linkBetween(env, 'salvageunion', 'mine')).toBeUndefined()
    await link()
    await link({ id: 'link-2', site: 'duality-town' })
    expect((await ask(GM, { change: 'delete' })).body.outcome).toBe('kept')
    expect((await linkBetween(env, 'duality-town', 'mine'))?.id).toBe('link-2')
  })

  it('knows a link only from its own site', async () => {
    await link()
    expect((await ask(GM, { change: 'rename', name: 'X' }, 'link-1', 'duality-town')).status).toBe(
      404
    )
    expect((await call('GET', '/site-campaigns/link-1', { site: 'duality-town' })).status).toBe(404)
    expect((await call('GET', '/site-campaigns/link-1')).body.name).toBe(
      (await copyFor(env, 'link-1'))?.name
    )
  })

  it('answers a nightly check past the number the site has', async () => {
    await link()
    const ahead = Date.now() + 1_000_000
    expect(
      (await call('GET', `/site-campaigns/link-1?holds=${ahead}`)).body.number
    ).toBeGreaterThan(ahead)
  })
})

describe('what is easy to lose', () => {
  const forming = () =>
    env.DB.prepare("UPDATE campaigns SET state = 'FORMING' WHERE id = 'mine'").run()

  it('keeps its GM while their account is off, for when they are back', async () => {
    await link()
    await addMember('mine', NEW, { role: 'gm' })
    await env.DB.prepare('UPDATE users SET off_at = 5 WHERE discord_id = ?').bind(GM).run()
    expect((await copyOf()).gm.person).toBe(GM)
  })

  it('says a hand-over was done to whoever asks again, no longer its GM', async () => {
    await link()
    await ask(GM, { change: 'hand-over', person: PLAYER })
    const again = await ask(GM, { change: 'hand-over', person: PLAYER })
    expect([again.status, again.body.copy.gm.person]).toEqual([200, PLAYER])
  })

  it('refuses it to its circle’s owner, who is not on it', async () => {
    await link()
    await env.DB.prepare("UPDATE circles SET owner_user_id = ? WHERE id = 'kith'").bind(NEW).run()
    const taken = await ask(NEW, { change: 'hand-over', person: NEW })
    expect([taken.status, (await copyOf()).gm.person]).toEqual([409, GM])
  })

  it('names its circle’s next owner once nobody on it runs it', async () => {
    await link()
    await addPerson(NEW, 'Cy')
    await env.DB.prepare("DELETE FROM campaign_members WHERE role = 'gm'").run()
    const { number } = await row()
    await env.DB.prepare("UPDATE circles SET owner_user_id = ? WHERE id = 'kith'").bind(NEW).run()
    expect((await row()).number).toBeGreaterThan(number)
    expect((await copyOf()).gm.person).toBe(NEW)
  })

  it('never says a link that stands is gone, nor throws at a site', async () => {
    await link()
    await env.DB.prepare("DELETE FROM campaign_members WHERE role = 'gm'").run()
    await env.DB.prepare("UPDATE circles SET owner_user_id = NULL WHERE id = 'kith'").run()
    const left = await ask(PLAYER, { change: 'leave' })
    expect([left.status, left.body.error.code]).toEqual([500, 'internal'])
  })

  it('counts who is signed up In, and shows the site’s limit as its own', async () => {
    await link({ takes: 2 })
    await forming()
    await ask(NEW, { change: 'join' })
    await expect(putMember(env, 'mine', { userId: STRANGER }, GM)).rejects.toThrow(/2 players/)
    const listed = await listingFor(env, 'campaign', 'mine', {
      userId: GM as never,
      isAdmin: true
    } as never)
    expect(listed).toMatchObject({ capacity: 2, taken: 2 })
  })

  it('seats who waited once the site that was full lets go of it, or takes more', async () => {
    await link({ takes: 1 })
    await forming()
    await ask(NEW, { change: 'join' })
    await ask(STRANGER, { change: 'join' })
    const waiting = () =>
      env.DB.prepare("SELECT count(*) AS n FROM signups WHERE state = 'waitlisted'").first('n')
    expect(await waiting()).toBe(2)
    await makeLink(env, {
      campaignId: 'mine',
      site: 'salvageunion',
      siteCampaignId: 'g1',
      gm: GM as never,
      siteName: undefined,
      side: { takes: 2, players: [] }
    })
    expect(await waiting()).toBe(1)
    su.campaign.mockResolvedValue({ gone: true } as never)
    await sendCopies(bindings())
    expect(await waiting()).toBe(0)
  })
})

describe('linking', () => {
  const side = {
    url: 'https://salvageunion.io/campaigns/g1/',
    takes: 5,
    players: [{ person: NEW, name: 'Cy' }, { person: GM }]
  }
  const start = (over: object = {}, viewer = GM) =>
    call('POST', '/site-campaigns', {
      viewer,
      body: { siteCampaignId: 'g1', name: 'Theirs', site: side, ...over }
    })

  it('answers the first copy to a site that keeps them, for a GM who has signed in', async () => {
    await signIn(GM)
    const made = await start()
    expect(made.status).toBe(201)
    expect(made.body.copy).toMatchObject({
      name: 'Theirs',
      gm: { person: GM },
      siteCampaignId: 'g1'
    })
    expect(made.body.copy.players).toMatchObject([{ discordId: NEW, name: 'Cy' }])
    const again = await start()
    expect([again.status, again.body.copy.link]).toEqual([200, made.body.copy.link])
    expect([su.adopt.mock.calls.length, su.link.mock.calls.length]).toEqual([0, 0])
    const page = await env.DB.prepare('SELECT url FROM links').all()
    expect(page.results).toEqual([{ url: side.url }])
  })

  it('names its game, and never again once its GM has cleared it', async () => {
    await signIn(GM)
    const made = await start()
    const campaign = async () => {
      const row = await db(env)
        .select()
        .from(schema.campaigns)
        .where(eq(schema.campaigns.id, made.body.campaignId))
        .get()
      if (!row) throw new Error('no campaign')
      return row
    }
    expect((await gameWordsOf(env, await campaign())).system).toBe('Salvage Union')
    await putGameWords(env, await campaign(), { system: null }, GM as never)
    await start()
    expect((await gameWordsOf(env, await campaign())).system).toBeNull()
  })

  it('adds its page though the site refused it once', async () => {
    await signIn(GM)
    await start({ site: undefined })
    await env.DB.prepare('DELETE FROM links').run()
    await env.DB.prepare("UPDATE site_backports SET state = 'refused', refusal = 'No.'").run()
    expect((await start()).body.copy).toBeDefined()
    expect((await env.DB.prepare('SELECT url FROM links').all()).results).toEqual([
      { url: side.url }
    ])
    expect(await env.DB.prepare('SELECT state FROM site_backports').first('state')).toBe('linked')
  })

  it('leaves it the site’s own until its GM signs in, then asks for it', async () => {
    const made = await start()
    expect(made.body).toEqual({ campaignId: expect.any(String) })
    expect(await linkBetween(env, 'salvageunion', made.body.campaignId)).toBeUndefined()
    await signIn(GM)
    su.link.mockImplementation(async () => ({
      ok: true,
      siteCampaignId: 'g1',
      name: 'Renamed',
      ...side
    }))
    await bringOnto(bindings(), GM as never)
    await sendCopies(bindings())
    const copy = su.held.get(made.body.campaignId)
    // Nobody has seen it on Kith, so the name they gave it since is its name.
    expect(copy).toMatchObject({ name: 'Renamed', players: [{ discordId: NEW }] })
    expect(su.adopt).not.toHaveBeenCalled()
  })

  it('asks a site from before copies the older way', async () => {
    await start({ site: undefined })
    await signIn(GM)
    su.link.mockRejectedValue(new Error('The RPC receiver does not implement the method "link".'))
    su.adopt.mockResolvedValue({ ok: true, url: side.url })
    await bringOnto(bindings(), GM as never)
    expect(su.adopt).toHaveBeenCalledTimes(1)
    expect((await env.DB.prepare('SELECT 1 FROM site_links').all()).results).toEqual([])
  })

  it('makes one on a site by the same call, with nobody taken off or asked again', async () => {
    await addPerson(NEW, 'Cy')
    const made = await alsoMakeOn(bindings(), 'salvageunion', 'mine', GM as never)
    expect(made).toEqual({ site: 'salvageunion', url: 'https://salvageunion.io/campaigns/g1/' })
    expect(await roster()).toEqual({ [GM]: 'gm', [PLAYER]: 'player', [NEW]: 'player' })
    await alsoMakeOn(bindings(), 'salvageunion', 'mine', GM as never, undefined, true)
    await removeMember(env, 'mine', NEW, GM)
    // Asked again of a link that stands, or anew: who was taken off here stays off.
    await alsoMakeOn(bindings(), 'salvageunion', 'mine', GM as never, undefined, true)
    await env.DB.prepare('DELETE FROM site_links').run()
    await alsoMakeOn(bindings(), 'salvageunion', 'mine', GM as never, undefined, true)
    expect(await roster()).toEqual({ [GM]: 'gm', [PLAYER]: 'player' })
  })

  it('links those from before copies anew each hour, keeping Kith’s name and adding players', async () => {
    const add = () =>
      env.DB.prepare(
        `INSERT INTO site_backports (site, site_campaign_id, campaign_id, gm_user_id, state, uncovered_at)
         VALUES ('salvageunion', 'g1', 'mine', ?, 'linked', 1)`
      )
        .bind(GM)
        .run()
    await add()
    const name = (await env.DB.prepare('SELECT name FROM campaigns').first('name')) as string
    // Gone there: asked nothing that would make another.
    su.linked.mockResolvedValue(false)
    await sweepBackports(bindings())
    expect(su.link).not.toHaveBeenCalled()
    // Another GM's there, who runs nothing here.
    su.linked.mockResolvedValue(true)
    su.seated.mockResolvedValue({ seated: false, gm: STRANGER })
    await sweepBackports(bindings())
    expect(su.link).not.toHaveBeenCalled()
    su.seated.mockResolvedValue({ seated: false, gm: GM })
    await sweepBackports(bindings())
    await sendCopies(bindings())
    expect(su.held.get('mine')).toMatchObject({
      name,
      players: [{ person: PLAYER }, { discordId: NEW }]
    })
    const kept = await env.DB.prepare(
      "SELECT json_extract(detail, '$.siteName') AS name FROM audit_log WHERE action = 'campaign.link'"
    ).first('name')
    expect(kept).toBe('Theirs')
    await sweepBackports(bindings())
    expect(su.link).toHaveBeenCalledTimes(1)
  })

  it('is taken anew from the site that has it already, and not from another', async () => {
    await signIn(GM)
    await env.DB.prepare(
      "INSERT INTO links (id, target_type, target_id, label, url) VALUES ('l1', 'campaign', 'mine', 'x', 'https://salvageunion.io/campaigns/g1/')"
    ).run()
    expect((await start({ campaignId: 'mine' }, STRANGER)).status).toBe(409)
    const elsewhere = await call('POST', '/site-campaigns', {
      viewer: GM,
      site: 'duality-town',
      body: { siteCampaignId: 'd1', name: 'Theirs', site: side, campaignId: 'mine' }
    })
    expect(elsewhere.status).toBe(409)
    const own = await start({ campaignId: 'mine' })
    expect([own.status, own.body.copy?.campaignId]).toEqual([201, 'mine'])
    // Linked now, it is no other's to pick.
    expect((await call('GET', '/site-campaigns', { viewer: GM })).body.campaigns).toEqual([])
    await joinForming(env, 'mine', NEW as never)
  })
})
