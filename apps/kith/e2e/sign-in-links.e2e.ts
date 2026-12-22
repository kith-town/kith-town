import { expect, test } from '@playwright/test'

// The header is on the pages round sign-in too: its buttons keep where the visitor was
// headed and which game sent them, and never send them back to a sign-in page.
const CASES = [
  ['/forgot-password/?to=/games/rust-road&site=salvageunion', '/games/rust-road', 'salvageunion'],
  ['/reset-password/?token=not-a-real-one', '/', null],
  ['/privacy', '/privacy', null]
] as const

for (const [page, to, site] of CASES)
  test(`the header's sign-in link on ${page.split('?')[0]} goes on to ${to}`, async ({
    page: tab
  }) => {
    await tab.goto(page)
    const href = await tab
      .locator('.site-header')
      .getByRole('link', { name: 'Sign in' })
      .getAttribute('href')
    const query = new URL(href ?? '', 'https://kith.invalid').searchParams
    expect(query.get('to')).toBe(to)
    expect(query.get('site')).toBe(site)
  })

test('the sign-in page has one way in, and its link to make an account goes on to the same place', async ({
  page
}) => {
  await page.goto('/sign-in/?to=/games/rust-road&site=salvageunion')
  const create = page.getByRole('link', { name: 'Create an account' })
  await expect(create).toBeVisible()
  await expect(page.locator('.site-header').getByRole('link', { name: 'Sign in' })).toHaveCount(0)
  const query = new URL((await create.getAttribute('href')) ?? '', 'https://kith.invalid')
    .searchParams
  expect(query.get('to')).toBe('/games/rust-road')
  expect(query.get('site')).toBe('salvageunion')
})
