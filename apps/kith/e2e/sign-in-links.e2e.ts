import { expect, test } from '@playwright/test'

// The header is on the pages round sign-in too: its buttons keep where the visitor was
// headed and which game sent them, and never send them back to a sign-in page.
const CASES = [
  [
    '/forgot-password/?to=/campaigns/rust-road&site=salvageunion',
    '/campaigns/rust-road',
    'salvageunion'
  ],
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

// Signing in to confirm an email, from a browser that wasn't signed in, goes back
// to the confirm page: never to the page that asks for the address to be confirmed.
test('signing in to confirm an email goes back to confirm it', async ({ page }) => {
  await page.route('**/auth/methods/', route => route.fulfill({ json: { methods: 'email' } }))
  await page.route('**/auth/email/verify/', route => route.fulfill({ status: 401, json: {} }))
  await page.route('**/auth/password/sign-in/', route => route.fulfill({ json: { ok: true } }))
  await page.goto('/verify-email/?token=not-a-real-one')
  await page.locator('st-sign-in').getByRole('link', { name: 'Sign in' }).click()
  await page.getByLabel('Email').fill('made-up@kith.invalid')
  await page.getByLabel('Password', { exact: true }).fill('not-a-real-password')
  await page.locator('st-sign-in').getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/verify-email\/?$/)
})

test('the sign-in page has one way in, and its link to make an account goes on to the same place', async ({
  page
}) => {
  await page.goto('/sign-in/?to=/campaigns/rust-road&site=salvageunion')
  const create = page.getByRole('link', { name: 'Create an account' })
  await expect(create).toBeVisible()
  await expect(page.locator('.site-header').getByRole('link', { name: 'Sign in' })).toHaveCount(0)
  const query = new URL((await create.getAttribute('href')) ?? '', 'https://kith.invalid')
    .searchParams
  expect(query.get('to')).toBe('/campaigns/rust-road')
  expect(query.get('site')).toBe('salvageunion')
})
