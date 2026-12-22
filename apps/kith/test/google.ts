import { env } from 'cloudflare:test'
import type { Env } from '../src/env.ts'

/** A service account's private key, freshly minted: what Google's token exchange is signed with. */
export async function testKeyPem(): Promise<string> {
  const pair = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256'
    },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair
  const pkcs8 = (await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer
  const b64 = btoa(String.fromCharCode(...new Uint8Array(pkcs8))).replace(/(.{64})/g, '$1\n')
  return `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----\n`
}

/** Kith with its Google calendar set up, signing with `pem`. */
export function googleEnv(pem: string, over: Partial<Env> = {}): Env {
  return {
    ...env,
    GOOGLE_CALENDAR_ID: 'kith@group.calendar.google.com',
    GOOGLE_SERVICE_ACCOUNT_EMAIL: 'svc@example.iam.gserviceaccount.com',
    GOOGLE_SERVICE_ACCOUNT_KEY: pem,
    ...over
  }
}
