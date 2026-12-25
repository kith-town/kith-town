import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { deleteUserData } from '../src/privacy/delete.ts'
import { exportUserData } from '../src/privacy/export.ts'
import type { PersonId } from '../src/people.ts'
import { resetSettings } from './reset-settings.ts'
import { makeGm } from './gm.ts'
import { as, caller, testEnv } from './helpers.ts'
import { withLinksBack } from '../src/wiki-words.ts'
import { addMember, addPerson } from './rows.ts'
import { pastAgenda } from '../src/hub/past-agenda.ts'
import { setWords } from './words-fixture.ts'

/** A campaign's wiki: everybody in it writes, and what its GM hides is never hinted at. */
const call = caller({ env: () => testEnv() })
const AT = '/api/v1/homes/umbra/wiki'
const [ADA, BRAM, ROWAN, MORGAN, ZED] = ['1001', '1002', '1003', '1004', '1009']

interface Row {
  slug: string
  title: string
  kind: string
  hidden: boolean
  oldTitles: string[]
  player: { name: string } | null
  noCharacter: boolean
}
interface View extends Row {
  id: string
  body: string
  gmNotes: string | null
  version: string
  notesVersion: string | null
  changedBy: { name: string } | null
  changedAt: number | null
  sheetUrl: string | null
  played: boolean
  mayWrite: boolean
  pictureUrl: string | null
  mentions: { in: string; title: string; quote?: string }[]
}
const blank = { kind: 'npc', summary: '', body: '', pictureUrl: null }

const read = async <T>(who: string, path = ''): Promise<T> => {
  const res = await call('GET', `${AT}${path}`, await as(who))
  expect(res.status).toBe(200)
  return res.json()
}
const everyPage = async (who: string, q = '') =>
  (await read<{ pages: Row[] }>(who, q && `?q=${encodeURIComponent(q)}`)).pages
/** Without those of players who have no character yet, which every campaign has. */
const list = async (who: string, q = '') =>
  (await everyPage(who, q)).filter(page => !page.noCharacter)
const titles = async (who: string, q = '') => (await list(who, q)).map(page => page.title)
const page = (who: string, slug: string) => read<View>(who, `/${slug}`)
const send = async (method: string, who: string, path: string, body: object) =>
  call(method, `${AT}${path}`, await as(who), body)
const add = async (who: string, words: object): Promise<string> => {
  const res = await send('POST', who, '', { ...blank, ...words })
  expect(res.status, await res.clone().text()).toBe(201)
  return ((await res.json()) as { slug: string }).slug
}
/** Saves over the page as they were just given it. */
const save = async (who: string, slug: string, words: object) => {
  const { title, kind, summary, body, pictureUrl, id, version, notesVersion } = {
    summary: '',
    ...(await page(who, slug))
  }
  return send('PUT', who, `/${slug}`, {
    ...{ title, kind, summary, body, pictureUrl, id, version },
    ...(notesVersion ? { notesVersion } : {}),
    ...words
  })
}

beforeEach(async () => {
  for (const table of ['suggestions', 'jobs', 'words', 'campaigns', 'sign_in_sessions', 'users'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  await resetSettings()
  await makeGm(env, ROWAN)
  await addPerson(ADA, 'Ada')
  await addPerson(BRAM, 'Bram')
  await addPerson(ROWAN, 'Rowan')
  await addPerson(MORGAN, 'Morgan')
  await addPerson(ZED, 'Zed')
  await db(env).insert(schema.campaigns).values({
    id: 'umbra',
    name: 'The Age of Umbra',
    kind: 'run',
    state: 'RUNNING',
    visibility: 'public'
  })
  await addMember('umbra', ADA)
  await addMember('umbra', BRAM)
  await addMember('umbra', MORGAN, { role: 'gm' })
})

describe('the wiki', () => {
  it('is for the people in the campaign, though anybody can see the campaign', async () => {
    const slug = await add(ADA, { title: 'Oda Marrow' })
    for (const who of [ZED, ROWAN]) {
      expect((await call('GET', AT, await as(who))).status).toBe(404)
      expect((await call('GET', `${AT}/${slug}`, await as(who))).status).toBe(404)
      expect((await send('POST', who, '', { ...blank, title: 'X' })).status).toBe(404)
    }
    expect((await call('GET', AT)).status).toBe(401)
  })

  it('leaves its circle’s owner a player where somebody else is the GM', async () => {
    await addMember('umbra', ROWAN)
    await add(MORGAN, { title: 'The traitor', hidden: true })
    expect(await titles(ROWAN)).toEqual([])
  })

  it('is written by everybody in it, and says who last did', async () => {
    const slug = await add(ADA, { title: ' Oda  Marrow ', body: 'Keeps the well.' })
    expect(slug).toBe('oda-marrow')
    expect((await save(BRAM, slug, { body: 'Keeps the well, and the ledger.' })).status).toBe(200)
    expect(await page(ADA, slug)).toMatchObject({
      title: 'Oda Marrow',
      body: 'Keeps the well, and the ledger.',
      changedBy: { name: 'Bram' }
    })
  })

  it('refuses a title another page has, and a kind only a GM can start', async () => {
    await add(ADA, { title: 'Oda Marrow' })
    expect((await send('POST', BRAM, '', { ...blank, title: 'oda marrow' })).status).toBe(409)
    expect(
      (await send('POST', BRAM, '', { ...blank, title: 'The Guild', kind: 'Factions' })).status
    ).toBe(400)
    await add(MORGAN, { title: 'The Guild', kind: 'Factions' })
    const other = await add(BRAM, { title: 'The Watch', kind: 'factions' })
    expect((await page(BRAM, other)).kind).toBe('Factions')
  })

  it('has an address for every title, though it holds only a mark or no Latin letter', async () => {
    const slugs: string[] = []
    for (const title of ['Règles de la maison', 'ガス', 'カス', 'Правила', 'Глава 1'])
      slugs.push(await add(ADA, { title }))
    expect(slugs).toEqual(['regles-de-la-maison', 'page', 'page-2', 'page-3', '1'])
    expect(await page(ADA, 'page-2')).toMatchObject({ title: 'カス' })
  })

  it('keeps only pictures uploaded to Kith.town', async () => {
    const outside = { ...blank, title: 'X', pictureUrl: 'https://example.com/x.png' }
    expect((await send('POST', ADA, '', outside)).status).toBe(400)
    const up = await call(
      'POST',
      '/api/v1/homes/umbra/wiki-pictures',
      await as(ADA),
      new Uint8Array([1, 2, 3]),
      { 'content-type': 'image/png' }
    )
    expect(up.status).toBe(201)
    const { url } = (await up.json()) as { url: string }
    const slug = await add(ADA, { title: 'X', pictureUrl: url })
    expect((await page(ADA, slug)).pictureUrl).toBe(url)
    // It could be a hidden page's: the campaign's record, which others read, doesn't say where it is.
    const { detail } = (await env.DB.prepare(
      "SELECT detail FROM audit_log WHERE action = 'page.media'"
    ).first<{ detail: string }>())!
    expect(JSON.parse(detail)).toEqual({ type: expect.any(String), bytes: expect.any(Number) })
    const sound = await call(
      'POST',
      '/api/v1/homes/umbra/wiki-pictures',
      await as(ADA),
      new Uint8Array([1]),
      { 'content-type': 'audio/mpeg' }
    )
    expect(sound.status).toBe(415)
  })

  it('never saves over a page somebody changed meanwhile', async () => {
    const slug = await add(ADA, { title: 'Oda', body: 'One.' })
    const { id, version } = await page(BRAM, slug)
    await save(ADA, slug, { body: 'Two.' })
    const late = await send('PUT', BRAM, `/${slug}`, {
      ...blank,
      title: 'Oda',
      body: 'Three.',
      id,
      version
    })
    expect(late.status).toBe(409)
    expect((await page(BRAM, slug)).body).toBe('Two.')
  })

  it('saves over the page a change was begun on, though a player’s has its address now', async () => {
    const slug = await add(MORGAN, { title: 'Oda', body: 'A spy.', hidden: true })
    const { id, version, notesVersion } = await page(MORGAN, slug)
    expect(await add(ADA, { title: 'Oda', body: 'Kind.' })).toBe(slug)
    const words = { ...blank, title: 'Oda', body: 'Two spies.', id, version, notesVersion }
    const saved = await send('PUT', MORGAN, `/${slug}`, words)
    expect(await saved.json()).toEqual({ slug: 'oda-2' })
    expect(await page(ADA, slug)).toMatchObject({ body: 'Kind.' })
    const now = await page(MORGAN, 'oda-2')
    expect(now).toMatchObject({ body: 'Two spies.', hidden: true })
    await send('DELETE', MORGAN, `/${slug}`, { id, version: now.version })
    expect(await list(MORGAN)).toMatchObject([{ slug, hidden: false }])
  })

  it('lets only its GM hide or delete', async () => {
    const slug = await add(ADA, { title: 'Oda' })
    expect((await send('PUT', ADA, `/${slug}/hidden`, { hidden: true })).status).toBe(403)
    const { id } = await page(ADA, slug)
    expect((await send('DELETE', ADA, `/${slug}`, { id, version: 'any' })).status).toBe(403)
    await save(ADA, slug, { hidden: true, gmNotes: 'Mine now' })
    expect(await page(MORGAN, slug)).toMatchObject({ hidden: false, gmNotes: '' })
    const { version } = await page(MORGAN, slug)
    expect((await send('DELETE', MORGAN, `/${slug}`, { id, version: 'old' })).status).toBe(409)
    expect((await send('DELETE', MORGAN, `/${slug}`, { id, version })).status).toBe(200)
    expect(await titles(ADA)).toEqual([])
  })
})

describe('what the GM hides', () => {
  it('is nowhere a player can look', async () => {
    const hidden = await add(MORGAN, {
      title: 'The Tollkeeper',
      body: 'Knows [[Oda]].',
      kind: 'Villains',
      hidden: true
    })
    const oda = await add(MORGAN, {
      title: 'Oda',
      body: 'Do not answer [[The Tollkeeper|him]]. She fears [[Nobody Yet|someone]].',
      gmNotes: 'Sold the key to [[The Tollkeeper]].'
    })
    expect(await titles(ADA)).toEqual(['Oda'])
    expect((await call('GET', `${AT}/${hidden}`, await as(ADA))).status).toBe(404)
    expect((await call('GET', `${AT}/${hidden}/history`, await as(ADA))).status).toBe(404)
    // A hidden page and one never written read the same.
    expect(await page(ADA, oda)).toMatchObject({
      body: 'Do not answer him. She fears someone.',
      gmNotes: null,
      notesVersion: null,
      mentions: []
    })
    for (const q of ['tollkeeper', 'key', 'villains']) expect(await titles(ADA, q)).toEqual([])
    expect(await titles(MORGAN, 'tollkeeper')).toEqual(['Oda', 'The Tollkeeper'])
    expect((await page(MORGAN, oda)).mentions).toMatchObject([
      { in: 'page', title: 'The Tollkeeper', hidden: true }
    ])
    const sent = await (await call('GET', `${AT}/${oda}`, await as(ADA))).text()
    expect(sent).not.toMatch(/tollkeeper|nobody yet|sold/i)
  })

  it('never refuses a player its name, and its GM is told', async () => {
    await add(MORGAN, { title: 'The Tollkeeper', body: 'The truth.', hidden: true })
    // The plain address, as if there were no other.
    expect(await add(ADA, { title: 'The Tollkeeper' })).toBe('the-tollkeeper')
    expect((await page(ADA, 'the-tollkeeper')).body).toBe('')
    const { namesakes } = await read<{ namesakes: unknown }>(MORGAN)
    expect(namesakes).toEqual([
      { title: 'The Tollkeeper', hidden: 'the-tollkeeper-2', shown: 'the-tollkeeper' }
    ])
    expect(await read(ADA)).toMatchObject({ namesakes: [] })
    expect((await page(MORGAN, 'the-tollkeeper-2')).body).toBe('The truth.')
    expect((await send('PUT', MORGAN, '/the-tollkeeper-2/hidden', { hidden: false })).status).toBe(
      409
    )
  })

  it('keeps the links a player was not told of, where they left the words alone', async () => {
    await add(MORGAN, { title: 'The Tollkeeper', hidden: true })
    const oda = await add(MORGAN, {
      title: 'Oda',
      body: 'She fears [[The Tollkeeper|him]].\nShe runs the well.'
    })
    await save(ADA, oda, { body: 'She fears him.\nShe runs the well, badly.' })
    expect((await page(MORGAN, oda)).body).toBe(
      'She fears [[The Tollkeeper|him]].\nShe runs the well, badly.'
    )
    await save(ADA, oda, { body: 'Some say she fears him.' })
    expect((await page(MORGAN, oda)).body).toBe('Some say she fears [[The Tollkeeper|him]].')
  })

  it('keeps such a link between two changes on its line, and not one whose words went', () => {
    const before = 'He met [[Mole|a]] and [[Spy|b man]] today, [[Boss|a]]s.'
    const back = (next: string) => withLinksBack(before, () => false, next)
    expect(back('Yes. He met a and b man today, as. ok')).toBe(
      'Yes. He met [[Mole|a]] and [[Spy|b man]] today, [[Boss|a]]s. ok'
    )
    expect(back('He met a and one b today, as!')).toBe(
      'He met [[Mole|a]] and one b today, [[Boss|a]]s!'
    )
  })

  it('is not a name players knew before the page was hidden', async () => {
    const slug = await add(ADA, { title: 'Bob' })
    const shop = await add(ADA, { title: 'The shop', body: 'Run by [[Bob|my brother]].' })
    await send('PUT', MORGAN, `/${slug}/hidden`, { hidden: true })
    expect((await page(ADA, shop)).body).toBe('Run by my brother.')
    expect(await page(MORGAN, slug)).toMatchObject({ oldTitles: [] })
    await save(MORGAN, slug, { title: 'Robert' })
    await send('PUT', MORGAN, `/${slug}/hidden`, { hidden: false })
    expect((await page(ADA, shop)).body).toBe('Run by [[Bob|my brother]].')
    expect(await page(ADA, slug)).toMatchObject({ title: 'Robert', oldTitles: ['Bob'] })
  })

  it('keeps its links in words given out before it was shown, and not one taken out since', async () => {
    const hidden = await add(MORGAN, { title: 'The Tollkeeper', hidden: true })
    await add(MORGAN, { title: 'The well' })
    const oda = await add(MORGAN, {
      title: 'Oda',
      body: 'She fears [[The Tollkeeper|him]].\nShe runs [[The well|a well]].'
    })
    const { body: given } = await page(ADA, oda)
    expect(given).toBe('She fears him.\nShe runs [[The well|a well]].')
    await send('PUT', MORGAN, `/${hidden}/hidden`, { hidden: false })
    const body = 'She fears him.\nShe runs a well.'
    expect((await save(ADA, oda, { body, given })).status).toBe(200)
    expect((await page(MORGAN, oda)).body).toBe(
      'She fears [[The Tollkeeper|him]].\nShe runs a well.'
    )
  })

  it('stays the GM’s after the page is shown: its history, and what it was called', async () => {
    const slug = await add(MORGAN, { title: 'The Traitor', body: 'He did it.', hidden: true })
    await add(MORGAN, { title: 'Oda', body: 'Married to [[The Traitor|her brother]].' })
    await save(MORGAN, slug, { title: 'Brother Finch', body: 'Kind to birds.' })
    await send('PUT', MORGAN, `/${slug}/hidden`, { hidden: false })
    expect(await page(ADA, slug)).toMatchObject({ title: 'Brother Finch', oldTitles: [] })
    expect((await page(ADA, 'oda')).body).toBe('Married to her brother.')
    const { edits } = await read<{ edits: { id: number }[] }>(ADA, `/${slug}/history`)
    expect(edits).toHaveLength(1)
    const all = await read<{ edits: { id: number }[] }>(MORGAN, `/${slug}/history`)
    expect(all.edits).toHaveLength(3)
    const first = all.edits.at(-1)!.id
    expect((await call('GET', `${AT}/${slug}/history/${first}`, await as(ADA))).status).toBe(404)
    expect(
      (
        await send('POST', ADA, `/${slug}/history/${first}`, {
          id: (await page(ADA, slug)).id,
          version: 'x'
        })
      ).status
    ).toBe(404)
  })

  it('tells nobody that the GM changed a note', async () => {
    const slug = await add(ADA, { title: 'Oda', body: 'One.' })
    const before = await page(ADA, slug)
    expect((await save(MORGAN, slug, { gmNotes: 'She lies.' })).status).toBe(200)
    expect(await page(ADA, slug)).toEqual(before)
    expect((await read<{ edits: unknown[] }>(ADA, `/${slug}/history`)).edits).toHaveLength(1)
    // Nor is a player's save refused for it, and it leaves the note be.
    const late = { ...blank, title: 'Oda', body: 'Two.', id: before.id, version: before.version }
    expect((await send('PUT', ADA, `/${slug}`, late)).status).toBe(200)
    expect((await page(MORGAN, slug)).gmNotes).toBe('She lies.')
    // Two at the notes at once: the second is told.
    const { version, notesVersion } = await page(MORGAN, slug)
    await save(MORGAN, slug, { gmNotes: 'She lies twice.' })
    const clash = { ...late, version, notesVersion, gmNotes: 'Other.' }
    expect((await send('PUT', MORGAN, `/${slug}`, clash)).status).toBe(409)
  })
})

describe('a character’s page', () => {
  const plays = async (who: string, name: string | null, sheetUrl: string | null = null) =>
    expect(
      (await call('PUT', '/api/v1/homes/umbra/character', await as(who), { name, sheetUrl })).status
    ).toBe(200)

  it('is there as soon as a player says who they play, and is theirs and the GM’s', async () => {
    await plays(ADA, 'Rook', 'https://example.com/rook')
    expect(await list(BRAM)).toMatchObject([
      { slug: 'rook', title: 'Rook', kind: 'character', player: { name: 'Ada' } }
    ])
    expect(await page(ADA, 'rook')).toMatchObject({
      sheetUrl: 'https://example.com/rook',
      played: true,
      mayWrite: true,
      changedBy: null,
      changedAt: null
    })
    expect((await page(BRAM, 'rook')).mayWrite).toBe(false)
    expect((await save(BRAM, 'rook', { body: 'Smells.' })).status).toBe(403)
    expect((await save(ADA, 'rook', { body: 'Drives.', title: 'Someone else' })).status).toBe(200)
    expect((await save(MORGAN, 'rook', { summary: 'A driver' })).status).toBe(200)
    expect(await page(BRAM, 'rook')).toMatchObject({ title: 'Rook', body: 'Drives.' })
    // It goes when they do.
    const { id, version } = await page(MORGAN, 'rook')
    expect((await send('DELETE', MORGAN, '/rook', { id, version })).status).toBe(409)
    expect((await send('PUT', MORGAN, '/rook/hidden', { hidden: true })).status).toBe(409)
  })

  it('takes the character’s new name, and links with the old one still find it', async () => {
    await plays(ADA, 'Rook', 'https://example.com/rook')
    await save(ADA, 'rook', { body: 'Drives.' })
    const oda = await add(BRAM, { title: 'Oda', body: 'Owed by [[Rook|the driver]].' })
    await plays(ADA, 'Rook the Lesser', 'https://example.com/rook')
    expect(await titles(BRAM)).toEqual(['Oda', 'Rook the Lesser'])
    expect(await page(BRAM, 'rook')).toMatchObject({
      oldTitles: ['Rook'],
      body: 'Drives.',
      mentions: [{ in: 'page', title: 'Oda' }]
    })
    expect((await page(BRAM, oda)).body).toBe('Owed by [[Rook|the driver]].')
  })

  it('stays when they play somebody else, or leave', async () => {
    await plays(ADA, 'Rook', 'https://example.com/rook')
    await save(ADA, 'rook', { body: 'Drives.' })
    await plays(ADA, 'Wren', 'https://example.com/wren')
    expect(await titles(BRAM)).toEqual(['Rook', 'Wren'])
    expect(await page(BRAM, 'rook')).toMatchObject({ played: false, sheetUrl: null })
    await call('POST', '/api/v1/campaigns/umbra/leave', await as(ADA), {})
    expect(await titles(BRAM)).toEqual(['Rook', 'Wren'])
  })

  it('has the player’s own name until they have a character, who takes it over', async () => {
    expect(await everyPage(BRAM)).toMatchObject([
      { title: 'Ada', kind: 'character', noCharacter: true, player: { name: 'Ada' } },
      { title: 'Bram', kind: 'character', noCharacter: true, player: { name: 'Bram' } }
    ])
    expect(await page(ADA, 'ada')).toMatchObject({ played: true, mayWrite: true, sheetUrl: null })
    const oda = await add(BRAM, { title: 'Oda', body: 'Owed by [[Ada]].' })
    await save(ADA, 'ada', { body: 'A driver, I think.' })
    await plays(ADA, 'Rook', 'https://example.com/rook')
    expect((await everyPage(BRAM)).map(one => one.title)).toEqual(['Bram', 'Oda', 'Rook'])
    expect(await page(BRAM, 'ada')).toMatchObject({
      title: 'Rook',
      noCharacter: false,
      body: 'A driver, I think.',
      mentions: [{ title: 'Oda' }]
    })
    expect((await page(BRAM, oda)).body).toBe('Owed by [[Ada]].')
    // Between characters, that page is still theirs.
    await plays(ADA, null)
    expect((await everyPage(BRAM)).map(one => one.title)).toEqual(['Bram', 'Oda', 'Rook'])
  })

  it('goes with a player who never had a character, unless somebody wrote on it', async () => {
    expect(await everyPage(MORGAN)).toHaveLength(2)
    await save(BRAM, 'bram', { body: 'Late, always.' })
    for (const who of [ADA, BRAM])
      await call('POST', '/api/v1/campaigns/umbra/leave', await as(who), {})
    expect((await everyPage(MORGAN)).map(one => one.title)).toEqual(['Bram'])
  })

  it('is the one written by hand before, where there is one', async () => {
    await save(BRAM, 'bram', { body: 'Late, always.' })
    for (const [who, name] of [
      [ADA, 'Rook'],
      [BRAM, 'Wren']
    ] as const) {
      await add(MORGAN, { title: name, kind: 'character', body: 'Drives.' })
      await plays(who, name)
    }
    // What was written on one of their own stays.
    expect(await everyPage(ADA)).toMatchObject([
      { title: 'Bram', noCharacter: false },
      { title: 'Rook', player: { name: 'Ada' } },
      { title: 'Wren', player: { name: 'Bram' } }
    ])
  })

  it('leaves links to a page somebody named the same leading there', async () => {
    const npc = await add(MORGAN, { title: 'Zed', body: 'Sells rope.' })
    const oda = await add(BRAM, { title: 'Oda', body: 'Owes [[Zed]].' })
    await addMember('umbra', ZED)
    expect(await everyPage(ZED)).toHaveLength(5)
    expect((await page(ZED, npc)).mentions).toMatchObject([{ title: 'Oda' }])
    expect((await page(ZED, 'zed-2')).mentions).toEqual([])
    expect(oda).toBe('oda')
  })

  it('says nothing of a hidden page of the same name', async () => {
    await add(MORGAN, { title: 'Rook', body: 'The real one.', hidden: true })
    await plays(ADA, 'Rook')
    expect(await list(ADA)).toMatchObject([{ slug: 'ada', title: 'Rook', kind: 'character' }])
    expect((await page(ADA, 'ada')).body).toBe('')
  })

  it('is made once, however many look at once', async () => {
    await plays(ADA, 'Rook')
    await plays(BRAM, 'Wren')
    await Promise.all([titles(ADA), titles(BRAM), titles(MORGAN)])
    expect(await titles(MORGAN)).toEqual(['Rook', 'Wren'])
  })

  it('is not made while the imported characters can’t be read', async () => {
    await setWords({})
    await env.DB.prepare('ALTER TABLE words RENAME TO words_away').run()
    try {
      await plays(ADA, 'Rook')
      expect(await titles(BRAM)).toEqual([])
    } finally {
      await env.DB.prepare('ALTER TABLE words_away RENAME TO words').run()
    }
    expect(await titles(BRAM)).toEqual(['Rook'])
  })
})

describe('its history', () => {
  it('has every save, and puts one back', async () => {
    const slug = await add(ADA, { title: 'Oda', body: 'One.' })
    await save(BRAM, slug, { body: 'Two.', title: 'Oda Marrow' })
    const { edits } = await read<{ edits: { id: number; by: { name: string } }[] }>(
      ADA,
      `/${slug}/history`
    )
    expect(edits.map(edit => edit.by.name)).toEqual(['Bram', 'Ada'])
    expect(await read(ADA, `/${slug}/history/${edits[1]!.id}`)).toMatchObject({ body: 'One.' })
    const { id, version } = await page(ADA, slug)
    const back = await send('POST', ADA, `/${slug}/history/${edits[1]!.id}`, { id, version })
    expect(back.status).toBe(200)
    expect(await page(ADA, slug)).toMatchObject({ title: 'Oda', body: 'One.' })
  })
})

describe('recaps', () => {
  const recap = async (who: string, body: string) =>
    call('POST', '/api/v1/sessions/s1/recap', await as(who), { body })
  interface Past {
    recaps: { id: number; body: string; byPlayer: boolean; mine: boolean }[]
    mayRecap: boolean
  }
  const past = async (who: string) => {
    const res = await call('GET', '/api/v1/homes/umbra', await as(who))
    return ((await res.json()) as { home: { past: Past[] } }).home.past[0]!
  }

  beforeEach(async () => {
    const startsAt = Math.floor(Date.now() / 1000) - 86_400
    await db(env)
      .insert(schema.sessions)
      .values({
        id: 's1',
        kind: 'campaign_session',
        campaignId: 'umbra',
        number: 1,
        startsAt,
        endsAt: startsAt + 3600,
        state: 'PLAYED'
      })
    await env.DB.prepare('UPDATE campaign_members SET joined_at = 0').run()
  })

  it('may be written by each player too, under the GM’s and on Kith.town alone', async () => {
    expect((await past(ADA)).mayRecap).toBe(true)
    expect((await recap(ADA, 'We ran.')).status).toBe(201)
    expect((await recap(ADA, 'We ran.')).status).toBe(201)
    expect((await recap(ADA, 'We ran twice.')).status).toBe(409)
    expect((await recap(ZED, 'I saw.')).status).toBe(404)
    // Nothing goes to Discord, and the GM is still asked for theirs.
    expect(await db(env).select().from(schema.jobs).all()).toEqual([])
    const inbox = await (await call('GET', '/api/v1/me/inbox', await as(MORGAN))).text()
    expect(inbox).toContain('recap:s1')
    const written = async () =>
      (await pastAgenda(testEnv(), MORGAN as PersonId, 0, 9e9, new Date())).rows.map(
        one => one.recap
      )
    expect(await written()).toEqual([false])
    expect((await recap(MORGAN, 'They ran.')).status).toBe(201)
    expect(await written()).toEqual([true])
    const { recaps, mayRecap } = await past(ADA)
    expect(mayRecap).toBe(false)
    expect(recaps.map(one => [one.body, one.byPlayer, one.mine])).toEqual([
      ['They ran.', false, false],
      ['We ran.', true, true]
    ])
    const id = recaps[1]!.id
    const change = async (who: string) =>
      call('PUT', `/api/v1/sessions/s1/recap/${id}`, await as(who), { body: 'We walked.' })
    expect((await change(BRAM)).status).toBe(404)
    expect((await change(ADA)).status).toBe(200)
    expect((await past(BRAM)).recaps[1]!.body).toBe('We walked.')
    // Marked away since, they still wrote it.
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: 's1', userId: ADA as PersonId, attended: 0, attendedSource: 'gm' })
    expect((await change(ADA)).status).toBe(200)
  })

  it('may be written once, though it is sent twice at the same time', async () => {
    const sent = await Promise.all([recap(ADA, 'We ran.'), recap(ADA, 'We ran twice.')])
    expect(sent.map(res => res.status).sort()).toEqual([201, 409])
    expect((await past(BRAM)).recaps).toHaveLength(1)
  })

  it('may not be written of a session before they joined, unless they were marked there', async () => {
    await env.DB.prepare('UPDATE campaign_members SET joined_at = unixepoch()').run()
    expect((await past(ADA)).mayRecap).toBe(false)
    expect((await recap(ADA, 'We ran.')).status).toBe(404)
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: 's1', userId: ADA as PersonId, attended: 1, attendedSource: 'gm' })
    expect((await past(ADA)).mayRecap).toBe(true)
    expect((await recap(ADA, 'We ran.')).status).toBe(201)
  })

  it('may not be written by somebody marked away', async () => {
    await db(env)
      .insert(schema.attendance)
      .values({ sessionId: 's1', userId: ADA as PersonId, attended: 0, attendedSource: 'gm' })
    expect((await past(ADA)).mayRecap).toBe(false)
    expect((await recap(ADA, 'We ran.')).status).toBe(404)
  })

  it('link to the wiki, which says where a page is mentioned', async () => {
    const oda = await add(ADA, { title: 'Oda Marrow' })
    await add(MORGAN, { title: 'The Tollkeeper', hidden: true })
    await recap(
      MORGAN,
      'We left. [[Oda Marrow|Oda]] let us fill up, but [[The Tollkeeper|he]] saw. Then rain.'
    )
    expect((await past(ADA)).recaps[0]!.body).toBe(
      'We left. [[Oda Marrow|Oda]] let us fill up, but he saw. Then rain.'
    )
    expect((await page(ADA, oda)).mentions).toEqual([
      {
        in: 'recap',
        sessionId: 's1',
        title: 'Session 1',
        quote: 'Oda let us fill up, but he saw.'
      }
    ])
    // Its circle's owner reads recaps, and has no wiki.
    expect((await past(ROWAN)).recaps[0]!.body).toBe(
      'We left. Oda let us fill up, but he saw. Then rain.'
    )
    // Nor does the session's own page name what is hidden, for them or for a player running the circle.
    const plan = async (who: string) => {
      const answer = await call('GET', '/api/v1/sessions/s1/plan', await as(who))
      expect(answer.status).toBe(200)
      return ((await answer.json()) as { logs: { body: string }[] }).logs[0]!.body
    }
    expect(await plan(ROWAN)).toBe('We left. Oda let us fill up, but he saw. Then rain.')
    await addMember('umbra', ROWAN)
    expect(await plan(ROWAN)).toBe(
      'We left. [[Oda Marrow|Oda]] let us fill up, but he saw. Then rain.'
    )
    expect(await plan(MORGAN)).toContain('[[The Tollkeeper|he]]')
  })
})

describe('somebody’s own data', () => {
  it('has what they saved without the GM’s part, and goes with them', async () => {
    await call('PUT', '/api/v1/homes/umbra/character', await as(ADA), {
      name: 'Rook',
      sheetUrl: null
    })
    await add(MORGAN, { title: 'The Tollkeeper', hidden: true })
    const oda = await add(MORGAN, {
      title: 'Oda',
      body: 'Fears [[The Tollkeeper|him]].',
      gmNotes: 'She lies.'
    })
    await save(ADA, oda, { summary: 'Of the well' })
    await save(ADA, 'rook', { body: 'Drives.' })
    const data = await exportUserData(testEnv(), ADA as PersonId, new Date())
    expect(data?.wikiSaves).toMatchObject([
      { title: 'Oda', body: 'Fears him.' },
      { title: 'Rook', body: 'Drives.' }
    ])
    expect(JSON.stringify(data?.wikiSaves)).not.toMatch(/tollkeeper|lies/i)
    expect((await deleteUserData(testEnv(), ADA as PersonId)).removed.wiki_pages).toBe(1)
    expect(await titles(BRAM)).toEqual(['Oda'])
    expect(await page(BRAM, oda)).toMatchObject({ summary: 'Of the well', changedBy: null })
  })
})

describe('the pictures of a character', () => {
  const upload = (key: string, by: string) =>
    testEnv().MEDIA!.put(key, 'x', { customMetadata: { campaign: 'umbra', by } })
  const there = async (key: string) => (await testEnv().MEDIA!.head(key)) !== null

  it('go with their player, but for one that is on another page or somebody else’s', async () => {
    await call('PUT', '/api/v1/homes/umbra/character', await as(ADA), {
      name: 'Rook',
      sheetUrl: null
    })
    const [first, last, shared, not] = ['a', 'b', 'c', 'd'].map(
      n => `${n.repeat(8)}-0000-4000-8000-000000000000.webp`
    ) as [string, string, string, string]
    // Uploaded before two accounts of theirs became one.
    await db(env)
      .insert(schema.personIds)
      .values({ oldId: 'ada-before', userId: ADA as PersonId })
    await upload(first, 'ada-before')
    for (const key of [last, shared]) await upload(key, ADA)
    await upload(not, BRAM)
    for (const key of [first, shared, not, last])
      expect((await save(ADA, 'rook', { pictureUrl: `/media/${key}` })).status).toBe(200)
    await add(BRAM, { title: 'The garage', pictureUrl: `/media/${shared}` })
    await deleteUserData(testEnv(), ADA as PersonId)
    expect(await Promise.all([first, last, shared, not].map(there))).toEqual([
      false,
      false,
      true,
      true
    ])
  })
})

describe('the pages a campaign had before', () => {
  it('are in its wiki, at the address they had', async () => {
    await setWords({
      pages: [
        {
          slug: 'where',
          data: {
            title: 'Where we play',
            game: 'umbra',
            content: [
              { _type: 'block', children: [{ text: 'The old ' }, { text: 'mill.' }] },
              { _type: 'block', children: [{ text: 'Ring twice.' }] }
            ]
          }
        },
        { slug: 'x', data: { title: 'Of no campaign', game: 'gone' } }
      ]
    })
    // One GMed by whoever runs its circle, and one, above, that isn't.
    await db(env).insert(schema.campaigns).values({
      id: 'lantern',
      name: 'The Lantern Road',
      kind: 'run',
      state: 'RUNNING',
      visibility: 'public'
    })
    await addMember('lantern', ROWAN, { role: 'gm' })
    await env.DB.prepare(
      `INSERT INTO pages (target_type, target_id, slug, title, body, visibility, updated_by) VALUES
       ('campaign', 'umbra', 'rules', 'House rules', 'Be *kind*.', 'public', ?1),
       ('campaign', 'umbra', 'plan', 'The plan', 'They lose.', 'organisers', ?1),
       ('campaign', 'lantern', 'plan', 'The plan', 'They win.', 'organisers', ?1),
       ('campaign', 'umbra', 'where', 'Hidden behind the other', '', 'members', ?1)`
    )
      .bind(MORGAN)
      .run()
    const { queries } = env.TEST_MIGRATIONS.find(m => m.name.startsWith('0080_'))!
    const copies = queries.filter(query => query.includes('INSERT'))
    expect(copies).toHaveLength(3)
    await env.DB.batch(copies.map(query => env.DB.prepare(query)))
    expect(await titles(ADA)).toEqual(['House rules', 'Where we play'])
    expect(await page(ADA, 'where')).toMatchObject({
      kind: 'lore',
      body: 'The old mill.\n\nRing twice.'
    })
    expect(await page(ADA, 'rules')).toMatchObject({
      body: 'Be *kind*.',
      changedBy: { name: 'Morgan' }
    })
    // What only its circle's owner could read isn't shown to another GM.
    expect(await titles(MORGAN)).toEqual(['House rules', 'Where we play'])
    const kept = await call('GET', '/api/v1/homes/lantern/wiki/plan', await as(ROWAN))
    expect(await kept.json()).toMatchObject({ hidden: true, body: 'They win.' })
    expect((await read<{ edits: unknown[] }>(ADA, '/rules/history')).edits).toHaveLength(1)
    await env.DB.prepare('DELETE FROM pages').run()
  })
})
