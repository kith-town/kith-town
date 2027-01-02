import { createHash } from 'node:crypto'
import { expect, type Page, test } from '@playwright/test'
import { SIGNED_IN, standIn } from './stand-in'

/** Notifications in this browser: picked where a campaign asks, and on Account. */
const KEY =
  'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/this-one'

/**
 * A push service for this browser, which a test one has none of, and a yes to notifications, which
 * CI's headless browser always refuses. Its worker is real. As text: these specs are checked
 * without the browser's own types.
 */
const PUSH_SERVICE = `(() => {
  const made = {
    endpoint: '${ENDPOINT}',
    options: {},
    toJSON: () => ({ endpoint: made.endpoint, keys: { p256dh: 'their-key', auth: 'their-secret' } }),
    unsubscribe: async () => {
      now = null
      return true
    }
  }
  let now = null
  PushManager.prototype.getSubscription = async () => now
  PushManager.prototype.subscribe = async () => (now = made)
  Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'granted' })
  Notification.requestPermission = async () => 'granted'
})()`

interface Kept {
  on: boolean
  devices: string[]
  put: object | null
}

/** Kith.town's side: what it was sent, and what it then answers. */
async function kith(page: Page, kept: Kept): Promise<void> {
  const answer = () => ({ key: KEY, on: kept.on, devices: kept.devices })
  const hearing = () => ({
    by: null,
    answered: kept.on && kept.devices.length > 0,
    address: 'ada@example.com',
    discord: false
  })
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': { user: SIGNED_IN.user, circles: [] },
    'GET /me/email-reminders': {
      emailReminders: false,
      address: 'ada@example.com',
      answered: true
    },
    'GET /me/hearing': route => route.fulfill({ json: hearing() }),
    'GET /me/devices': route => route.fulfill({ json: answer() }),
    'PUT /me/devices': route => {
      kept.put = route.request().postDataJSON()
      kept.on = true
      kept.devices.push(createHash('sha256').update(ENDPOINT).digest('base64url'))
      return route.fulfill({ json: answer() })
    },
    'POST /me/devices/forget': route => {
      kept.devices = kept.devices.slice(0, -1)
      return route.fulfill({ json: answer() })
    },
    'GET /invites/abcdefghijklmnop': {
      campaign: { id: 'lantern', name: 'The Lantern Road' },
      gm: 'Morgan',
      game: 'Lamplighters',
      when: null,
      seatsLeft: 1,
      joining: 'seat',
      mine: null
    },
    'POST /invites/abcdefghijklmnop': { outcome: 'seated', campaignId: 'lantern' }
  })
}

test.use({ serviceWorkers: 'allow' })
test.beforeEach(({ page }) => page.addInitScript({ content: PUSH_SERVICE }))

test('joining a campaign offers them, and picking them ends the question', async ({ page }) => {
  const kept: Kept = { on: false, devices: [], put: null }
  await kith(page, kept)
  await page.goto('/invite/abcdefghijklmnop')
  await page.getByRole('button', { name: 'Join as a player' }).click()
  await page.getByRole('button', { name: 'Notify me on this device' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Notifications come to this device.' })
  ).toBeFocused()
  expect(kept.put).toEqual({ endpoint: ENDPOINT, p256dh: 'their-key', auth: 'their-secret' })
})

test('Account adds this device to another, and takes it off again', async ({ page }) => {
  await kith(page, { on: true, devices: ['another'], put: null })
  await page.goto('/account')
  const hear = page.locator('#hear')
  await expect(hear.getByRole('radio', { name: 'Notifications' })).toBeChecked()
  await expect(hear).toContainText('On 1 device, not this one.')
  await hear.getByRole('button', { name: 'Notify me on this device' }).click()
  await expect(hear).toContainText('On 2 devices, with this one.')
  await hear.getByRole('button', { name: 'Stop on this device' }).click()
  await expect(hear).toContainText('On 1 device, not this one.')
})

test('a browser that was told no says where to change it', async ({ page }) => {
  await page.addInitScript({
    content: "Object.defineProperty(Notification, 'permission', { get: () => 'denied' })"
  })
  await kith(page, { on: false, devices: [], put: null })
  await page.goto('/account')
  const hear = page.locator('#hear')
  await expect(hear).toContainText('Blocked in this browser’s settings')
  await expect(hear.getByRole('radio', { name: 'Notifications' })).toBeDisabled()
})

test('somebody else signed in here doesn’t get the last person’s', async ({ page }) => {
  await page.addInitScript({ content: 'PushManager.prototype.subscribe()' })
  await kith(page, { on: false, devices: [], put: null })
  const left = () =>
    page.evaluate('PushManager.prototype.getSubscription().then(one => one === null)')
  await page.goto('/privacy')
  await page.evaluate(
    "navigator.serviceWorker.register('/push-sw.js', { scope: '/notices/' }).then(() => true)"
  )
  await page.goto('/account')
  await expect.poll(left).toBe(true)
})
