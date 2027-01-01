import { describe, expect, test } from 'bun:test'
import { decodeLinkCode, encodeLinkCode, VELLUM_APP_URL, vellumUrl } from '@kithtown/core'

/** Vellum's own encoder before the kit had one, kept to prove old links still read. */
function vellumLegacyEncode(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const VALUE = { name: 'Zoë “Ash” Ward', hp: [0, 1], nested: { ok: true, n: 3.5 } }

describe('plain link codes', () => {
  test('round-trip, Unicode included, with no padding', () => {
    const code = encodeLinkCode(VALUE)
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeLinkCode(code)).toEqual(VALUE)
  })

  test('match what Vellum wrote before, byte for byte', () => {
    expect(encodeLinkCode(VALUE)).toBe(vellumLegacyEncode(VALUE))
    expect(encodeLinkCode({ a: 1 })).toBe('eyJhIjoxfQ')
  })

  test('read every padding length', () => {
    for (const value of ['a', 'ab', 'abc', { k: 'xyz' }]) {
      expect(decodeLinkCode(encodeLinkCode(value))).toEqual(value)
    }
  })

  test('a big value round-trips', () => {
    const big = { text: 'x'.repeat(200_000) }
    expect(decodeLinkCode(encodeLinkCode(big))).toEqual(big)
  })

  test('anything else reads as undefined', () => {
    for (const bad of ['', 'a', 'not base64!', 'eyJhIjox', '_w', btoa('{oops')]) {
      expect(decodeLinkCode(bad)).toBeUndefined()
    }
  })
})

test('vellumUrl carries a character in ?c=', () => {
  const url = new URL(vellumUrl(VALUE))
  expect(`${url.origin}${url.pathname}`).toBe(VELLUM_APP_URL)
  expect(decodeLinkCode(url.searchParams.get('c') ?? '')).toEqual(VALUE)
  expect(vellumUrl(VALUE, 'http://localhost:5173/app/')).toStartWith(
    'http://localhost:5173/app/?c='
  )
})
