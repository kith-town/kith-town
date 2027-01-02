import { api } from './call.ts'
import type { Schemas } from './schemas.ts'

/**
 * Notifications about sessions in this browser (`src/notify/push-devices.ts`). They have a service
 * worker to themselves, `public/push-sw.js`, which only shows them: a campaign's own
 * (`pwa.ts`) comes and goes with that campaign, and no page is in this one's scope.
 */
const SCOPE = '/notices/'

/** Whether this browser can be notified at all. An iPhone can only from its Home Screen. */
export const canNotify = (): boolean =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** An iPhone or iPad in its browser, where there are no notifications until a page is added. */
export const needsHomeScreen = (): boolean =>
  !canNotify() &&
  (/iPhone|iPad/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1))

/** They said no here before, which only the browser's own settings change. */
export const notifyRefused = (): boolean => canNotify() && Notification.permission === 'denied'

const NOT_ON = 'Your browser couldn’t turn on notifications. Try again in a moment.'

async function subscriptionHere(): Promise<PushSubscription | null> {
  if (!canNotify()) return null
  const registration = await navigator.serviceWorker.getRegistration(SCOPE)
  // A campaign's worker never answers for this scope, but one for the whole site would.
  if (!registration || new URL(registration.scope).pathname !== SCOPE) return null
  return registration.pushManager.getSubscription()
}

const base64url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')

/** The address this browser is notified at, or null. */
export const addressHere = (): Promise<string | null> =>
  subscriptionHere().then(
    subscription => subscription?.endpoint ?? null,
    () => null
  )

/**
 * Whether this browser is among those Kith.town notifies, which it lists by `deviceId`. Not one
 * subscribed for a key Kith.town no longer signs with: that gets nothing, and has to be added again.
 */
export async function isHere(key: string | null, devices: readonly string[]): Promise<boolean> {
  try {
    const subscription = await subscriptionHere()
    if (!subscription) return false
    const signedWith = subscription.options.applicationServerKey
    if (key !== null && signedWith && base64url(signedWith) !== key) return false
    const address = new TextEncoder().encode(subscription.endpoint)
    return devices.includes(base64url(await crypto.subtle.digest('SHA-256', address)))
  } catch {
    return false
  }
}

/** Ends them in this browser alone: Kith.town's next one comes back as gone. */
export async function endHere(): Promise<boolean> {
  try {
    return (await (await subscriptionHere())?.unsubscribe()) ?? true
  } catch {
    return false
  }
}

/** One tab at a time: one clearing up mustn't end what another is turning on. */
const inTurn = (work: () => Promise<void>): Promise<void> =>
  navigator.locks.request('kith-notices', () =>
    Promise.race([
      work(),
      // A push service that never answers mustn't hold up every try after it.
      new Promise<never>((_, fail) => setTimeout(() => fail(new Error(NOT_ON)), 20_000))
    ])
  )

/**
 * Ends notifications left here that aren't the signed-in person's: whoever turned them on never
 * signed out, or ended them from another device.
 */
export async function endOthers(): Promise<void> {
  if ((await addressHere()) === null) return
  await inTurn(async () => {
    const { devices } = await api<Schemas['Devices']>('/api/v1/me/devices')
    if (!(await isHere(null, devices))) await endHere()
  })
}

/** Subscribing needs the worker running, and a new one takes a moment. */
async function activated(registration: ServiceWorkerRegistration): Promise<void> {
  const worker = registration.installing ?? registration.waiting
  if (registration.active || !worker) return
  await new Promise<void>((done, fail) => {
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated') done()
      if (worker.state === 'redundant') fail(new Error('the worker was not kept'))
    })
  })
}

/** Asks the browser, then has Kith.town notify it. Throws words for the reader. */
export async function notifyHere(key: string): Promise<void> {
  // First: a browser asks only while the click is fresh.
  if ((await Notification.requestPermission()) !== 'granted')
    throw new Error('Your browser didn’t allow notifications from Kith.town.')
  await inTurn(() => subscribe(key))
}

async function subscribe(key: string): Promise<void> {
  let subscription: PushSubscription
  try {
    const registration = await navigator.serviceWorker.register('/push-sw.js', { scope: SCOPE })
    await activated(registration)
    const before = await registration.pushManager.getSubscription()
    const signedWith = before?.options.applicationServerKey
    // Made for a key Kith.town no longer signs with, it would refuse them all.
    if (signedWith && base64url(signedWith) !== key) await before.unsubscribe()
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key
    })
  } catch (error) {
    console.warn('notifications could not be turned on', error)
    throw new Error(NOT_ON)
  }
  const { p256dh, auth } = subscription.toJSON().keys ?? {}
  await api('/api/v1/me/devices', {
    method: 'PUT',
    body: { endpoint: subscription.endpoint, p256dh, auth }
  })
}

/** Kith.town stops notifying this browser. False where it couldn't be told. */
export async function stopHere(): Promise<boolean> {
  const endpoint = await addressHere()
  if (endpoint === null) return true
  const told = await api('/api/v1/me/devices/forget', { method: 'POST', body: { endpoint } }).then(
    () => true,
    () => false
  )
  return told && (await endHere())
}
