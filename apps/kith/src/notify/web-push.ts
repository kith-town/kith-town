/**
 * Sending one notification to one browser, as its push service takes it: signed for the service
 * (VAPID, RFC 8292) and encrypted for the browser (RFC 8291, RFC 8188). Nothing here knows who
 * anybody is; `push-devices.ts` does.
 */
export interface PushDevice {
  endpoint: string
  /** The browser's public key, and the secret it shares with us: both base64url. */
  p256dh: string
  auth: string
}

/** How a send went: taken by the push service, or the browser isn't there any more. Anything else throws. */
export type Pushed = 'sent' | 'gone'

/** How long a push service keeps one for a device that is off: news of an evening goes stale. */
const KEPT_SECONDS = 12 * 3600
/** Push services take a token for a day at most. */
const TOKEN_SECONDS = 12 * 3600
/** Who a push service writes to about what we send it. */
const CONTACT = 'mailto:admin@kith.town'
/** One record, which every notification of ours fits. */
const RECORD_SIZE = 4096

const P256 = { name: 'ECDH', namedCurve: 'P-256' } as const
const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text)

export function toBase64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

/** Throws on what isn't base64url. */
export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'))
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}

function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** An uncompressed P-256 point, as browsers write theirs. */
const isPoint = (bytes: Uint8Array) => bytes.length === 65 && bytes[0] === 4

/** Whether a browser's keys are the shape they come in, before they are kept. */
export function areDeviceKeys({ p256dh, auth }: Omit<PushDevice, 'endpoint'>): boolean {
  try {
    return isPoint(fromBase64url(p256dh)) && fromBase64url(auth).length === 16
  } catch {
    return false
  }
}

/** A `<public>.<private>` pair (`PUSH_KEY`) as the key WebCrypto takes, for signing or for agreeing. */
function importPrivate(pair: string, use: 'ECDSA' | 'ECDH'): Promise<CryptoKey> {
  const [open = '', secret = ''] = pair.split('.')
  const point = fromBase64url(open)
  if (!isPoint(point) || fromBase64url(secret).length !== 32)
    throw new Error('not a <public>.<private> P-256 pair')
  return crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: toBase64url(point.slice(1, 33)),
      y: toBase64url(point.slice(33)),
      d: secret
    },
    { name: use, namedCurve: 'P-256' },
    false,
    use === 'ECDSA' ? ['sign'] : ['deriveBits']
  )
}

/** The half of `PUSH_KEY` a browser asks its push service with. */
export const publicHalf = (pair: string): string => pair.split('.')[0] ?? ''

/** Says to the push service at `endpoint` that this is Kith.town's. */
export async function authorization(
  pair: string,
  endpoint: string,
  now = Date.now()
): Promise<string> {
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + TOKEN_SECONDS,
    sub: CONTACT
  }
  const signed = [{ typ: 'JWT', alg: 'ES256' }, claims]
    .map(part => toBase64url(utf8(JSON.stringify(part))))
    .join('.')
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    await importPrivate(pair, 'ECDSA'),
    utf8(signed)
  )
  return `vapid t=${signed}.${toBase64url(new Uint8Array(signature))}, k=${publicHalf(pair)}`
}

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  secret: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8)
  )
}

/** A new `<public>.<private>` pair, for one message or for `PUSH_KEY`. */
export async function newPair(): Promise<string> {
  const pair = (await crypto.subtle.generateKey(P256, true, ['deriveBits'])) as CryptoKeyPair
  const open = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer
  const { d = '' } = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey
  return `${toBase64url(new Uint8Array(open))}.${d}`
}

/** `text`, as only that browser can read it. `once` is fixed by tests alone. */
export async function encrypt(
  text: string,
  { p256dh, auth }: Omit<PushDevice, 'endpoint'>,
  once?: { pair: string; salt: Uint8Array<ArrayBuffer> }
): Promise<Uint8Array<ArrayBuffer>> {
  const { pair, salt } = once ?? {
    pair: await newPair(),
    salt: crypto.getRandomValues(new Uint8Array(16))
  }
  const theirs = fromBase64url(p256dh)
  const ours = fromBase64url(publicHalf(pair))
  const agreed = await crypto.subtle.deriveBits(
    {
      name: 'ECDH',
      public: await crypto.subtle.importKey('raw', theirs, P256, false, [])
      // The Workers types call `public` `$public`; the runtime takes it as the standard has it.
    } as unknown as SubtleCryptoDeriveKeyAlgorithm,
    await importPrivate(pair, 'ECDH'),
    256
  )
  const secret = await hkdf(
    fromBase64url(auth),
    new Uint8Array(agreed),
    join(utf8('WebPush: info\0'), theirs, ours),
    32
  )
  const contentKey = await hkdf(salt, secret, utf8('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, secret, utf8('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt'])
  // The 2 ends the last record.
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    key,
    join(utf8(text), new Uint8Array([2]))
  )
  const size = new Uint8Array(4)
  new DataView(size.buffer).setUint32(0, RECORD_SIZE)
  return join(salt, size, new Uint8Array([ours.length]), ours, new Uint8Array(sealed))
}

export async function push(pair: string, device: PushDevice, text: string): Promise<Pushed> {
  const response = await fetch(device.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await authorization(pair, device.endpoint),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(KEPT_SECONDS)
    },
    body: await encrypt(text, device),
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000)
  })
  await response.body?.cancel()
  if (response.ok) return 'sent'
  if (response.status === 404 || response.status === 410) return 'gone'
  // Its host alone: the rest of the address is how to reach the device.
  throw new Error(`${new URL(device.endpoint).host} answered a notification ${response.status}`)
}
