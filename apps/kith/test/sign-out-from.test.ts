import { describe, expect, it } from 'vitest'
import { call } from './helpers.ts'

/** Signing out of a game site ends the session here too, with no page of Kith's to tidy up. */
describe('/auth/sign-out-from/', () => {
  const path = '/auth/sign-out-from/?for=duality-town&to=/account/'

  it('takes unsaved writing out of the browser with the session', async () => {
    const asked = await call('GET', path, undefined, undefined, {
      referer: 'https://duality.town/'
    })
    const pressed = await call('POST', path, undefined, undefined, { origin: 'https://kith.test' })
    for (const res of [asked, pressed]) {
      expect(res.headers.get('location')).toBe('https://duality.town/account/')
      expect(res.headers.get('clear-site-data')).toBe('"storage"')
    }
  })

  it('leaves it where the visitor is only asked', async () => {
    const res = await call('GET', path)
    expect(res.status).toBe(200)
    expect(res.headers.get('clear-site-data')).toBeNull()
  })
})
