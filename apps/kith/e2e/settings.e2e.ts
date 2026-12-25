import { expect, test, type Page, type Route } from '@playwright/test'
import { me, plan, tables } from './lantern'
import { CAMPAIGN_HOME } from './campaign-home'
import { SIGNED_IN, standIn } from './stand-in'

/** A campaign's Settings: what every campaign sets, and a page for each thing few do. */
const HERE = '/games/lantern/settings'
const OWNED = { ...me, circles: [{ ...me.circles[0], role: 'owner', connected: false }] }
const words = { system: null, tagline: null, pitch: null, blurb: null, image: null, logo: null }
const as = (over: object = {}, own: object = {}) => ({
  'GET /session': SIGNED_IN,
  'GET /me': OWNED,
  'GET /me/tables': tables,
  'GET /campaigns/lantern/plan': { ...plan([]), nextStates: ['HIATUS'], runsCircle: true, ...own },
  'GET /campaigns/lantern/words': words,
  'GET /homes/lantern/conduct': { campaign: null, gms: [] },
  'GET /listings/campaign/lantern': {
    asOf: 0,
    listing: { ...CAMPAIGN_HOME.listing, id: 'lantern', visibility: 'members' }
  },
  ...over
})
const side = (page: Page) => page.getByRole('navigation', { name: 'Settings', exact: true })
const boxes = (page: Page) => page.locator('.halves-main').locator('.panel-head h2, h2.panel-head')

test('its side lists every box and page by the name on it', async ({ page }) => {
  await standIn(page, as())
  await page.goto(HERE)
  await expect(boxes(page)).toHaveText(['Campaign', 'When and where', 'Break or conclude'])
  await expect(side(page).getByRole('link')).toHaveText([
    ...['Campaign', 'When and where', 'Break or conclude'],
    ...['Public page', 'Code of conduct', 'Discord', 'Reminders and calendar', 'More']
  ])
  await side(page).getByRole('link', { name: 'More' }).click()
  await expect(page).toHaveURL(`${HERE}/more`)
  await expect(boxes(page)).toHaveText(['Seats and sessions', 'Time zone', 'Embed card'])
  for (const name of await boxes(page).allTextContents())
    await expect(side(page).getByRole('link', { name })).toHaveCount(1)
})

test('who can see it is one of two, and a third is only ever kept', async ({ page }) => {
  await standIn(page, as())
  await page.goto(HERE)
  const options = page.getByLabel('Who can see it').locator('option')
  await expect(options).toHaveText(['Anyone, listed with other campaigns', 'Only the party'])
  await standIn(
    page,
    as({
      'GET /listings/campaign/lantern': {
        asOf: 0,
        listing: { ...CAMPAIGN_HOME.listing, id: 'lantern', visibility: 'organisers' }
      }
    })
  )
  await page.reload()
  await expect(options).toHaveCount(3)
  await expect(page.getByLabel('Who can see it')).toHaveValue('organisers')
})

for (const [was, now] of [
  ['#page', '/page'],
  ['#discord', '/discord'],
  ['#reminders', '/reminders'],
  ['#seats', '/more#seats'],
  ['/nothing', '']
] as const)
  test(`${was} of Settings opens ${now || 'its first page'}`, async ({ page }) => {
    await standIn(page, as())
    await page.goto(HERE + was)
    await expect(page).toHaveURL(HERE + now)
  })

test('its game is typed, and saved alone', async ({ page }) => {
  let sent: unknown
  await standIn(
    page,
    as({
      'PATCH /campaigns/lantern': (route: Route) => {
        sent = route.request().postDataJSON()
        return route.fulfill({ json: { ...plan([]), system: 'Lanternfall' } })
      }
    })
  )
  await page.goto(HERE)
  await page.getByLabel('Game system').fill('Lanternfall')
  await page.locator('.settings-form').getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => sent).toEqual({ system: 'Lanternfall' })
})

test('Discord is connected from the campaign, for a GM with no server', async ({ page }) => {
  await standIn(page, as())
  await page.goto(`${HERE}/discord`)
  await expect(page.getByRole('button', { name: 'Connect a Discord server' })).toBeVisible()
  await expect(page.getByLabel('This is a test campaign')).toHaveCount(0)
})
