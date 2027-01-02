import { expect, test, type Route } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home.ts'
import { failed, SIGNED_IN, standIn } from './stand-in.ts'

/** Playing again with a concluded campaign's group, and the invite one of its players answers. */
const person = (id: string, name: string) => ({ id, name, avatarUrl: null })
const ADA = person('person-1', 'Ada')
const BO = person('person-2', 'Bo')
const GM = { ...person('gm-1', 'Rowan'), organiser: false }

test('its GM picks who to invite, and is shown the way to the new campaign', async ({ page }) => {
  const sent: unknown[] = []
  let again: object | null = null
  let down = true
  await standIn(page, {
    'GET /session': { ...SIGNED_IN, user: GM },
    'GET /me': GM,
    'GET /homes/lantern-road': {
      asOf: 0,
      home: {
        ...CAMPAIGN_HOME,
        canEdit: true,
        canName: true,
        listing: { ...CAMPAIGN_HOME.listing, state: 'CONCLUDED' }
      }
    },
    'GET /campaigns/lantern-road/again': (route: Route) =>
      down
        ? failed(route)
        : route.fulfill({ json: { name: 'The Lantern Road 2', people: [ADA, BO], again } }),
    'POST /campaigns/lantern-road/again': (route: Route) => {
      sent.push(route.request().postDataJSON())
      again = { id: 'next', name: 'The Lantern Road 2' }
      return route.fulfill({ status: 201, json: { id: 'next' } })
    }
  })
  await page.goto('/campaigns/lantern-road')
  // Not loaded, it says so and can be asked again.
  await expect(page.getByText('Its group didn’t load.')).toBeVisible()
  down = false
  await page.getByRole('button', { name: 'Try again' }).click()
  const panel = page.locator('#again')
  await expect(panel.getByLabel('Name')).toHaveValue('The Lantern Road 2')
  await panel.getByRole('checkbox', { name: 'Bo' }).uncheck()
  await panel.getByRole('button', { name: 'Make it and invite 1 person' }).click()
  await expect(panel.getByRole('link', { name: 'The Lantern Road 2' })).toBeVisible()
  expect(sent).toEqual([{ name: 'The Lantern Road 2', people: [ADA.id] }])
})

test('a player joins from their Inbox', async ({ page }) => {
  const sent: unknown[] = []
  const invite = {
    id: 'invited:next:5',
    kind: 'invited',
    at: 5,
    table: { kind: 'campaign', id: 'next', name: 'The Lantern Road 2' },
    gm: 'Rowan'
  }
  await standIn(page, {
    'GET /session': { ...SIGNED_IN, user: ADA },
    'GET /me': { ...ADA, organiser: false },
    'GET /me/inbox': { items: [invite] },
    'PUT /campaigns/next/invitation': (route: Route) => {
      sent.push(route.request().postDataJSON())
      return route.fulfill({ json: { place: 'in' } })
    }
  })
  await page.goto('/inbox')
  await page.getByRole('button', { name: /^Join/ }).click()
  await expect(page.getByText(/You’re in/)).toBeVisible()
  expect(sent).toEqual([{ answer: 'join' }])
})
