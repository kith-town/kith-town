import { describe, expect, it, spyOn } from 'bun:test'
import type { CampaignCopy, CampaignPerson } from '@kithtown/client'
import { fakeKith } from '@kithtown/client/testing'
import { accountIdOfPerson } from '../src/auth/store'
import { HAND_OFF_TIE_SQL, linkedDiscordSql, SIGN_IN_SQL } from '../src/d1'
import { testDatabase } from '../src/d1/testing'
import {
  accountForKith,
  accountsOfEach,
  accountsOfKith,
  kithKnows,
  personOnCopy
} from '../src/kith/accounts'
import { fromKith } from '../src/kith/entrypoint'
import { changeOnKith, checkKithCopies, type KeptCampaigns, linkOnKith } from '../src/kith/keep'
import { kithNames, kithNamesHere } from '../src/kith/names'

const HAND_OFF = { trusts: 'kith', centralNames: true }
const people = () => testDatabase({ sql: [SIGN_IN_SQL, HAND_OFF_TIE_SQL] })

const GM = '100000000000000001'
const PLAYER = '200000000000000002'
const newKith = () => fakeKith({ gm: GM, players: [PLAYER] })

/** A site with one campaign, `row1`, that its address calls `g1`: kept in memory, as little as a site can. */
function site({ gm = GM, name = 'Mine' } = {}) {
  const here = {
    name,
    linked: null as string | null,
    picked: null as string | null,
    copy: null as CampaignCopy | null,
    waiting: null as string | null,
    deleted: false,
    amiss: [] as string[]
  }
  const kept: KeptCampaigns = {
    sql: people(),
    all: async () => (here.linked === null ? [] : ['row1']),
    linkOf: async () => here.linked,
    held: async () =>
      here.copy && { link: here.copy.link, number: here.copy.number, copy: here.copy },
    take: async copy => {
      if (here.deleted) return { gone: true }
      here.copy = copy
      here.linked = copy.campaignId
      here.name = copy.name
      return { number: copy.number }
    },
    settle: async () => ({ changed: here.amiss.splice(0) }),
    letGo: async () => {
      here.copy = null
      here.linked = null
    },
    toLink: async () =>
      here.deleted
        ? null
        : {
            siteCampaignId: 'g1',
            name: here.name,
            gm,
            linked: here.linked,
            picked: here.picked,
            site: {
              url: 'https://site.example/campaigns/g1/',
              takes: 5,
              players: [{ person: PLAYER }]
            }
          },
    waits: async (_, campaignId) => {
      here.waiting = campaignId
      return !here.deleted
    },
    dropPick: async () => {
      here.picked = null
    }
  }
  return { here, kept }
}

const quiet = async <T>(work: () => Promise<T>): Promise<{ answer: T; errors: string[] }> => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {})
  const error = spyOn(console, 'error').mockImplementation(() => {})
  try {
    const answer = await work()
    return { answer, errors: error.mock.calls.map(([said]) => String((said as Error).message)) }
  } finally {
    warn.mockRestore()
    error.mockRestore()
  }
}

describe('linkOnKith', () => {
  it('links a campaign and keeps its first copy, once', async () => {
    const kith = newKith()
    const { here, kept } = site()
    expect(await linkOnKith(kith.binding, kept, 'row1')).toBe('linked')
    expect(here.copy).toMatchObject({ siteCampaignId: 'g1', name: 'Mine' })
    expect(await linkOnKith(kith.binding, kept, 'row1')).toBe('linked')
    expect(kith.state.asked).toHaveLength(1)
  })

  it('leaves alone one that is not to be linked, or whose GM Kith can’t name', async () => {
    const kith = newKith()
    const gone = site()
    gone.here.deleted = true
    expect(await linkOnKith(kith.binding, gone.kept, 'row1')).toBe('alone')
    expect(await linkOnKith(kith.binding, site({ gm: 'account:own' }).kept, 'row1')).toBe('alone')
    expect(kith.state.asks).toEqual([])
  })

  it('links the pick, and lets go of one Kith won’t link', async () => {
    const kith = newKith()
    const picked = site()
    expect(await linkOnKith(kith.binding, picked.kept, 'row1', { pick: 'c1' })).toBe('linked')
    expect(picked.here.name).toBe('The Hollow Crown')

    const taken = newKith()
    taken.state.free = false
    const { here, kept } = site()
    here.picked = 'c1'
    const { answer } = await quiet(() => linkOnKith(taken.binding, kept, 'row1', { retry: null }))
    expect(answer).toBe('linked')
    expect(here).toMatchObject({ picked: null, name: 'Mine' })
  })

  it('asks once more, then says Kith is away', async () => {
    const kith = newKith()
    kith.state.up = false
    const { kept } = site()
    const asked = () => linkOnKith(kith.binding, kept, 'row1', { retry: 1 })
    expect(await quiet(asked)).toMatchObject({
      answer: 'away',
      errors: ['Network connection lost.']
    })
    expect(kith.state.asks).toHaveLength(2)
    expect(await linkOnKith(undefined, kept, 'row1')).toBe('away')
  })

  it('renames on Kith what was renamed here meanwhile', async () => {
    const kith = newKith()
    const { here, kept } = site()
    const { toLink } = kept
    let reads = 0
    const slow = {
      ...kept,
      toLink: async (id: string) => {
        if (reads++ === 1) here.name = 'Typed since'
        return toLink(id)
      }
    }
    expect(await linkOnKith(kith.binding, slow, 'row1')).toBe('linked')
    expect(kith.state.copy?.name).toBe('Typed since')
    expect(here.name).toBe('Typed since')
  })

  it('takes one off Kith that was deleted here meanwhile', async () => {
    const kith = newKith()
    const { here, kept } = site()
    const late = {
      ...kept,
      take: async (copy: CampaignCopy) => {
        here.deleted = true
        return kept.take(copy)
      }
    }
    expect(await linkOnKith(kith.binding, late, 'row1')).toBe('alone')
    expect(kith.state.changes).toEqual([{ viewer: GM, body: { change: 'delete' } }])
  })
})

describe('a campaign changed here as it is linked', () => {
  /** Kith whose first answer to `path` is lost, though it did what was asked. */
  const lostOnce = (kith: ReturnType<typeof newKith>, path: string) => {
    let lost = false
    return {
      fetch: async (request: Request) => {
        const answer = await kith.binding.fetch(request)
        if (lost || !request.url.endsWith(path)) return answer
        lost = true
        throw new TypeError('Network connection lost.')
      }
    }
  }

  it('keeps a name typed after an ask whose answer was lost', async () => {
    const kith = newKith()
    const { here, kept } = site()
    const lost = lostOnce(kith, '/site-campaigns')
    const linking = quiet(() => linkOnKith(lost, kept, 'row1', { retry: 20 }))
    await new Promise(resolve => setTimeout(resolve, 5))
    here.name = 'New'
    expect((await linking).answer).toBe('linked')
    expect(kith.state.copy?.name).toBe('New')
    expect(here.name).toBe('New')
  })

  it('keeps a name typed back while Kith answers for the one between', async () => {
    const kith = newKith()
    const { here, kept } = site()
    const first = here.name
    let asked = 0
    const flaky = {
      fetch: (request: Request) => {
        if (!request.url.endsWith('/site-campaigns')) return kith.binding.fetch(request)
        asked++
        here.name = asked === 1 ? 'Between' : first
        if (asked === 1) throw new TypeError('Network connection lost.')
        return kith.binding.fetch(request)
      }
    }
    expect((await quiet(() => linkOnKith(flaky, kept, 'row1', { retry: 1 }))).answer).toBe('linked')
    expect(here.name).toBe(first)
    expect(kith.state.copy?.name).toBe(first)
  })

  it('says so when Kith won’t take the name typed meanwhile', async () => {
    const kith = newKith()
    const { here, kept } = site()
    const typed = {
      ...kept,
      take: (copy: CampaignCopy) => {
        kith.state.up = false
        return kept.take(copy)
      },
      toLink: async (id: string) => {
        const now = await kept.toLink(id)
        here.name = 'New'
        return now
      }
    }
    const { answer, errors } = await quiet(() => linkOnKith(kith.binding, typed, 'row1'))
    expect(answer).toBe('linked')
    expect(errors).toEqual(['A name typed as a campaign was linked is lost'])
  })

  it('takes nothing off Kith that only changed hands here', async () => {
    const kith = newKith()
    const { kept } = site()
    const handed = { ...kept, take: async () => ({ gone: true }) as const }
    const { answer } = await quiet(() => linkOnKith(kith.binding, handed, 'row1', { retry: 1 }))
    expect(answer).toBe('away')
    expect(kith.state.changes).toEqual([])
  })

  it('keeps a link made anew while a change asked by the last one was refused', async () => {
    const kith = newKith()
    const { here, kept } = site()
    await linkOnKith(kith.binding, kept, 'row1')
    const first = here.copy
    kith.state.copy = null
    const asked = await changeOnKith(kith.binding, kept, { id: 'row1', viewer: GM }, () => {
      if (first) here.copy = { ...first, link: 'another', number: first.number + 1 }
      return { change: 'rename', name: 'New' }
    })
    expect(asked).toMatchObject({ why: 'gone' })
    expect(here.copy?.link).toBe('another')
  })
})

describe('changeOnKith', () => {
  const rename = () => ({ change: 'rename', name: 'New' }) as const
  const ask = { id: 'row1', viewer: GM }

  it('changes a linked campaign on Kith first, and here by its copy', async () => {
    const kith = newKith()
    const { here, kept } = site()
    await linkOnKith(kith.binding, kept, 'row1')
    expect(await changeOnKith(kith.binding, kept, ask, rename)).toBe('done')
    expect(here.name).toBe('New')
  })

  it('leaves to the site what Kith does not keep, or no copy can have', async () => {
    const kith = newKith()
    const { kept } = site()
    expect(await changeOnKith(kith.binding, kept, ask, rename)).toBe('alone')
    await linkOnKith(kith.binding, kept, 'row1')
    expect(await changeOnKith(kith.binding, kept, ask, () => null)).toBe('alone')
    const own = { id: 'row1', viewer: 'account:own' }
    expect(await changeOnKith(kith.binding, kept, own, rename)).toBe('alone')
    expect(kith.state.changes).toEqual([])
  })

  it('changes nothing while Kith is away or says no', async () => {
    const kith = newKith()
    const { here, kept } = site()
    await linkOnKith(kith.binding, kept, 'row1')
    const theirs = await changeOnKith(kith.binding, kept, { id: 'row1', viewer: PLAYER }, rename)
    expect(theirs).toMatchObject({ why: 'refused', status: 409 })
    kith.state.up = false
    expect(await changeOnKith(kith.binding, kept, ask, rename)).toMatchObject({
      why: 'away',
      status: 503
    })
    expect(here.name).toBe('Mine')
  })

  it('lets go of one no longer linked, which can still be deleted', async () => {
    const kith = newKith()
    const { here, kept } = site()
    await linkOnKith(kith.binding, kept, 'row1')
    kith.state.copy = null
    expect(await changeOnKith(kith.binding, kept, ask, rename)).toMatchObject({ why: 'gone' })
    expect(here.linked).toBeNull()

    const again = newKith()
    const other = site()
    await linkOnKith(again.binding, other.kept, 'row1')
    again.state.copy = null
    const remove = () => ({ change: 'delete' }) as const
    expect(await changeOnKith(again.binding, other.kept, ask, remove)).toBe('done')
  })

  it('leaves the name of one Kith has under another GM', async () => {
    const kith = fakeKith({ gm: '900000000000000009', players: [GM] })
    kith.state.free = false
    const { here, kept } = site()
    here.linked = 'c1'
    const { answer } = await quiet(() =>
      changeOnKith(kith.binding, kept, { ...ask, gms: true }, rename)
    )
    expect(answer).toMatchObject({ why: 'theirs' })

    // Theirs there too, and only not linked: never said to be somebody else's.
    const own = newKith()
    own.state.free = false
    const mine = site()
    mine.here.linked = 'c1'
    const unlinked = await quiet(() =>
      changeOnKith(own.binding, mine.kept, { ...ask, gms: true }, rename)
    )
    expect(unlinked.answer).toMatchObject({ why: 'refused' })
  })
})

describe('checkKithCopies', () => {
  it('finds nothing where every copy came', async () => {
    const kith = newKith()
    const { kept } = site()
    await linkOnKith(kith.binding, kept, 'row1')
    expect(await checkKithCopies(kith.binding, kept)).toBe(0)
    expect(await checkKithCopies(undefined, kept)).toBe(0)
  })

  it('puts right what differs, and says so', async () => {
    const kith = newKith()
    const { here, kept } = site()
    await linkOnKith(kith.binding, kept, 'row1')
    const first = here.copy
    if (first === null) throw new Error('no copy')
    kith.state.copy = { ...first, name: 'Missed', number: first.number + 1 }
    here.amiss.push('name')
    expect(await quiet(() => checkKithCopies(kith.binding, kept))).toEqual({
      answer: 2,
      errors: ['A campaign here was not as its copy', 'A copy from Kith.town was missed']
    })
    expect(here.name).toBe('Missed')
    kith.state.copy = null
    expect((await quiet(() => checkKithCopies(kith.binding, kept))).answer).toBe(1)
    expect(here.linked).toBeNull()
  })

  it('never throws', async () => {
    const { kept } = site()
    const broken = { ...kept, all: () => Promise.reject(new Error('no database')) }
    expect(await quiet(() => checkKithCopies(newKith().binding, broken))).toEqual({
      answer: 0,
      errors: ['no database']
    })
  })
})

describe('whose account somebody Kith names is', () => {
  const rook = (more: Partial<CampaignPerson> = {}): CampaignPerson => ({
    person: 'p1',
    name: ' Rook ',
    avatarUrl: null,
    ...more
  })

  it('finds every account of theirs, the one tied to Kith first', async () => {
    const sql = people()
    sql.sqlite.exec(`insert into accounts (account_id, discord_id, central_id, created_at, updated_at) values
      ('discord', '123', null, 0, 0), ('tied', null, 'kith:k1', 0, 0)`)
    const who = rook({ accountId: 'k1', discordId: '123' })
    expect(await accountsOfKith(sql, who, HAND_OFF)).toEqual(['tied', 'discord'])
    expect(await accountsOfKith(sql, rook({ accountId: 'k2' }), HAND_OFF)).toEqual([])
    const copy = {
      players: [rook({ person: 'p9', discordId: '9' }), who]
    } as unknown as CampaignCopy
    expect(await personOnCopy(sql, copy, 'discord', HAND_OFF)).toBe('p1')
    expect(await personOnCopy(sql, copy, 'p9', HAND_OFF)).toBe('p9')
    expect(await personOnCopy(sql, copy, 'other', HAND_OFF)).toBeNull()
  })

  it('makes one, with a name and only an avatar of theirs on Discord', async () => {
    const sql = people()
    const theirs = 'https://cdn.discordapp.com/avatars/123/a.png'
    const made = await accountForKith(
      sql,
      rook({ discordId: '123', avatarUrl: theirs }),
      HAND_OFF,
      5
    )
    expect(made.person).toBe('123')
    expect(await sql.first('select name, avatar_url as url from accounts')).toEqual({
      name: 'Rook',
      url: theirs
    })
    const again = rook({ discordId: '123', avatarUrl: 'https://elsewhere.example/a.png' })
    expect(await accountForKith(sql, again, HAND_OFF)).toEqual(made)
    await accountForKith(sql, rook({ discordId: '456', avatarUrl: theirs }), HAND_OFF)
    expect(
      await sql.first("select avatar_url as url from accounts where discord_id = '456'")
    ).toEqual({ url: null })
    expect(accountForKith(sql, rook(), HAND_OFF)).rejects.toThrow('Not a Kith.town account')
  })

  it('goes by a Discord username only where the site’s sign-in does', async () => {
    const sql = people()
    sql.sqlite.exec(`insert into accounts (account_id, discord_id, created_at, updated_at)
      values ('ahead', 'pending:rook', 0, 0)`)
    const who = rook({ discordId: '100000000000000001', username: 'rook' })
    expect(await accountsOfKith(sql, who, HAND_OFF)).toEqual([])
    expect(await accountsOfKith(sql, who, { ...HAND_OFF, claimWaiting: true })).toEqual(['ahead'])
  })

  it('finds several people in one read, as sign-in finds each', async () => {
    for (const attached of [true, false]) {
      const sql = testDatabase({
        sql: [SIGN_IN_SQL, HAND_OFF_TIE_SQL, ...(attached ? [linkedDiscordSql()] : [])]
      })
      const add = (id: string, discord: string | null, central: string | null = null) =>
        sql.run(
          `insert into accounts (account_id, discord_id, central_id, created_at, updated_at)
           values (?, ?, ?, 0, 0)`,
          id,
          discord,
          central
        )
      await add('by-discord', '1')
      await add('by-tie', null, 'kith:k1')
      await add('both', '2', 'kith:k2')
      await add('own', null)
      await add('k3', '3')
      await add('ahead', 'pending:rook')
      await add('elsewhere', null, 'other:k1')
      if (attached) {
        await add('born-here', null, 'kith:k4')
        await sql.run("update accounts set linked_discord_id = '1' where account_id = 'born-here'")
      }
      const naming = { ...HAND_OFF, claimWaiting: true }
      const discords = [undefined, '1', '2', '3', '9']
      const asked = discords.flatMap(discordId =>
        [undefined, 'k1', 'k2', 'k3', 'k4', 'own', 'nobody'].flatMap(accountId =>
          discords.flatMap(attachedDiscord =>
            [undefined, 'rook'].map(username => ({
              ...(discordId && { discordId }),
              ...(accountId && { accountId }),
              ...(attachedDiscord && { attachedDiscord }),
              ...(username && { username })
            }))
          )
        )
      )
      const one = async (who: (typeof asked)[number]) => {
        const names = await kithNamesHere(sql, kithNames(who))
        const found = []
        for (const tried of names.length === 0 ? [] : [names, ...names])
          found.push(
            await accountIdOfPerson(sql, tried, naming, undefined, undefined, who.username)
          )
        return [...new Set(found.filter(id => id !== null))]
      }
      const each = await Promise.all(asked.map(one))
      let reads = 0
      const counted = {
        ...sql,
        all: (query: string, ...values: (string | number | null)[]) => {
          reads++
          return sql.all(query, ...values)
        }
      } as typeof sql
      expect(await accountsOfEach(counted, asked, naming)).toEqual(each)
      // Once more where the site has no column for an attached Discord.
      expect(reads).toBe(attached ? 1 : 2)
    }
  })

  it('knows whom Kith can name', async () => {
    const sql = people()
    sql.sqlite.exec(`insert into accounts (account_id, discord_id, central_id, created_at, updated_at) values
      ('own', null, null, 0, 0), ('tied', null, 'kith:k1', 0, 0)`)
    expect(await kithKnows(sql, '100000000000000001')).toBe(true)
    expect(await kithKnows(sql, 'account:k1')).toBe(true)
    expect(await kithKnows(sql, 'account:own')).toBe(false)
    expect(await kithKnows(sql, 'test:abc')).toBe(false)
  })
})

describe('fromKith', () => {
  it('takes a call from Kith’s binding only', () => {
    expect(() => fromKith({ caller: 'kith' })).not.toThrow()
    expect(() => fromKith({ caller: 'preview' })).toThrow('not_kith')
    expect(() => fromKith(undefined)).toThrow('not_kith')
  })
})
