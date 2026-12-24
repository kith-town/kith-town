import { shareToken } from '../src/backup/shares'
import { describe, expect, test } from 'bun:test'
import {
  backupFileName,
  backupFormat,
  createShares,
  ImportError,
  isShareToken,
  parseBackupText,
  sharesSql
} from '../src/backup'
import { seedAccounts, testDatabase } from '../src/d1/testing'

const files = backupFormat({
  site: 'lantern.example',
  kinds: ['characters', 'campaigns'],
  version: 1,
  now: () => new Date('2026-12-07T10:00:00Z')
})

describe('backup files', () => {
  test('a file names its site, kind and version', () => {
    expect(
      files.backupOf('characters', [{ id: 'a' }], 'https://lantern.example/c.schema.json')
    ).toEqual({
      format: 'lantern.example/characters',
      version: 1,
      exportedAt: '2026-12-07T10:00:00.000Z',
      schema: 'https://lantern.example/c.schema.json',
      characters: [{ id: 'a' }]
    })
  })

  test('reads its entries back, or a bare entry or array', () => {
    const file = JSON.parse(JSON.stringify(files.backupOf('characters', [{ id: 'a' }])))
    expect(files.entriesOf(file, 'characters')).toEqual([{ id: 'a' }])
    expect(files.entriesOf([{ id: 'b' }], 'characters')).toEqual([{ id: 'b' }])
    expect(files.entriesOf({ id: 'c' }, 'characters')).toEqual([{ id: 'c' }])
  })

  test('refuses the wrong kind, another site, a newer version and an empty file, in words', () => {
    const campaigns = files.backupOf('campaigns', [])
    expect(() => files.entriesOf(campaigns, 'characters')).toThrow(
      'This is a campaigns file, not characters.'
    )
    expect(() => files.entriesOf({ format: 'other.example/characters' }, 'characters')).toThrow(
      'not a lantern.example characters backup'
    )
    expect(() =>
      files.entriesOf(
        { format: 'lantern.example/characters', version: 2, characters: [] },
        'characters'
      )
    ).toThrow('newer version')
    expect(() => files.entriesOf({ format: 'lantern.example/characters' }, 'characters')).toThrow(
      'lists no characters'
    )
    expect(() => files.entriesOf(7, 'characters')).toThrow(ImportError)
  })

  test('a PDF or broken text is refused as an ImportError', () => {
    expect(() => parseBackupText('%PDF-1.7')).toThrow('This is a PDF')
    expect(() => parseBackupText('{')).toThrow(ImportError)
    expect(parseBackupText('[1]')).toEqual([1])
    expect(parseBackupText('\uFEFF{"a":1}')).toEqual({ a: 1 })
  })

  test('an entry with its own format field is an entry; a bad version is refused', () => {
    expect(files.entriesOf({ id: 'x', format: 'compact' }, 'characters')).toEqual([
      { id: 'x', format: 'compact' }
    ])
    expect(() =>
      files.entriesOf(
        { format: 'lantern.example/characters', version: '2', characters: [] },
        'characters'
      )
    ).toThrow('no version')
  })

  test('file names', () => {
    const at = new Date(2026, 11, 7, 23, 30)
    expect(backupFileName('Wrén the Bold!', at)).toBe('wren-the-bold-2026-12-07.json')
    expect(backupFileName('***', at)).toBe('export-2026-12-07.json')
  })
})

describe('share links', () => {
  function setup() {
    const db = testDatabase()
    db.sqlite.exec(sharesSql())
    seedAccounts(db, { accountId: 'acc', discordId: '1' })
    return { db, shares: createShares(db, {}, () => 5) }
  }

  test('tokens are 22 unguessable characters', () => {
    const token = shareToken()
    expect(isShareToken(token)).toBe(true)
    expect(token).not.toBe(shareToken())
    expect(isShareToken('short')).toBe(false)
  })

  test('one link per item, resolved to whose item it names, until stopped', async () => {
    const { shares } = setup()
    expect(await shares.linkOf('acc', 'sheet-1')).toBeNull()
    const token = await shares.share('acc', 'sheet-1')
    expect(await shares.share('acc', 'sheet-1')).toBe(token)
    expect(await shares.resolve(token)).toEqual({ accountId: 'acc', itemId: 'sheet-1' })
    await shares.stop('acc', 'sheet-1')
    expect(await shares.resolve(token)).toBeNull()
    expect(await shares.resolve('not a token')).toBeNull()
  })

  test("the owner's routes: read, make, stop; nothing is shared before it is saved", async () => {
    const { shares } = setup()
    const me = { accountId: 'acc' }
    const req = (method: string, origin = 'https://lantern.example') =>
      new Request('https://lantern.example/api/x/share', { method, headers: { origin } })
    const cross = await shares.handle(req('POST', 'https://evil.test'), me, 's', async () => true)
    expect(cross?.status).toBe(403)
    const unsaved = await shares.handle(req('POST'), me, 's', async () => false)
    expect(unsaved?.status).toBe(409)
    const made = (await (await shares.handle(req('POST'), me, 's', async () => true))?.json()) as {
      token: string
    }
    expect(isShareToken(made.token)).toBe(true)
    const read = await shares.handle(req('GET'), me, 's', async () => true)
    expect(await read?.json()).toEqual({ token: made.token })
    expect((await shares.handle(req('DELETE'), me, 's', async () => true))?.status).toBe(204)
    expect(await shares.handle(req('PUT'), me, 's', async () => true)).toBeNull()
  })

  test('a link to an item since deleted is dropped, not handed back', async () => {
    const { shares } = setup()
    const token = await shares.share('acc', 'gone')
    const req = new Request('https://lantern.example/s', {
      method: 'POST',
      headers: { origin: 'https://lantern.example' }
    })
    expect(
      (await shares.handle(req, { accountId: 'acc' }, 'gone', async () => false))?.status
    ).toBe(409)
    expect(await shares.resolve(token)).toBeNull()
  })

  test("a site's own table and column", async () => {
    const db = testDatabase()
    db.sqlite.exec(sharesSql({ table: 'character_shares', itemColumn: 'character_id' }))
    seedAccounts(db, { accountId: 'acc', discordId: '1' })
    const shares = createShares(db, { table: 'character_shares', itemColumn: 'character_id' })
    const token = await shares.share('acc', 'c1')
    expect(await shares.resolve(token)).toEqual({ accountId: 'acc', itemId: 'c1' })
    expect(() => createShares(db, { table: 'x; drop table accounts' })).toThrow('plain SQL name')
  })
})

describe('sharesSql', () => {
  test("references a site's own accounts table, and refuses one that is not a plain name", () => {
    expect(sharesSql({ accounts: 'sign_in_accounts' })).toContain(
      'references sign_in_accounts(account_id)'
    )
    expect(() => sharesSql({ accounts: 'accounts; drop table x' })).toThrow('not a plain SQL name')
  })
})
