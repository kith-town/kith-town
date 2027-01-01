import { expect, test } from '@playwright/test'
import { me, plan, tables } from './lantern'
import { SIGNED_IN, standIn } from './stand-in'

/** Campaigns were at `/games` until January 2027: links shared before then still open their page. */
const asGm = {
  'GET /session': SIGNED_IN,
  'GET /me': me,
  'GET /me/tables': tables,
  'GET /campaigns/lantern/plan': plan([])
}

test('a link to an old address opens the same page at its new one', async ({ page }) => {
  await standIn(page, asGm)
  await page.goto('/games?show=run')
  await expect(page).toHaveURL(/\/campaigns\?show=run$/)
  await expect(page.getByRole('heading', { name: 'Campaigns', level: 1 })).toBeVisible()
  // The specs' own database is empty, so a campaign's page is only asked where it went.
  const moved = await page.request.get('/games/lantern/settings/reminders?from=discord', {
    maxRedirects: 0
  })
  expect(moved.status()).toBe(301)
  expect(moved.headers().location).toBe('/campaigns/lantern/settings/reminders?from=discord')
})

test('one followed inside the site does too, its query and # with it', async ({ page }) => {
  await standIn(page, asGm)
  await page.goto('/inbox')
  // As the router is told of a link in somebody's words.
  await page.evaluate(`
    history.pushState(null, '', '/games/lantern/sessions?a=b#past')
    dispatchEvent(new PopStateEvent('popstate'))
  `)
  await expect(page).toHaveURL(/\/campaigns\/lantern\/sessions\?a=b#past$/)
})

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' })

  test('an app installed at the old address opens with no connection', async ({
    page,
    context
  }) => {
    await page.goto('/privacy')
    // In words, as the specs' types know a Worker's own globals and not a page's.
    await page.evaluate(`(async () => {
      const old = await caches.open('kith-game:/games/lantern:v3')
      await old.put('/api/v1/homes/lantern', Response.json({ kept: true }))
      await old.put('/games/lantern', new Response('the site as it was'))
      for (const scope of ['/campaigns/lantern', '/games/lantern']) {
        const { installing, waiting, active } =
          await navigator.serviceWorker.register('/game-sw.js', { scope })
        const worker = installing ?? waiting ?? active
        while (worker.state !== 'activated') await new Promise(done => setTimeout(done, 20))
      }
    })()`)
    await context.setOffline(true)
    await page.goto('/games/lantern')
    await expect(page).toHaveURL(/\/campaigns\/lantern$/)
    // The new address's own worker answers: with nothing kept yet, it says so.
    await expect(page.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/campaigns/lantern'
    )
    // What the old one kept is the new one's.
    expect(await page.evaluate(`fetch('/api/v1/homes/lantern').then(res => res.json())`)).toEqual({
      kept: true
    })
    expect(await page.evaluate(`caches.has('kith-game:/games/lantern:v3')`)).toBe(false)
    await context.setOffline(false)
  })
})
