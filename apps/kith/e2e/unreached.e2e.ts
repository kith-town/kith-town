import { expect, test } from '@playwright/test'
import { SIGNED_IN, failed, standIn } from './stand-in'

/** The session check failing is not being signed out: the page says so, holds its address and comes back. */
for (const path of [
  '/campaigns/abc/party',
  '/',
  '/campaigns/hollowmere',
  '/invite/abcdefghijklmnop'
])
  test(`${path} says Kith.town can't be reached, and asks less and less often`, async ({
    page
  }) => {
    await page.clock.install()
    let asked = 0
    await standIn(page, {
      'GET /session': route => {
        asked++
        return failed(route)
      }
    })
    await page.goto(path)
    await page.clock.runFor(2_000)
    const said = page.getByRole('heading', { name: 'Kith.town can’t be reached' })
    await expect(said).toBeVisible()
    // Held still while it is asked again, not blank between tries.
    for (let second = 0; second < 30; second++) {
      await page.clock.runFor(1_000)
      expect(await said.isVisible()).toBe(true)
    }
    expect(new URL(page.url()).pathname).toBe(path)
    expect(asked).toBeLessThanOrEqual(8)
  })

test('a signed-in page opens where it was once the check answers', async ({ page }) => {
  let down = true
  await standIn(page, {
    'GET /session': route => (down ? failed(route) : route.fulfill({ json: SIGNED_IN }))
  })
  await page.goto('/campaigns/abc/party')
  await expect(page.getByRole('heading', { name: 'Kith.town can’t be reached' })).toBeVisible()
  down = false
  await expect(page.getByRole('button', { name: 'Ada' })).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/campaigns/abc/party')
})

test('an answer that is not JSON is said in words', async ({ page }) => {
  await standIn(page, {
    'GET /session': { signedIn: false },
    'GET /invites/abcdefghijklmnop': route =>
      route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' })
  })
  await page.goto('/invite/abcdefghijklmnop')
  await expect(page.getByRole('heading', { name: /doesn’t open/ })).toBeVisible()
  await expect(page.getByText('This invite didn’t load.')).toBeVisible()
  await expect(page.getByText('Unexpected token')).toHaveCount(0)
  // Asked again, it stays, keeps the keyboard, and then says who to write to.
  const again = page.getByRole('button', { name: /^Try again/ })
  await again.click()
  await expect(page.getByRole('link', { name: /@kith\.town/ })).toBeVisible()
  await expect(again).toBeFocused()
})
