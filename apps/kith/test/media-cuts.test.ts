import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import migration from '../drizzle/0091_cut_old_covers.sql?raw'
import { bakeCuts, bakeMissingCuts, cutsImage } from '../src/cms/media-cuts.ts'

const MEDIA = (env as unknown as { MEDIA: R2Bucket }).MEDIA

/** A stand-in for Cloudflare Images that records what it was asked. */
function images(asked: unknown[]) {
  const image = {
    draw: (_over: unknown, at: unknown) => (asked.push(at), image),
    output: async (o: unknown) => (asked.push(o), { response: () => new Response('cut') })
  }
  return {
    input: () => ({ transform: (t: unknown) => (asked.push(t), image) })
  }
}

describe('cuts of an upload', () => {
  it('are made once, at upload, and kept beside it in the bucket', async () => {
    const asked: unknown[] = []
    const e = { ...env, IMAGES: images(asked) } as unknown as Parameters<typeof bakeCuts>[0]
    await bakeCuts(e, '01UP.png', new Uint8Array([1]).buffer)
    for (const name of ['card', 'app-icon/180', 'app-icon/192', 'app-icon/512']) {
      expect(await (await MEDIA.get(`cut/01UP.png/${name}`))?.text()).toBe('cut')
    }
    expect(asked).toContainEqual({ width: 1200, height: 630, fit: 'cover', gravity: 'auto' })
    expect(asked).toContainEqual({ format: 'image/jpeg', quality: 85 })
    expect(asked).toContainEqual({ width: 512, height: 512, fit: 'cover', gravity: 'auto' })
    expect(asked).toContainEqual({ top: 0, left: 0 })
  })

  it('are skipped without Images, and never for a sound', async () => {
    const { IMAGES: _images, ...rest } = env as typeof env & { IMAGES?: unknown }
    await bakeCuts(
      rest as unknown as Parameters<typeof bakeCuts>[0],
      '01NO.png',
      new ArrayBuffer(1)
    )
    expect(await MEDIA.get('cut/01NO.png/card')).toBeNull()
    expect(cutsImage('image/png')).toBe(true)
    expect(cutsImage('audio/mpeg')).toBe(false)
  })

  it('a failed cut leaves the upload standing', async () => {
    const e = {
      ...env,
      IMAGES: {
        input: () => {
          throw new Error('unreadable')
        }
      }
    } as unknown as Parameters<typeof bakeCuts>[0]
    await expect(bakeCuts(e, '01BAD.png', new ArrayBuffer(1))).resolves.toHaveLength(4)
    expect(await MEDIA.get('cut/01BAD.png/card')).toBeNull()
  })
})

describe('uploads from before they were cut', () => {
  it('are each given a job, once, and nothing else is', async () => {
    await env.DB.prepare('DELETE FROM jobs').run()
    await env.DB.prepare('DELETE FROM words').run()
    const says = (slug: string, data: object) =>
      env.DB.prepare(
        "INSERT INTO words (collection, slug, circle_id, data) VALUES ('games', ?, 'kith', ?)"
      )
        .bind(slug, JSON.stringify(data))
        .run()
    await says('a', { hero: '/media/A.png', cover: '/media/B.png', sound: '/media/S.mp3' })
    await says('b', { hero: '/media/A.png', cover: 'https://x.test/c.png' })
    await says('c', { hero: null, pitch: '/media/P.png' })
    await env.DB.prepare(migration).run()
    await env.DB.prepare(migration).run()
    const { results } = await env.DB.prepare(
      'SELECT payload, run_at - unixepoch() > 3000 AS later FROM jobs ORDER BY run_at'
    ).all()
    expect(results).toEqual([
      { payload: '{"key":"A.png"}', later: 1 },
      { payload: '{"key":"B.png"}', later: 1 }
    ])
    await env.DB.prepare('DELETE FROM jobs').run()
    await env.DB.prepare('DELETE FROM words').run()
  })

  it('get only the cuts they lack, and a failed one is tried again', async () => {
    const asked: unknown[] = []
    const e = { ...env, IMAGES: images(asked) } as unknown as Parameters<typeof bakeMissingCuts>[0]
    await MEDIA.put('01OLD.png', 'art', { httpMetadata: { contentType: 'image/png' } })
    await MEDIA.put('cut/01OLD.png/app-icon/180', 'kept')
    await bakeMissingCuts(e, { key: '01OLD.png' })
    expect(await (await MEDIA.get('cut/01OLD.png/card'))?.text()).toBe('cut')
    expect(await (await MEDIA.get('cut/01OLD.png/app-icon/180'))?.text()).toBe('kept')
    asked.length = 0
    await bakeMissingCuts(e, { key: '01OLD.png' })
    await bakeMissingCuts(e, { key: '01GONE.png' })
    expect(asked).toEqual([])

    await MEDIA.put('01BAD2.png', 'art')
    const bad = {
      ...e,
      IMAGES: {
        input: () => {
          throw new Error('unreadable')
        }
      }
    }
    await expect(
      bakeMissingCuts(bad as unknown as typeof e, { key: '01BAD2.png' })
    ).rejects.toThrow('not cut')
    const again = bad as unknown as typeof e
    await expect(bakeMissingCuts(again, { key: '01BAD2.png' }, 3)).resolves.toBeUndefined()
    const away = {
      get: async () => {
        throw new Error('away')
      },
      head: async () => ({}),
      list: async () => ({ objects: [] })
    }
    await expect(
      bakeMissingCuts({ ...e, MEDIA: away } as unknown as typeof e, { key: '01OLD.png' })
    ).rejects.toThrow('not read')
  })
})
