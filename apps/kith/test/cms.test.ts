import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { published, resetCmsCache } from '../src/cms/client.ts'
import {
  charactersFor,
  cmsGames,
  linksForGame,
  mediaUrl,
  pagesForGame,
  plainText
} from '../src/cms/content.ts'
import { createApp } from '../src/http/app.ts'
import type { Env } from '../src/env.ts'
import { setWords } from './words-fixture.ts'

/**
 * The site's words, read from D1's `words` table (src/cms/client.ts), and its
 * media, served from the `MEDIA` R2 bucket. Each entry keeps the shape EmDash
 * gave it before EmDash was retired.
 */
const e = env as Env

beforeEach(async () => {
  await setWords(null)
  for (const key of ['01KEPT.png', '01R2.png', '01ABC.png']) await e.MEDIA!.delete(key)
})

describe('reading the words', () => {
  it('reads an empty collection as empty', async () => {
    expect(await published(e, 'games')).toEqual([])
  })

  it('keeps a collection in its own order, and reads it again once the cache is reset', async () => {
    await setWords({
      games: [
        { slug: 'zeta', data: { title: 'Zeta' } },
        { slug: 'alpha', data: { title: 'Alpha' } }
      ]
    })
    expect((await cmsGames(e)).map(g => g.slug)).toEqual(['zeta', 'alpha'])
    await setWords({ games: [{ slug: 'alpha', data: { title: 'Alpha' } }] })
    expect((await cmsGames(e)).map(g => g.slug)).toEqual(['alpha'])
    resetCmsCache()
  })

  it("never leaves another request waiting on a read that its own request didn't finish", async () => {
    const never = () => new Promise<never>(() => undefined)
    const stuck = { prepare: () => ({ bind: () => ({ all: never, raw: never }) }) }
    void published({ ...e, DB: stuck as unknown as D1Database }, 'games')
    expect(await published(e, 'games')).toEqual([])
  })

  it("plays a game's sound from a link, such as a SoundCloud track, when no file is uploaded", async () => {
    const track = 'https://soundcloud.com/someone/a-track#t=0:09'
    await setWords({
      games: [
        { slug: 'linked', data: { title: 'Linked', sound_link: track } },
        {
          slug: 'both',
          data: {
            title: 'Both',
            sound_link: track,
            sound: { id: 'x', src: '/_emdash/api/media/file/01ABC.mp3' }
          }
        },
        {
          slug: 'insecure',
          data: { title: 'Insecure', sound_link: 'http://soundcloud.com/someone/a-track' }
        }
      ]
    })
    expect((await cmsGames(e)).map(g => g.soundUrl)).toEqual([track, '/media/01ABC.mp3', undefined])
  })

  it("drops a game whose slug can't be a Kith id", async () => {
    await setWords({ games: [{ slug: 'Bad Slug!', data: { title: 'Bad' } }] })
    expect(await cmsGames(e)).toEqual([])
  })

  it('matches characters to players by Discord username, in any case, with or without the @, or by user id', async () => {
    await setWords({
      characters: [
        {
          slug: 'c1',
          data: {
            name: 'Vess',
            game: 'hollowmere',
            player: '@Jrvs',
            sheet: 'https://example.com/vess'
          }
        },
        { slug: 'c2', data: { name: 'Other', game: 'elsewhere', player: 'jrvs' } },
        {
          slug: 'c3',
          data: {
            name: 'Bad link',
            game: 'hollowmere',
            player: 'kay',
            sheet: 'javascript:alert(1)'
          }
        },
        { slug: 'c4', data: { name: 'By id', game: 'hollowmere', player: '1234567890' } }
      ]
    })
    const chars = await charactersFor(e, 'hollowmere')
    expect(chars.get('jrvs')).toEqual({
      name: 'Vess',
      game: 'hollowmere',
      player: 'jrvs',
      sheetUrl: 'https://example.com/vess'
    })
    expect(chars.get('kay')?.sheetUrl).toBeUndefined()
    expect(chars.get('1234567890')?.name).toBe('By id')
    expect(chars.size).toBe(3)
  })

  it("orders a game's pages and links, and reads an unknown visibility as members", async () => {
    await setWords({
      pages: [
        { slug: 'two', data: { title: 'Two', game: 'g', order: 2, visibility: 'everyone' } },
        { slug: 'one', data: { title: 'One', game: 'g', order: 1, visibility: 'public' } }
      ],
      links: [
        { slug: 'l', data: { label: 'VTT', url: 'https://vtt.example', game: 'g', kind: 'vtt' } },
        { slug: 'm', data: { label: 'Bad', url: 'ftp://x', game: 'g' } }
      ]
    })
    expect((await pagesForGame(e, 'g')).map(p => [p.slug, p.visibility])).toEqual([
      ['one', 'public'],
      ['two', 'members']
    ])
    expect((await linksForGame(e, 'g')).map(l => l.label)).toEqual(['VTT'])
  })

  it("serves uploaded media from Kith's own origin", () => {
    expect(mediaUrl({ id: 'x', src: '/_emdash/api/media/file/01ABC.png' })).toBe('/media/01ABC.png')
    expect(mediaUrl({ id: 'x', meta: { storageKey: '01DEF.mp3' } })).toBe('/media/01DEF.mp3')
    // The shape EmDash wrote: two ULIDs and the extension.
    expect(mediaUrl({ id: 'x', src: '/_emdash/api/media/file/01M81KC774.01M81KC7RE.png' })).toBe(
      '/media/01M81KC774.01M81KC7RE.png'
    )
    expect(mediaUrl({ id: 'x', meta: { storageKey: 'a..png' } })).toBeUndefined()
    expect(mediaUrl({ id: 'x', src: '/_emdash/api/media/file/uploads/abc.png' })).toBeUndefined()
    expect(mediaUrl({ id: 'x', src: 'https://cdn.example/x.png' })).toBe(
      'https://cdn.example/x.png'
    )
    expect(mediaUrl('http://insecure.example/x.png')).toBeUndefined()
    expect(mediaUrl(undefined)).toBeUndefined()
  })

  it('turns Portable Text into plain text', () => {
    expect(
      plainText([
        { children: [{ text: 'Hello ' }, { text: 'there' }] },
        { children: [{ text: 'Bye' }] }
      ])
    ).toBe('Hello there\n\nBye')
  })
})

describe('media at /media/:key', () => {
  const app = createApp()

  it('serves a file from R2, cached for good, and refuses a key that is not one segment', async () => {
    await e.MEDIA!.put('01ABC.png', 'a picture', { httpMetadata: { contentType: 'image/png' } })
    const res = await app.fetch(new Request('https://kith.town/media/01ABC.png'), e)
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('a picture')
    expect(res.headers.get('Cache-Control')).toContain('immutable')
    expect(
      (await app.fetch(new Request('https://kith.town/media/..%2f..%2fadmin'), e)).status
    ).toBe(404)
    expect((await app.fetch(new Request('https://kith.town/media/01NONE.png'), e)).status).toBe(404)
  })

  it('answers a Range request with the part, and an impossible one with the whole file', async () => {
    await e.MEDIA!.put('01R2.png', 'from r2', { httpMetadata: { contentType: 'image/png' } })
    const part = await app.fetch(
      new Request('https://kith.test/media/01R2.png', { headers: { Range: 'bytes=0-3' } }),
      e
    )
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe('bytes 0-3/7')
    expect(await part.text()).toBe('from')
    const past = await app.fetch(
      new Request('https://kith.test/media/01R2.png', { headers: { Range: 'bytes=100-200' } }),
      e
    )
    expect(past.status).toBe(200)
    expect(await past.text()).toBe('from r2')
  })

  it("names a file's type by its extension when R2 has none", async () => {
    await e.MEDIA!.put('01KEPT.png', 'bare')
    const res = await app.fetch(new Request('https://kith.test/media/01KEPT.png'), e)
    expect(res.headers.get('content-type')).toBe('image/png')
  })
})
