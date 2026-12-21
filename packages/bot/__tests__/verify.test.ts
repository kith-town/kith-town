import { describe, expect, test } from 'bun:test'
import { verifyDiscordRequest as randsumVerify } from '@randsum/discord'
import { verifyDiscordRequest } from '../src/verify'

const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair
const hex = (bytes: ArrayBuffer): string => Buffer.from(bytes).toString('hex')
const publicKey = hex(await crypto.subtle.exportKey('raw', pair.publicKey))
const rawBody = JSON.stringify({ type: 1 })
const now = Date.UTC(2026, 11, 16, 12)
const timestamp = String(now / 1000)

async function sign(body: string, at: string = timestamp): Promise<string> {
  return hex(
    await crypto.subtle.sign('Ed25519', pair.privateKey, new TextEncoder().encode(at + body))
  )
}

const signature = await sign(rawBody)
const good = { publicKey, signature, timestamp, rawBody, now }

describe('@kithtown/bot/verify', () => {
  test('accepts a signature over timestamp + body', async () => {
    expect(await verifyDiscordRequest(good)).toBe(true)
  })

  test('refuses a tampered body or timestamp, or another key', async () => {
    expect(await verifyDiscordRequest({ ...good, rawBody: `${rawBody} ` })).toBe(false)
    expect(await verifyDiscordRequest({ ...good, timestamp: `${Number(timestamp) + 1}` })).toBe(
      false
    )
    expect(await verifyDiscordRequest({ ...good, publicKey: '00'.repeat(32) })).toBe(false)
  })

  test('refuses a stale request, five minutes either way', async () => {
    const old = String(now / 1000 - 301)
    expect(
      await verifyDiscordRequest({ ...good, timestamp: old, signature: await sign(rawBody, old) })
    ).toBe(false)
    expect(await verifyDiscordRequest({ ...good, now: now + 299_000 })).toBe(true)
    expect(await verifyDiscordRequest({ ...good, now: now - 301_000 })).toBe(false)
  })

  test('refuses missing or malformed headers and keys without throwing', async () => {
    for (const bad of [
      { signature: null },
      { timestamp: null },
      { timestamp: 'soon' },
      { signature: 'not-hex' },
      { signature: signature.slice(2) },
      { publicKey: '00' },
      { publicKey: 'zz'.repeat(32) }
    ]) {
      expect(await verifyDiscordRequest({ ...good, ...bad })).toBe(false)
    }
  })

  test('agrees with @randsum/discord, which the root re-exports', async () => {
    for (const input of [good, { ...good, rawBody: 'x' }, { ...good, now: now + 400_000 }]) {
      expect(await verifyDiscordRequest(input)).toBe(await randsumVerify(input))
    }
  })
})

describe('Discord-free entries', () => {
  test('verify, custom-id, deploy-commands and rest load no library', async () => {
    // deploy-commands and rest share retry.ts; rest reads relay.ts's timeout.
    for (const entry of ['verify', 'custom-id', 'deploy-commands', 'rest', 'retry', 'relay']) {
      const source = await Bun.file(new URL(`../src/${entry}.ts`, import.meta.url)).text()
      expect(source).not.toMatch(/^\s*import\s(?!type\s)(?![^'"]*'\.)/m)
    }
  })
})
