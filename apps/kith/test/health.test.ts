import { describe, expect, it } from 'vitest'
import { caller, testEnv } from './helpers.ts'

describe('/healthz', () => {
  it('answers 200 while the database does', async () => {
    const res = await caller()('GET', '/healthz')
    expect(res.status).toBe(200)
    // A game site's page reads it before it sends somebody here.
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(await res.json()).toMatchObject({ ok: true })
  })

  it('answers 503 when it does not, since the deploy reads only the status', async () => {
    const DB = {
      prepare: () => {
        throw new Error('D1_ERROR: gone')
      }
    } as unknown as D1Database
    const res = await caller({ env: () => testEnv({ DB }) })('GET', '/healthz')
    expect(res.status).toBe(503)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(await res.json()).toMatchObject({ ok: false })
  })
})
