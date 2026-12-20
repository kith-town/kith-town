import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { bakeCuts, cutsImage } from '../src/cms/media-cuts.ts'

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
    await expect(bakeCuts(e, '01BAD.png', new ArrayBuffer(1))).resolves.toBeUndefined()
    expect(await MEDIA.get('cut/01BAD.png/card')).toBeNull()
  })
})
