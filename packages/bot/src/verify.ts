// Discord's request check (Ed25519 over `timestamp + body`), on its own entry:
// the same check @randsum/discord's verifyDiscordRequest makes, which the root
// re-exports, without loading @randsum/discord, whose Discord builders a
// Worker that never builds a card has no use for (Kith's interactions route).

/** Discord's signature headers, exactly as sent. */
export const SIGNATURE_HEADER = 'x-signature-ed25519'
export const TIMESTAMP_HEADER = 'x-signature-timestamp'

/** How far a request's timestamp may be from the clock, either way. */
const TIMESTAMP_WINDOW_SECONDS: number = 5 * 60

/** Ed25519 signatures are 64 bytes; public keys 32. */
const SIGNATURE_BYTES = 64
const PUBLIC_KEY_BYTES = 32

export interface VerifyInput {
  readonly publicKey: string
  readonly signature: string | null
  readonly timestamp: string | null
  /** The raw request body, exactly as received. */
  readonly rawBody: string
  /** The clock, in milliseconds; `Date.now()` unless a test pins it. */
  readonly now?: number
}

function hexToBytes(hex: string, length: number): Uint8Array<ArrayBuffer> | undefined {
  if (hex.length !== length * 2 || !/^[0-9a-f]+$/i.test(hex)) return undefined
  const bytes = new Uint8Array(length)
  for (const [i] of bytes.entries()) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return bytes
}

function isFresh(timestamp: string, now: number): boolean {
  if (!/^\d{1,12}$/.test(timestamp)) return false
  return Math.abs(now / 1000 - Number(timestamp)) <= TIMESTAMP_WINDOW_SECONDS
}

/**
 * True only for a request Discord signed for this application, recently.
 * Never throws: every failure, a malformed header or key included, is false,
 * so the route answers 401 (Discord probes it with a bad signature).
 */
export async function verifyDiscordRequest(input: VerifyInput): Promise<boolean> {
  const { publicKey, signature, timestamp, rawBody } = input
  if (signature === null || timestamp === null) return false
  if (!isFresh(timestamp, input.now ?? Date.now())) return false
  const signatureBytes = hexToBytes(signature, SIGNATURE_BYTES)
  const publicKeyBytes = hexToBytes(publicKey, PUBLIC_KEY_BYTES)
  if (!signatureBytes || !publicKeyBytes) return false
  try {
    const key = await crypto.subtle.importKey('raw', publicKeyBytes, 'Ed25519', false, ['verify'])
    return await crypto.subtle.verify(
      'Ed25519',
      key,
      signatureBytes,
      new TextEncoder().encode(timestamp + rawBody)
    )
  } catch {
    return false
  }
}
