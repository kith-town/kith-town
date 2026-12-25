import { describe, expect, it } from 'bun:test'
import { KITH_VIEWER_HEADER, type KithBinding } from '@kithtown/client'
import { fakeKith } from '@kithtown/client/testing'
import {
  adoptInput,
  answerKithSession,
  askKithChange,
  campaignCopyOf,
  forgetKithCharacters,
  KithRefusal,
  kithSiteAnswer,
  linkAskOf,
  linkKithTable,
  newestCopy,
  ProvisionRefusal,
  pressKithStop,
  isKithPerson,
  kithNames,
  kithNamesHere,
  provisionInput,
  seatedOf,
  charactersOf,
  renamedOf,
  shownOf,
  siteGateway,
  syncKithSeat
} from '@kithtown/worker/kith'
import { HAND_OFF_TIE_SQL, SIGN_IN_SQL } from '../src/d1'
import { testDatabase } from '../src/d1/testing'

const VIEWER = '123456789012345678'

const next = {
  sessionId: 's1',
  title: 'Session 4',
  startsAt: 1_800_000_000_000,
  endsAt: 1_800_010_800_000,
  day: '2027-01-15',
  dayLabel: 'Fri 15 Jan',
  state: 'SCHEDULED',
  location: null,
  campaignId: 'c1',
  rosterSize: 4,
  tally: { in: 2, out: 0, maybe: 1, noReply: 1 },
  quorum: {
    rule: 'quorum',
    required: 3,
    saidIn: 2,
    saidOut: 0,
    roster: 4,
    met: false,
    confirmed: false,
    state: 'SCHEDULED',
    slipped: false
  },
  inJeopardy: false,
  mine: true,
  canAnswer: true,
  myIntent: null,
  circleId: 'k1',
  role: 'player'
}

type Call = { method: string; path: string; viewer: string | null; body: unknown }
type Answers = Record<string, [number, unknown]>

/** A Kith gateway that answers `METHOD /path` from a table (404 otherwise), keeping each call. */
function kith(answers: Answers): KithBinding & { calls: Call[] } {
  const calls: Call[] = []
  return {
    calls,
    async fetch(request) {
      const path = new URL(request.url).pathname.replace(/^\/v1/, '')
      const text = await request.text()
      calls.push({
        method: request.method,
        path,
        viewer: request.headers.get(KITH_VIEWER_HEADER),
        body: text ? JSON.parse(text) : undefined
      })
      const [status, body] = answers[`${request.method} ${path}`] ?? [
        404,
        { error: { code: 'not_found', message: 'No.' } }
      ]
      return new Response(JSON.stringify(body), { status })
    }
  }
}

const table = (over: { canEdit?: boolean; upcoming?: unknown[] } = {}): Answers => ({
  'GET /campaigns/c1/table': [
    200,
    {
      campaign: {
        id: 'c1',
        listing: { name: 'The Hollow Crown' },
        member: true,
        canEdit: over.canEdit ?? true
      },
      sessions: { upcoming: over.upcoming ?? [next], underway: null, past: [] }
    }
  ]
})

/** What a call rejected with, or undefined when it answered. */
const refused = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => undefined,
    (error: unknown) => error
  )

const refusal = (code: string) => (error: unknown) =>
  error instanceof KithRefusal && error.code === code

describe('kithSiteAnswer', () => {
  it('serves only a binding that says it is Kith', async () => {
    await expect(kithSiteAnswer({}, 'provision', async () => ({ a: 1 }))).rejects.toThrow(
      'not_kith'
    )
    await expect(kithSiteAnswer(undefined, 'provision', async () => ({ a: 1 }))).rejects.toThrow(
      'not_kith'
    )
    expect(await kithSiteAnswer({ caller: 'kith' }, 'provision', async () => ({ a: 1 }))).toEqual({
      ok: true,
      a: 1
    })
  })

  it('answers a refusal in words, and keeps anything else back', async () => {
    expect(
      await kithSiteAnswer({ caller: 'kith' }, 'adopt', async () => {
        throw new ProvisionRefusal('Not a Kith.town campaign')
      })
    ).toEqual({ ok: false, refusal: 'Not a Kith.town campaign' })
    const logged = console.error
    console.error = () => undefined
    try {
      await expect(
        kithSiteAnswer({ caller: 'kith' }, 'adopt', async () => {
          throw new Error('secret table name')
        })
      ).rejects.toThrow(/^adopt_failed$/)
    } finally {
      console.error = logged
    }
  })
})

describe('provisionInput', () => {
  const good = {
    discordId: VIEWER,
    name: 'Rook',
    avatarUrl: `https://cdn.discordapp.com/avatars/${VIEWER}/a.png`,
    kithCampaignId: 'c1',
    campaignName: 'The Hollow Crown'
  }

  it('keeps what Kith sent, well formed', () => {
    expect(provisionInput({ ...good, username: 'rook_1' })).toEqual({
      ...good,
      aliases: [],
      username: 'rook_1'
    })
  })

  it('drops a malformed username, a name not a string and an avatar not on Discord', () => {
    expect(
      provisionInput({
        ...good,
        username: 'Rook!',
        name: 4,
        avatarUrl: 'https://evil.example/a.png'
      })
    ).toEqual({ ...good, aliases: [], name: '', avatarUrl: null })
    expect(
      provisionInput({
        ...good,
        avatarUrl: 'https://cdn.discordapp.com/avatars/999/a.png'
      }).avatarUrl
    ).toBeNull()
    expect(
      provisionInput({ ...good, avatarUrl: 'https://cdn.discordapp.com/embed/avatars/2.png' })
        .avatarUrl
    ).toBe('https://cdn.discordapp.com/embed/avatars/2.png')
  })

  it('reads no name but the ones Kith gives a person', () => {
    expect(kithNames({ discordId: VIEWER, aliases: ['account:k1'] })).toEqual([VIEWER])
    expect(kithNames({ discordId: 'account:k1' })).toEqual(['account:k1'])
    expect(kithNames({ discordId: 'x' })).toEqual([])
    expect(kithNames(null)).toEqual([])
  })

  it('reads the permanent id, alone or beside a Discord', () => {
    // Born with Discord: made ahead under it, found by either.
    expect(kithNames({ accountId: 'k1', discordId: VIEWER })).toEqual([VIEWER, 'account:k1'])
    // Born by email: the account, then a Discord attached to it.
    expect(kithNames({ accountId: 'k1' })).toEqual(['account:k1'])
    expect(kithNames({ accountId: 'k1', attachedDiscord: VIEWER })).toEqual(['account:k1', VIEWER])
    expect(
      kithNames({
        accountId: 'k1',
        attachedDiscord: VIEWER,
        discordId: 'account:k1'
      })
    ).toEqual(['account:k1', VIEWER])
    expect(kithNames({ accountId: 'a/b', attachedDiscord: VIEWER })).toEqual([])
    const { discordId: _, ...unnamed } = good
    const made = provisionInput(
      { ...unnamed, accountId: 'k1', attachedDiscord: VIEWER },
      { withoutDiscord: true }
    )
    expect(made).toEqual({ ...good, discordId: 'account:k1', aliases: [VIEWER] })
    expect(
      adoptInput({ accountId: 'k1', gameId: 'g1', kithCampaignId: 'c1' }, { withoutDiscord: true })
    ).toEqual({ discordId: 'account:k1', aliases: [], gameId: 'g1', kithCampaignId: 'c1' })
  })

  it('takes a person without Discord, as both products name them', () => {
    const made = provisionInput(
      { ...good, discordId: 'account:5f0c-a1', avatarUrl: 'https://x' },
      { withoutDiscord: true }
    )
    expect(made.discordId).toBe('account:5f0c-a1')
    expect(made.avatarUrl).toBeNull()
    // Their avatar under a Discord they attached since.
    const attached = `https://cdn.discordapp.com/avatars/${VIEWER}/a.png`
    expect(
      provisionInput(
        { ...good, accountId: '5f0c-a1', attachedDiscord: VIEWER, avatarUrl: attached },
        { withoutDiscord: true }
      ).avatarUrl
    ).toBe(attached)
    expect(isKithPerson('account:5f0c-a1')).toBe(true)
    expect(isKithPerson(VIEWER)).toBe(true)
    expect(isKithPerson('test:abc')).toBe(false)
    expect(isKithPerson(7)).toBe(false)
  })

  it('refuses in words', () => {
    expect(() => provisionInput(null)).toThrow('Not a Discord account')
    expect(() => provisionInput({ ...good, discordId: 'x' })).toThrow('Not a Discord account')
    // Only a site that makes their account as a person, not a Discord id, takes one without Discord.
    expect(() => provisionInput({ ...good, discordId: 'account:k1' })).toThrow(
      'Not a Discord account'
    )
    const opted = { withoutDiscord: true }
    expect(() => provisionInput({ ...good, discordId: 'account:' }, opted)).toThrow(
      'Not a Kith.town account'
    )
    expect(() => provisionInput({ ...good, discordId: 'account:a/b' }, opted)).toThrow(
      'Not a Kith.town account'
    )
    expect(() => provisionInput({ ...good, kithCampaignId: 'a/b' })).toThrow(
      'Not a Kith.town campaign'
    )
    expect(() => provisionInput({ ...good, campaignName: ' ' })).toThrow('A campaign needs a name')
    expect(() => provisionInput({ ...good, campaignName: 3 }, { game: 'Game' })).toThrow(
      'A Game needs a name'
    )
  })
})

describe('adoptInput', () => {
  it('reads the site’s own id key', () => {
    expect(adoptInput({ discordId: VIEWER, gameId: 'g1', kithCampaignId: 'c1' })).toEqual({
      discordId: VIEWER,
      aliases: [],
      gameId: 'g1',
      kithCampaignId: 'c1'
    })
    expect(
      adoptInput(
        { discordId: VIEWER, campaignId: 'g1', kithCampaignId: 'c1' },
        { idKey: 'campaignId' }
      )
    ).toEqual({ discordId: VIEWER, aliases: [], gameId: 'g1', kithCampaignId: 'c1' })
  })

  it('refuses in words', () => {
    expect(() => adoptInput({ discordId: VIEWER, kithCampaignId: 'c1' }, { game: 'Game' })).toThrow(
      'Not a Game'
    )
    expect(() => adoptInput({ discordId: VIEWER, gameId: 'g', kithCampaignId: '' })).toThrow(
      'Not a Kith.town campaign'
    )
  })
})

describe('siteGateway', () => {
  it('asks as the viewer', async () => {
    const binding = kith(table())
    await siteGateway(binding, VIEWER).campaignTable('c1')
    expect(binding.calls[0]?.viewer).toBe(VIEWER)
  })

  it('gives up on a Kith that does not answer in time', async () => {
    const binding: KithBinding = { fetch: () => new Promise(() => undefined) }
    await expect(siteGateway(binding, VIEWER, 5).campaign('c1')).rejects.toThrow(
      'Kith.town did not answer in time'
    )
  })
})

describe('siteGateway, a body that stalls', () => {
  it('gives up on a Kith that sends headers and then stalls', async () => {
    const binding: KithBinding = {
      fetch: async () =>
        new Response(new ReadableStream({ start: () => undefined }), { status: 200 })
    }
    await expect(siteGateway(binding, VIEWER, 5).campaign('c1')).rejects.toThrow(
      'Kith.town did not answer in time'
    )
  })
})

describe('siteGateway, an answer with no body', () => {
  it('takes a 204 as an answer', async () => {
    const binding: KithBinding = { fetch: async () => new Response(null, { status: 204 }) }
    await expect(siteGateway(binding, VIEWER).rsvp('s1', { intent: 'in' })).resolves.toBeUndefined()
  })
})

describe('linkKithTable', () => {
  it('reads a table the viewer runs', async () => {
    const found = await linkKithTable(kith(table()), VIEWER, 'https://kith.town/table/campaign/c1')
    expect(found.campaignId).toBe('c1')
    expect(found.runs).toBe(true)
  })

  it('refuses with a code for each way it can fail', async () => {
    expect(await refused(linkKithTable(kith(table()), VIEWER, 'https://example.com/x'))).toSatisfy(
      refusal('notALink')
    )
    expect(await refused(linkKithTable(undefined, VIEWER, 'c1'))).toSatisfy(refusal('unreachable'))
    expect(await refused(linkKithTable(kith({}), VIEWER, 'c1'))).toSatisfy(refusal('notFound'))
    const down = kith({ 'GET /campaigns/c1/table': [503, {}] })
    expect(await refused(linkKithTable(down, VIEWER, 'c1'))).toSatisfy(refusal('unreachable'))
    expect(await refused(linkKithTable(kith(table({ canEdit: false })), VIEWER, 'c1'))).toSatisfy(
      refusal('notYours')
    )
  })
})

describe('answerKithSession', () => {
  it('answers the next session and reads the table back', async () => {
    const binding = kith({ ...table(), 'PUT /sessions/s1/rsvp': [200, {}] })
    const after = await answerKithSession(binding, VIEWER, 'c1', 's1', 'maybe')
    expect(binding.calls.find(c => c.method === 'PUT')?.body).toEqual({ intent: 'maybe' })
    expect(after.campaignId).toBe('c1')
  })

  it('says the table as it was, answered, when Kith can’t read it back', async () => {
    let reads = 0
    const binding: KithBinding = {
      async fetch(request) {
        const path = new URL(request.url).pathname.replace(/^\/v1/, '')
        if (request.method === 'PUT') return new Response('{}', { status: 200 })
        reads += 1
        if (reads > 1) return new Response('{}', { status: 503 })
        const [status, body] = table()[`GET ${path}`] ?? [404, {}]
        return new Response(JSON.stringify(body), { status })
      }
    }
    const after = await answerKithSession(binding, VIEWER, 'c1', 's1', 'out')
    expect(after.next?.myIntent).toBe('out')
    // The read-back failed, so the tally is moved by hand: one fewer unanswered, one more out.
    expect(after.next?.tally.out).toBe(next.tally.out + 1)
    expect(after.next?.tally.noReply).toBe(next.tally.noReply - 1)
    expect(after.next?.quorum.saidIn).toBe(after.next?.tally.in ?? -1)
    expect(after.next?.quorum.saidOut).toBe(1)
  })

  it('says it confirmed when the answer reached the count and can’t be read back', async () => {
    const short = table({ upcoming: [{ ...next, state: 'JEOPARDY', inJeopardy: true }] })
    let reads = 0
    const binding: KithBinding = {
      async fetch(request) {
        if (request.method === 'PUT') return new Response('{}', { status: 200 })
        reads += 1
        if (reads > 1) return new Response('{}', { status: 503 })
        const [status, body] = short['GET /campaigns/c1/table'] ?? [404, {}]
        return new Response(JSON.stringify(body), { status })
      }
    }
    const after = await answerKithSession(binding, VIEWER, 'c1', 's1', 'in')
    expect(after.next).toMatchObject({
      state: 'CONFIRMED',
      inJeopardy: false,
      quorum: { saidIn: 3, met: true, confirmed: true }
    })
  })

  it('refuses with a code, and passes Kith’s own refusal on', async () => {
    expect(await refused(answerKithSession(kith(table()), VIEWER, null, 's1', 'in'))).toSatisfy(
      refusal('notLinked')
    )
    expect(await refused(answerKithSession(undefined, VIEWER, 'c1', 's1', 'in'))).toSatisfy(
      refusal('unreachable')
    )
    expect(await refused(answerKithSession(kith({}), VIEWER, 'c1', 's1', 'in'))).toSatisfy(
      refusal('unreachable')
    )
    expect(
      await refused(answerKithSession(kith(table({ upcoming: [] })), VIEWER, 'c1', 's1', 'in'))
    ).toSatisfy(refusal('notNext'))
    const begun = kith(table({ upcoming: [{ ...next, startsAt: 1_700_000_000 }] }))
    const late = await answerKithSession(begun, VIEWER, 'c1', 's1', 'in').catch(e => e)
    expect([late.code, late.message]).toEqual(['kith', 'That session has already started.'])
    const said = kith({
      ...table(),
      'PUT /sessions/s1/rsvp': [403, { error: { code: 'forbidden', message: 'Not your seat.' } }]
    })
    const error = await answerKithSession(said, VIEWER, 'c1', 's1', 'in').catch(e => e)
    expect(error).toBeInstanceOf(KithRefusal)
    expect([error.code, error.status, error.message]).toEqual(['kith', 403, 'Not your seat.'])
    const down = kith({ ...table(), 'PUT /sessions/s1/rsvp': [500, {}] })
    expect(await refused(answerKithSession(down, VIEWER, 'c1', 's1', 'in'))).toSatisfy(
      refusal('unreachable')
    )
  })
})

describe('syncKithSeat', () => {
  const seat = {
    person: null,
    character: 'Old Name',
    sheetUrl: null,
    mine: true,
    role: 'player',
    state: 'in'
  }

  it('puts the character on the player’s seat', async () => {
    const binding = kith({
      'GET /campaigns/c1/roster': [200, { roster: [seat] }],
      'PUT /homes/c1/character': [200, {}]
    })
    const synced = await syncKithSeat(binding, VIEWER, 'c1', {
      name: `  ${'x'.repeat(100)} `,
      sheetUrl: 'https://site.example/c/1/'
    })
    expect(synced).toBe(true)
    expect(binding.calls.at(-1)?.body).toEqual({
      name: 'x'.repeat(80),
      sheetUrl: 'https://site.example/c/1/'
    })
  })

  it('sends a name trimmed once cut, and no sheet link Kith would refuse', async () => {
    const binding = kith({
      'GET /campaigns/c1/roster': [200, { roster: [seat] }],
      'PUT /homes/c1/character': [200, {}]
    })
    await syncKithSeat(binding, VIEWER, 'c1', {
      name: `${'x'.repeat(79)} Smith`,
      sheetUrl: `https://site.example/${'c'.repeat(500)}`
    })
    expect(binding.calls.at(-1)?.body).toEqual({
      name: 'x'.repeat(79),
      sheetUrl: null
    })
  })

  it('writes nothing when the seat says so already', async () => {
    const binding = kith({
      'GET /campaigns/c1/roster': [200, { roster: [{ ...seat, characterSite: 'duality-town' }] }]
    })
    expect(await syncKithSeat(binding, VIEWER, 'c1', { name: 'Old Name', sheetUrl: null })).toBe(
      true
    )
    expect(binding.calls.map(c => c.method)).toEqual(['GET'])
  })

  it('says so again when Kith doesn’t know it for a site’s', async () => {
    const binding = kith({
      'GET /campaigns/c1/roster': [200, { roster: [seat] }],
      'PUT /homes/c1/character': [200, {}]
    })
    await syncKithSeat(binding, VIEWER, 'c1', { name: 'Old Name', sheetUrl: null })
    expect(binding.calls.map(c => c.method)).toEqual(['GET', 'PUT'])
  })

  it('takes the site’s character off for a player who plays none, whatever the roster shows', async () => {
    const binding = kith({ 'PUT /homes/c1/character': [200, {}] })
    expect(await syncKithSeat(binding, VIEWER, 'c1', null)).toBe(true)
    expect(binding.calls.map(c => c.method)).toEqual(['PUT'])
    expect(binding.calls[0]?.body).toEqual({ name: null, sheetUrl: null })
  })

  it('answers false for a GM’s seat, a blank name, no binding or Kith away', async () => {
    const gm = kith({ 'GET /campaigns/c1/roster': [200, { roster: [{ ...seat, role: 'gm' }] }] })
    expect(await syncKithSeat(gm, VIEWER, 'c1', { name: 'A', sheetUrl: null })).toBe(false)
    expect(await syncKithSeat(gm, VIEWER, 'c1', { name: ' ', sheetUrl: null })).toBe(false)
    expect(await syncKithSeat(undefined, VIEWER, 'c1', { name: 'A', sheetUrl: null })).toBe(false)
    const warned = console.warn
    console.warn = () => undefined
    try {
      expect(await syncKithSeat(kith({}), VIEWER, 'c1', { name: 'A', sheetUrl: null })).toBe(false)
    } finally {
      console.warn = warned
    }
  })
})

describe('pressKithStop', () => {
  it('presses the Stop Sign for the linked table', async () => {
    const binding = kith({ 'POST /homes/c1/stop': [200, { posted: true }] })
    expect(await pressKithStop(binding, VIEWER, 'c1')).toEqual({ posted: true } as never)
  })

  it('refuses with a code', async () => {
    expect(await refused(pressKithStop(kith({}), VIEWER, null))).toSatisfy(refusal('notLinked'))
    expect(await refused(pressKithStop(undefined, VIEWER, 'c1'))).toSatisfy(refusal('unreachable'))
    expect(await refused(pressKithStop(kith({}), VIEWER, 'c1'))).toSatisfy(refusal('kith'))
  })
})

describe('forgetKithCharacters', () => {
  it('asks Kith, as the person, with each name once, as a seat keeps it', async () => {
    const { binding, state } = fakeKith()
    await forgetKithCharacters(binding, VIEWER, [' Wren ', 'Wren', '', 'x'.repeat(90)])
    expect(state.forgotten).toEqual([{ viewer: VIEWER, body: { names: ['Wren', 'x'.repeat(80)] } }])
  })

  it('refuses as unreachable when Kith is away', async () => {
    const { binding, state } = fakeKith()
    state.up = false
    expect(await refused(forgetKithCharacters(binding, VIEWER, []))).toSatisfy(
      refusal('unreachable')
    )
  })

  it('has nobody to ask without a binding, or about a test account', async () => {
    await forgetKithCharacters(undefined, VIEWER, ['Wren'])
    const { binding, state } = fakeKith()
    await forgetKithCharacters(binding, 'test:abc', ['Wren'])
    expect(state.asks).toEqual([])
  })
})

describe('shownOf', () => {
  it('reads a Kith campaign and whether it is shown, and nothing else', () => {
    expect(shownOf({ kithCampaignId: 'c-1', shown: false, more: 1 })).toEqual({
      kithCampaignId: 'c-1',
      shown: false
    })
    expect(shownOf({ kithCampaignId: 'not one', shown: true })).toBeNull()
    expect(shownOf({ kithCampaignId: 'c-1', shown: 'no' })).toBeNull()
    expect(shownOf(null)).toBeNull()
  })
})

describe('renamedOf', () => {
  it('reads a Kith campaign and its new name, trimmed', () => {
    expect(renamedOf({ kithCampaignId: 'c-1', name: ' The Long Road ', more: 1 })).toEqual({
      kithCampaignId: 'c-1',
      name: 'The Long Road'
    })
    expect(renamedOf({ kithCampaignId: 'not one', name: 'The Long Road' })).toBeNull()
    expect(renamedOf({ kithCampaignId: 'c-1', name: ' ' })).toBeNull()
    expect(renamedOf(null)).toBeNull()
  })
})

describe('charactersOf', () => {
  it('reads the campaign as Kith and as the site name it', () => {
    const asked = { kithCampaignId: 'c-1', siteCampaignId: 'g1' }
    expect(charactersOf({ ...asked, more: 1 })).toEqual(asked)
    expect(charactersOf({ ...asked, kithCampaignId: 'not one' })).toBeNull()
    expect(charactersOf({ ...asked, siteCampaignId: '' })).toBeNull()
    expect(charactersOf(null)).toBeNull()
  })
})

describe('seatedOf', () => {
  it('reads Kith’s names for the person and the Kith table', () => {
    expect(seatedOf({ accountId: 'k1', discordId: '123', kithCampaignId: 'c-1' })).toEqual({
      names: ['123', 'account:k1'],
      kithCampaignId: 'c-1'
    })
  })

  it('is null for an ill-formed person or table', () => {
    expect(seatedOf({ discordId: 'nobody', kithCampaignId: 'c-1' })).toBeNull()
    expect(seatedOf({ discordId: '123', kithCampaignId: 'not a table' })).toBeNull()
    expect(seatedOf({ discordId: '123' })).toBeNull()
    expect(seatedOf(null)).toBeNull()
  })
})

describe('kithNamesHere', () => {
  const db = testDatabase({ sql: [SIGN_IN_SQL, HAND_OFF_TIE_SQL] })
  db.sqlite.exec(`insert into accounts (account_id, discord_id, central_id, created_at, updated_at) values
    ('own', null, null, 0, 0),
    ('tied', null, 'kith:k9', 0, 0),
    ('discord', '123', null, 0, 0)`)

  it('drops an account: name that is this site’s own account, and keeps the rest in order', async () => {
    expect(await kithNamesHere(db, ['123', 'account:own', 'account:tied', 'account:k1'])).toEqual([
      '123',
      'account:tied',
      'account:k1'
    ])
  })

  it('reads a site’s own accounts table', async () => {
    const other = testDatabase({ sql: [] })
    other.sqlite.exec(`create table people (account_id text primary key, discord_id text, central_id text);
      insert into people values ('mine', null, null);`)
    expect(
      await kithNamesHere(other, ['account:mine', '9'], {
        accounts: 'people',
        sessions: 'sessions'
      })
    ).toEqual(['9'])
  })
})

describe('a campaign’s copy, as a site keeps it', () => {
  const linked = async () => {
    const kith = fakeKith()
    const answer = await siteGateway(kith.binding, '1').siteCampaign({
      siteCampaignId: 'g1',
      name: 'Mine',
      site: { url: 'https://site.example/campaigns/g1/', takes: null, players: [{ person: '2' }] }
    })
    if (answer.copy === undefined) throw new Error('no copy')
    return { kith, copy: answer.copy }
  }

  it('is taken whole or not at all', async () => {
    const { copy } = await linked()
    expect(campaignCopyOf(copy)).toEqual(copy)
    for (const wrong of [
      { gm: null },
      { gm: { ...copy.gm, discordId: undefined } },
      { players: [{ person: 'x' }] },
      { number: '5' },
      { state: 'RUNNING' },
      { shown: undefined },
      { channel: { guildId: '1' } },
      { campaignId: 'not one' },
      { name: ' ' }
    ])
      expect(campaignCopyOf({ ...copy, ...wrong })).toBeNull()
    expect(campaignCopyOf(null)).toBeNull()
  })

  it('reads what a site is asked to link, by every name of its GM', async () => {
    const { copy } = await linked()
    const gm = { ...copy.gm, accountId: 'k1' }
    expect(linkAskOf({ kithCampaignId: 'c1', name: 'Mine', gm })).toEqual({
      kithCampaignId: 'c1',
      name: 'Mine',
      gm,
      names: ['1', 'account:k1']
    })
    expect(linkAskOf({ kithCampaignId: 'c1', name: 'Mine' })).toBeNull()
    expect(linkAskOf({ kithCampaignId: 'c1', name: 'Mine', gm, siteCampaignId: 5 })).toBeNull()
  })

  it('is changed on Kith, which answers the next one', async () => {
    const { kith, copy } = await linked()
    const joined = await askKithChange(kith.binding, '3', copy.link, {
      change: 'join',
      invite: copy.invite ?? ''
    })
    if (!joined.ok || joined.copy === null) throw new Error('not joined')
    expect(joined.copy.players.map(({ discordId }) => discordId)).toEqual(['2', '3'])
    expect(joined.copy.number).toBeGreaterThan(copy.number)
    expect(await newestCopy(kith.binding, copy.link, copy.number)).toEqual(joined.copy)
    const next = joined.copy.players[0]
    if (next === undefined) throw new Error('nobody plays')
    const handed = await askKithChange(kith.binding, '1', copy.link, {
      change: 'hand-over',
      person: next.person
    })
    expect(handed.ok && handed.copy?.gm.discordId).toBe('2')
  })

  it('says why a change was not made', async () => {
    const { kith, copy } = await linked()
    const rename = (binding: KithBinding | undefined, link = copy.link, viewer = '1') =>
      askKithChange(binding, viewer, link, { change: 'rename', name: 'New' })
    expect(await rename(undefined)).toMatchObject({ ok: false, why: 'away' })
    expect(await rename(kith.binding, copy.link, '2')).toMatchObject({ ok: false, why: 'refused' })
    expect(await rename(kith.binding, 'other')).toMatchObject({ ok: false, why: 'gone' })
    expect(await newestCopy(kith.binding, 'other')).toBe('gone')
    const failing: KithBinding = { fetch: async () => new Response('{}', { status: 500 }) }
    expect(await rename(failing)).toMatchObject({ ok: false, why: 'unsure' })
    expect(await newestCopy(failing, copy.link)).toBeNull()
    kith.state.up = false
    expect(await rename(kith.binding)).toMatchObject({ ok: false, why: 'away' })
  })

  it('is gone once deleted, however often that is asked', async () => {
    const { kith, copy } = await linked()
    for (const _ of [1, 2])
      expect(await askKithChange(kith.binding, '1', copy.link, { change: 'delete' })).toEqual({
        ok: true,
        outcome: 'removed',
        copy: null
      })
  })
})
