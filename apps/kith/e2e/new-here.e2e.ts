import { expect, test } from '@playwright/test'
import { SIGNED_IN, standIn } from './stand-in'

/** What somebody with nothing on Kith.town yet is told, and an address still to confirm. */
const HUB = {
  asOf: 1,
  games: [
    {
      kind: 'campaign',
      slug: 'lantern',
      name: 'The Lantern Road',
      state: 'FORMING',
      label: null,
      tagline: null,
      pitch: null,
      imageUrl: null,
      logoUrl: null,
      lead: null,
      soundUrl: null,
      players: 2,
      capacity: 4,
      next: null,
      mine: false,
      open: true
    }
  ]
}
const start = (placed: boolean, circlesRun = 0) => ({
  'GET /session': { ...SIGNED_IN, circlesRun, placed },
  'GET /me': SIGNED_IN,
  'GET /homes': HUB,
  'GET /agenda': { asOf: 1, rows: [] },
  'GET /me/inbox': { items: [] }
})
const NOT_IN_ONE = 'You’re not in a campaign yet. Got an invite? Open the link your GM sent you.'

for (const path of ['/', '/inbox']) {
  test(`${path} tells somebody new where to begin`, async ({ page }) => {
    await standIn(page, start(false))
    await page.goto(path)
    const main = page.locator('main')
    await expect(main).toContainText(NOT_IN_ONE)
    await expect(main.getByRole('link', { name: 'Run a campaign' })).toHaveAttribute(
      'href',
      '/games?show=run'
    )
    await expect(main).not.toContainText('Nothing’s waiting on you')
  })

  test(`${path} doesn’t say so to somebody on a waitlist`, async ({ page }) => {
    await standIn(page, start(true))
    await page.goto(path)
    await expect(page.locator('main')).toContainText(
      path === '/' ? 'The Lantern Road' : 'Nothing’s waiting on you.'
    )
    await expect(page.locator('main')).not.toContainText(NOT_IN_ONE)
  })

  test(`${path} sends somebody whose circle has no campaign to make one`, async ({ page }) => {
    await standIn(page, start(false, 1))
    await page.goto(path)
    await expect(page.locator('main')).toContainText('You don’t run a campaign yet.')
    await expect(page.getByRole('link', { name: 'Create a campaign' })).toHaveAttribute(
      'href',
      '/games?show=run'
    )
  })
}

test('an address still to confirm says one thing, and says when it isn’t yet', async ({ page }) => {
  await standIn(page, { 'GET /session': { signedIn: false } })
  let emailVerified = false
  await page.route('**/auth/session/', route =>
    route.fulfill({
      json: { person: 'account:1', name: 'Quinn', email: 'quinn@kith.invalid', emailVerified }
    })
  )
  await page.goto('/signed-in/?to=/privacy')
  const main = page.locator('main')
  await expect(main.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  await expect(main).toContainText(
    'Open the link we sent to quinn@kith.invalid. Then come back here and you’ll go straight on.'
  )
  await expect(main).not.toContainText('Signed in')
  await expect(main.getByRole('button', { name: 'Send the link again' })).toBeVisible()
  await expect(main.getByRole('button', { name: 'Delete this account' })).toBeVisible()
  const confirmed = main.getByRole('button', { name: 'I’ve confirmed it' })
  await confirmed.click()
  await expect(main).toContainText('Not confirmed yet.')
  emailVerified = true
  await confirmed.click()
  await expect(page).toHaveURL(/\/privacy$/)
})
