import { expect, type Page, test } from '@playwright/test'
import { SIGNED_IN, standIn } from './stand-in'

/** Account's "How you sign in": every way in, linked or with the button that links it. */
const account = async (page: Page, signIns: object, discord = true) => {
  await standIn(page, {
    'GET /session': { ...SIGNED_IN, discord },
    'GET /me/dms': { botDms: true, always: false },
    'GET /me/email-reminders': { emailReminders: false, address: null, answered: true },
    'GET /me/tokens': { tokens: [] }
  })
  await page.route('**/console/me/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/sign-ins'))
      return route.fulfill({
        json: {
          attached: [],
          elsewhere: false,
          has: { discord, google: !discord, email: null },
          own: discord ? 'discord' : 'google',
          fresh: true,
          google: true,
          ...signIns
        }
      })
    return route.fulfill({ json: path.endsWith('/sites') ? { sites: [] } : { links: [], lag: '' } })
  })
}

const panel = (page: Page) => page.locator('#sign-in')

test('an account made with Discord links Google, and adds an email', async ({ page }) => {
  await account(page, {})
  let sent: unknown
  await page.route('**/auth/email/add/', route => {
    sent = route.request().postDataJSON()
    return route.fulfill({ status: 204 })
  })
  await page.goto('/account')
  await expect(panel(page).getByRole('link', { name: 'Link Google' })).toHaveAttribute(
    'href',
    '/console/link/google'
  )
  await expect(panel(page).getByRole('link', { name: 'Link Discord' })).toHaveCount(0)
  await panel(page).getByRole('button', { name: 'Add email and password' }).click()
  await panel(page).getByRole('button', { name: 'Send the link' }).click()
  await expect(panel(page).getByLabel('Email')).toBeFocused()
  await panel(page).getByLabel('Email').fill('ada@kith.invalid')
  await panel(page).getByRole('button', { name: 'Send the link' }).click()
  await expect(panel(page).getByRole('status')).toContainText('Check ada@kith.invalid')
  expect(sent).toEqual({ email: 'ada@kith.invalid', to: '/account' })
})

test('one made with Google links Discord, and signs in again first when that was a while ago', async ({
  page
}) => {
  await account(page, { fresh: false }, false)
  await page.route('**/auth/methods/', route =>
    route.fulfill({ json: { methods: 'email google discord' } })
  )
  await page.goto('/account')
  await expect(panel(page).getByRole('link', { name: 'Link Discord' })).toBeVisible()
  await panel(page).getByRole('link', { name: 'Add email and password' }).click()
  // Only by a way in the account has: any other would be somebody else.
  await expect(page.locator('st-sign-in')).toContainText('Sign in again to change how you sign in.')
  await expect(page.getByRole('link', { name: 'Sign in with Google' })).toHaveAttribute(
    'href',
    /to=%2Faccount%3Fadd%3Demail/
  )
  await expect(page.getByRole('link', { name: 'Sign in with Discord' })).toHaveCount(0)
})

test('coming back from Google says how it went, once', async ({ page, context, baseURL }) => {
  await account(page, {})
  await context.addCookies([{ name: 'kith_linked', value: 'taken', url: baseURL ?? '' }])
  await page.goto('/account')
  await expect(panel(page).getByRole('alert')).toContainText('already has a Kith.town account')
  await page.reload()
  await expect(panel(page).getByRole('link', { name: 'Link Google' })).toBeVisible()
  await expect(panel(page).getByRole('alert')).toHaveCount(0)
})

test('the emailed link opens the page that sets the password', async ({ page }) => {
  await page.goto('/add-password/?token=not-a-real-one&to=/account')
  await expect(page.getByRole('heading', { name: 'Choose a password' })).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/add-password\/?\?to=/)
})

test('signing in again to link Google never offers Google', async ({ page }) => {
  await page.route('**/auth/methods/', route =>
    route.fulfill({ json: { methods: 'email google discord' } })
  )
  await page.goto('/sign-in/?to=/console/link/google')
  await expect(page.getByRole('link', { name: 'Sign in with Discord' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in with Google' })).toHaveCount(0)
})

test('a merged account still shows its own ways in, and takes one off', async ({ page }) => {
  await account(page, {
    attached: ['google'],
    elsewhere: true,
    has: { discord: true, google: true, email: null }
  })
  await page.goto('/account')
  await expect(panel(page)).toContainText('also linked to another account of yours')
  await expect(panel(page).getByRole('button', { name: 'Remove Google' })).toBeVisible()
})
