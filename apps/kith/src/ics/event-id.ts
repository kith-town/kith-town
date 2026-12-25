/**
 * A session's id on people's calendars, made from its own id, so a feed read
 * again updates the event it already gave rather than adding a second.
 *
 * The `orrey:` prefix is the product's old name, kept on purpose: subscribed
 * calendars already hold ids minted from it, and a new prefix would show every
 * session twice.
 */
const ALPHABET = '0123456789abcdefghijklmnopqrstuv'

export async function eventIdFor(sessionId: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`orrey:${sessionId}`)
  )
  return base32hex(new Uint8Array(digest)).slice(0, 32)
}

function base32hex(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31]
  return out
}
