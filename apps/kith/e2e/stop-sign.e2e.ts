import { expect, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { SIGNED_IN, standIn } from './stand-in'

/** The stop sign on a campaign's pages: the one red button, asked once, up until it is taken down. */
const TABLE = {
  id: 'lantern-road',
  name: 'The Lantern Road',
  state: 'RUNNING',
  role: 'gm',
  circle: { id: 'a', name: 'Circle a', slug: 'circle-a' },
  staging: false,
  hidden: false
}
/** Kith.town with one campaign and its sign, for the player who presses or the GM who is told. */
const campaign = (gm = false) => {
  let up = false
  const now = () => ({
    name: 'The Lantern Road',
    tellsGm: !gm,
    stop: up
      ? { at: 1, mine: !gm, mayLift: true, presses: ['press-01'], ...(gm ? { by: 'Ada' } : {}) }
      : null
  })
  return {
    press: () => {
      up = true
    },
    answers: {
      'GET /session': SIGNED_IN,
      'GET /homes/lantern-road': { asOf: 0, home: CAMPAIGN_HOME },
      'GET /me/tables': { tables: [TABLE] },
      'GET /homes/lantern-road/stop': (route: import('@playwright/test').Route) =>
        route.fulfill({ json: now() }),
      'POST /homes/lantern-road/stop': (route: import('@playwright/test').Route) => {
        up = true
        return route.fulfill({
          json: { id: 'press-01', channel: true, posted: true, unconfirmed: false, emailed: true }
        })
      },
      'POST /homes/lantern-road/stop/lift': (route: import('@playwright/test').Route) => {
        up = false
        return route.fulfill({ json: { ok: true } })
      }
    }
  }
}

test('pressed by a player, it pauses the page until they resume', async ({ page }) => {
  await standIn(page, campaign().answers)
  await page.goto('/games/lantern-road')
  const sign = page.getByRole('button', { name: 'Stop sign' })
  await expect(sign).toBeInViewport()

  await sign.click()
  const asks = page.getByRole('dialog', { name: 'Press the stop sign?' })
  await expect(page.getByText('Nobody is told it was you, except your GM.')).toBeVisible()
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(asks).toBeHidden()
  await sign.click()
  await page.getByRole('button', { name: 'Yes, stop the game' }).click()

  const pause = page.getByRole('alert', { name: 'Stop sign' })
  await expect(pause).toContainText('The Lantern Road is paused')
  await expect(page.getByText('Its Discord channel has been told too.')).toBeVisible()
  // In view wherever the page is scrolled to.
  await page.mouse.wheel(0, 5000)
  await expect(pause).toBeInViewport()
  await page.getByRole('button', { name: 'Resume play' }).click()
  await expect(pause).toBeHidden()
})

test('a GM reads who pressed it only when they ask, on their own tabs too', async ({ page }) => {
  const { answers, press } = campaign(true)
  press()
  await standIn(page, answers)
  await page.goto('/tables/lantern-road/reminders')
  const pause = page.getByRole('alert', { name: 'Stop sign' })
  await expect(pause).toContainText('The Lantern Road is paused')
  await expect(pause).not.toContainText('Ada')
  await page.getByRole('button', { name: 'Show me who pressed it' }).click()
  await expect(pause).toContainText('Ada pressed it')
  await expect(page.getByRole('button', { name: 'Stop sign' })).toBeInViewport()
})

test('a press that didn’t go through says so', async ({ page }) => {
  await standIn(page, {
    ...campaign().answers,
    'POST /homes/lantern-road/stop': route =>
      route.fulfill({
        status: 500,
        json: { error: { code: 'internal', message: 'Something went wrong.' } }
      })
  })
  await page.goto('/games/lantern-road')
  await page.getByRole('button', { name: 'Stop sign' }).click()
  await page.getByRole('button', { name: 'Yes, stop the game' }).click()
  await expect(page.getByRole('alert')).toContainText('the stop sign may not be up')
})

test('somebody not on the roster is asked whether they are at the table, and never refused', async ({
  page
}) => {
  let pressed = 0
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: { ...CAMPAIGN_HOME, member: false } },
    'GET /homes/lantern-road/stop': route =>
      route.fulfill({
        json: {
          name: 'The Lantern Road',
          tellsGm: true,
          visitor: true,
          stop: pressed ? { at: 0, mine: true, mayLift: true, presses: ['press-01'] } : null
        }
      }),
    'POST /homes/lantern-road/stop': route => {
      pressed += 1
      return route.fulfill({ json: { id: 'press-01', channel: true, posted: true } })
    }
  })
  await page.goto('/games/lantern-road')
  await page.getByRole('button', { name: 'Stop sign' }).click()
  await expect(page.getByText('You’re not on The Lantern Road’s roster.')).toBeVisible()
  await expect(page.getByText('If you’re at this table now, send it.')).toBeVisible()
  await page.getByRole('button', { name: 'Yes, send it' }).click()
  await expect(page.getByText('is paused')).toBeVisible()
  expect(pressed).toBe(1)
})

test('somebody not on the roster is asked all the same when Kith.town can’t say so', async ({
  page
}) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: { ...CAMPAIGN_HOME, member: false } },
    'GET /homes/lantern-road/stop': route =>
      route.fulfill({ status: 500, json: { error: { code: 'internal', message: 'No.' } } })
  })
  await page.goto('/games/lantern-road')
  await page.getByRole('button', { name: 'Stop sign' }).click()
  await expect(page.getByText('You’re not on this game’s roster.')).toBeVisible()
})

test('a campaign you can’t see has no stop sign', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: { ...CAMPAIGN_HOME, member: false } }
  })
  await page.goto('/games/lantern-road')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop sign' })).toHaveCount(0)
})
