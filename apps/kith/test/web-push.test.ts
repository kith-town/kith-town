import { describe, expect, it } from 'vitest'
import {
  areDeviceKeys,
  authorization,
  encrypt,
  fromBase64url,
  newPair,
  publicHalf,
  toBase64url
} from '../src/notify/web-push.ts'

/** The example of RFC 8291, section 5 and appendix A. */
const RFC = {
  text: 'When I grow up, I want to be a watermelon',
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  pair: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8.yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  sealed:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
}

describe('a notification on its way', () => {
  it('is encrypted as the standard’s own example is', async () => {
    const once = { pair: RFC.pair, salt: fromBase64url(RFC.salt) }
    expect(toBase64url(await encrypt(RFC.text, RFC, once))).toBe(RFC.sealed)
  })

  it('is signed for its push service, and a browser’s key reads the signature', async () => {
    const pair = await newPair()
    const now = Date.UTC(2027, 0, 2)
    const said = await authorization(pair, 'https://web.push.apple.com/abc', now)
    const [, token = '', key] = /^vapid t=(.+), k=(.+)$/.exec(said) ?? []
    expect(key).toBe(publicHalf(pair))
    const [head = '', claims = '', signature = ''] = token.split('.')
    const read = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64url(part)))
    expect(read(head)).toEqual({ typ: 'JWT', alg: 'ES256' })
    expect(read(claims)).toMatchObject({ aud: 'https://web.push.apple.com' })
    expect(read(claims).exp - now / 1000).toBeLessThanOrEqual(86_400)
    const ecdsa = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }
    const open = await crypto.subtle.importKey(
      'raw',
      fromBase64url(publicHalf(pair)),
      ecdsa,
      false,
      ['verify']
    )
    const signed = new TextEncoder().encode(`${head}.${claims}`)
    expect(await crypto.subtle.verify(ecdsa, open, fromBase64url(signature), signed)).toBe(true)
  })

  it('takes only keys a browser gives', () => {
    expect(areDeviceKeys(RFC)).toBe(true)
    expect(areDeviceKeys({ ...RFC, auth: 'short' })).toBe(false)
    expect(areDeviceKeys({ ...RFC, p256dh: RFC.auth })).toBe(false)
    expect(areDeviceKeys({ ...RFC, p256dh: 'not base64 at all!' })).toBe(false)
  })
})
