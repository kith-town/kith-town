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
  await page.goto('/campaigns/lantern-road')
  const sign = page.getByRole('button', { name: 'Stop Sign' })
  await expect(sign).toBeInViewport()

  await sign.click()
  const asks = page.getByRole('dialog', { name: 'Press the Stop Sign?' })
  await expect(page.getByText('Nobody is told it was you, except your GM.')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(asks).toBeHidden()
  await sign.click()
  await page.getByRole('button', { name: 'Yes, stop the game' }).click()

  const pause = page.getByRole('alert', { name: 'Stop Sign' })
  await expect(pause).toContainText('The Lantern Road is paused')
  await expect(page.getByText('Its Discord channel has been told too.')).toBeVisible()
  // In view wherever the page is scrolled to.
  await page.mouse.wheel(0, 5000)
  await expect(pause).toBeInViewport()
  // At the page's end it rests over the footer, never on it.
  const box = await sign.boundingBox()
  const foot = await page.locator('st-footer').boundingBox()
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(foot?.y ?? 0)
  await page.getByRole('button', { name: 'Resume play' }).click()
  await expect(pause).toBeHidden()
})

test('a GM reads who pressed it only when they ask, on their own tabs too', async ({ page }) => {
  const { answers, press } = campaign(true)
  press()
  await standIn(page, answers)
  await page.goto('/campaigns/lantern-road/settings')
  const pause = page.getByRole('alert', { name: 'Stop Sign' })
  await expect(pause).toContainText('The Lantern Road is paused')
  await expect(pause).not.toContainText('Ada')
  await page.getByRole('button', { name: 'Show me who pressed it' }).click()
  await expect(pause).toContainText('Ada pressed it')
  await expect(page.getByRole('button', { name: 'Stop Sign' })).toBeInViewport()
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
  await page.goto('/campaigns/lantern-road')
  await page.getByRole('button', { name: 'Stop Sign' }).click()
  await page.getByRole('button', { name: 'Yes, stop the game' }).click()
  await expect(page.getByRole('alert')).toContainText('the Stop Sign may not be up')
})

test('nobody outside the campaign has a Stop Sign', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: { ...CAMPAIGN_HOME, member: false } }
  })
  await page.goto('/campaigns/lantern-road')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop Sign' })).toHaveCount(0)
})

test('while Discord can’t say who has the role, the button and a refused press stay put', async ({
  page
}) => {
  const { answers } = campaign()
  const unsure = (route: import('@playwright/test').Route) =>
    route.fulfill({
      status: 429,
      json: { error: { code: 'rate_limited', message: 'Try again in a moment.' } }
    })
  let asked = 0
  let hold: Promise<void> | undefined
  let letGo = () => {}
  await standIn(page, {
    ...answers,
    'GET /homes/lantern-road/stop': async (route: import('@playwright/test').Route) => {
      asked += 1
      await hold
      return unsure(route)
    },
    'POST /homes/lantern-road/stop': unsure
  })
  await page.goto('/campaigns/lantern-road')
  const sign = page.getByRole('button', { name: 'Stop Sign' })
  await expect(sign).toBeVisible()
  // The press asks for the sign again, and that answer is held back.
  hold = new Promise(resolve => {
    letGo = resolve
  })
  const before = asked
  await sign.click()
  await page.getByRole('button', { name: 'Yes, stop the game' }).click()
  await expect.poll(() => asked).toBeGreaterThan(before)
  await expect(page.getByText('Please tell the others yourself')).toBeVisible()
  await expect(sign).toBeVisible()
  letGo()
})

test('on a phone it stands in a strip of its own that covers nothing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await standIn(page, campaign().answers)
  await page.goto('/campaigns/lantern-road')
  const sign = page.getByRole('button', { name: 'Stop Sign' })
  await expect(sign).toBeVisible()
  const strip = page.locator('st-stop-sign')
  expect(await strip.boundingBox()).toMatchObject({ x: 0, y: 744, height: 56 })
  expect((await sign.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  // At the page's end it comes to rest between the page and the footer, over neither.
  const foot = page.getByRole('contentinfo').last()
  await foot.getByRole('link').last().scrollIntoViewIfNeeded()
  await page.keyboard.press('End')
  const [last, at, footer] = await Promise.all(
    [page.locator('.halves-main'), strip, foot].map(async part => {
      const box = await part.boundingBox()
      return { top: box?.y ?? 0, end: (box?.y ?? 0) + (box?.height ?? 0) }
    })
  )
  expect(at?.top).toBeGreaterThanOrEqual((last?.end ?? 0) - 1)
  expect(footer?.top).toBeGreaterThanOrEqual((at?.end ?? 0) - 1)
})

test('zoomed in, the slideshow scrolls to all of its words', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 400 })
  const game = {
    ...{ kind: 'campaign', slug: 'marsh', name: 'The Long Night on Marshlight Causeway' },
    ...{ state: 'RUNNING', label: null, tagline: 'Fog, eels and debts. '.repeat(6).trim() },
    ...{ pitch: 'Bring a lantern and somebody you trust. '.repeat(8).trim(), imageUrl: null },
    ...{ logoUrl: null, lead: null, soundUrl: null, players: 2, capacity: 4 },
    ...{ next: null, mine: false, open: false }
  }
  await standIn(page, {
    'GET /session': { signedIn: false },
    'GET /homes': { asOf: 0, games: [game] }
  })
  await page.goto('/slideshow')
  const slide = page.locator('.show-slide-words')
  await expect(slide.getByRole('heading', { level: 1 })).toBeVisible()
  const action = page.getByRole('contentinfo')
  await action.scrollIntoViewIfNeeded()
  await expect(action).toBeInViewport()
  // The bar comes after the words, not over them.
  const [words, bar] = [await slide.boundingBox(), await action.boundingBox()]
  expect(bar?.y).toBeGreaterThanOrEqual((words?.y ?? 0) + (words?.height ?? 0) - 1)
})
