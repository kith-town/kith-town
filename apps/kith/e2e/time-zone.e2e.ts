import { expect, test } from '@playwright/test'
import { SIGNED_IN, standIn } from './stand-in'

/** A circle's clock comes from its owner's browser, once, and never over one that is set. */
test.use({ timezoneId: 'America/New_York' })

const circle = (id: string, over: object = {}) => ({
  id,
  name: `The ${id}`,
  slug: id,
  timezone: 'Europe/London',
  timezoneSet: false,
  role: 'owner',
  staging: false,
  connected: true,
  ...over
})
const zoneField = (value: string | null) => ({
  settings: [
    {
      key: 'timezone',
      label: 'Time zone',
      kind: 'zone',
      help: 'Its clock.',
      value,
      fallback: 'Europe/London',
      writable: true
    }
  ]
})

test('a circle with no time zone takes its owner’s, and shows it', async ({ page }) => {
  let zone: string | null = null
  const writes: unknown[] = []
  page.on('request', request => {
    if (request.method() === 'PUT')
      writes.push([new URL(request.url()).pathname, request.postDataJSON()])
  })
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': route =>
      route.fulfill({
        json: {
          user: SIGNED_IN.user,
          circles: [
            circle('bare', zone ? { timezone: zone, timezoneSet: true } : {}),
            circle('chosen', { timezone: 'Asia/Tokyo', timezoneSet: true }),
            circle('unsaid', { timezoneSet: undefined }),
            circle('joined', { role: 'member' })
          ]
        }
      }),
    'GET /circles/bare/settings': route => route.fulfill({ json: zoneField(zone) }),
    'PUT /circles/bare/settings/timezone': route => {
      zone = (route.request().postDataJSON() as { value: string }).value
      return route.fulfill({ json: zoneField(zone) })
    }
  })
  await page.goto('/circles/bare/settings')
  await expect(page.getByLabel('Time zone')).toHaveValue('America/New_York')
  await page.reload()
  await expect(page.getByLabel('Time zone')).toHaveValue('America/New_York')
  // Only where nobody has chosen: this page's reading may be old by the time it writes.
  expect(writes).toEqual([
    ['/api/v1/circles/bare/settings/timezone', { value: 'America/New_York', onlyIfUnset: true }]
  ])
})

test('a new circle is made on the clock of the browser it is made in', async ({ page }) => {
  let made: unknown
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': { user: SIGNED_IN.user, circles: [] },
    'POST /circles': route => {
      made = route.request().postDataJSON()
      return route.fulfill({ status: 201, json: circle('den', { timezoneSet: true }) })
    }
  })
  await page.goto('/circles?new')
  await page.getByLabel('Circle name').fill('The Den')
  await page.getByRole('button', { name: 'Create circle' }).click()
  await expect(page).toHaveURL(/\/games\?show=run&circle=den$/)
  expect(made).toEqual({ name: 'The Den', timezone: 'America/New_York' })
})
