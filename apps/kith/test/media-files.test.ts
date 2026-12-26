import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/http/app.ts'
import type { Env } from '../src/env.ts'

/** What people upload, served from the `MEDIA` R2 bucket. */
const e = env as Env

beforeEach(async () => {
  for (const key of ['01KEPT.png', '01R2.png', '01ABC.png']) await e.MEDIA!.delete(key)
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
