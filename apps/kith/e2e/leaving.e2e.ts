import { expect, test } from '@playwright/test'

// A double press on a way to leave Kith.town asks; it never answers its own question.
const WAYS = [
  { name: 'Deactivate account', person: 'account:made-up', confirmed: true },
  { name: 'Delete permanently', person: 'account:made-up', confirmed: true },
  { name: 'Delete this account', person: 'account:made-up', confirmed: false }
] as const

for (const { name, person, confirmed } of WAYS)
  test(`a double press on "${name}" only asks`, async ({ page }) => {
    const sent: string[] = []
    page.on('request', request => {
      if (request.method() === 'POST' && /\/console\/me\/|delete-account/.test(request.url()))
        sent.push(request.url())
    })
    await page.route(/\/console\/me\/|\/auth\/delete-account/, route => route.abort())
    await page.route('**/auth/session/', route =>
      route.fulfill({
        json: { person, name: 'Made Up', email: 'made-up@kith.invalid', emailVerified: confirmed }
      })
    )
    await page.route('**/api/v1/session', route =>
      route.fulfill({
        json: {
          signedIn: true,
          user: { id: 'made-up', name: 'Made Up', avatarUrl: null },
          discord: false,
          organiser: false,
          server: 'member',
          invite: null
        }
      })
    )
    await page.goto('/signed-in')
    const button = page.getByRole('button', { name, exact: true })
    // Anywhere on it: the question's yes must not open under any part.
    for (const across of [0.1, 0.5, 0.9]) {
      const box = await button.boundingBox()
      if (!box) throw new Error(`no "${name}" button`)
      // Aimed again each time: the page may have scrolled as the question closed.
      await button.dblclick({ position: { x: box.width * across, y: box.height / 2 }, delay: 30 })
      const keep = page.getByRole('button', { name: /^Keep (it|my account)$/ })
      await expect(keep).toBeVisible()
      await keep.click()
      await expect(keep).toBeHidden()
    }
    expect(sent).toEqual([])
  })
