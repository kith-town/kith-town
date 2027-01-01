import { expect, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { SIGNED_IN, standIn } from './stand-in'

const ROWAN = { id: 'gm-1', name: 'Rowan', avatarUrl: null }
const HOME = { ...CAMPAIGN_HOME, listing: { ...CAMPAIGN_HOME.listing, lead: ROWAN } }

test('a campaign’s page reports it, and blocks its GM once asked', async ({ page }) => {
  let reported = ''
  let blocked = false
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: HOME },
    'POST /homes/lantern-road/report': route => {
      reported = route.request().postDataJSON().text
      return route.fulfill({ json: { ok: true } })
    },
    'PUT /me/blocks/gm-1': route => {
      blocked = true
      return route.fulfill({
        json: {
          blocked: [{ person: ROWAN, together: [{ id: 'lantern-road', name: 'Lantern Road' }] }]
        }
      })
    }
  })
  await page.goto('/campaigns/lantern-road')
  await page.getByRole('button', { name: 'Report this campaign' }).click()
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('Say what’s wrong first.')).toBeVisible()
  await page.getByLabel('What’s wrong?').fill('Its picture is somebody’s private photo.')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByText('Your report is sent within the hour.')).toBeVisible()
  expect(reported).toBe('Its picture is somebody’s private photo.')

  await page.getByRole('button', { name: 'Block Rowan' }).click()
  expect(blocked).toBe(false)
  await page.getByRole('button', { name: 'Block', exact: true }).click()
  await expect(page.getByText('Rowan is blocked. You’re still both in Lantern Road.')).toBeVisible()
  expect(blocked).toBe(true)
})

test('Account lists who you blocked, and unblocks them', async ({ page }) => {
  let blocked = [{ person: ROWAN, together: [{ id: 'lantern-road', name: 'Lantern Road' }] }]
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me/blocks': route => route.fulfill({ json: { blocked } }),
    'DELETE /me/blocks/gm-1': route => {
      blocked = []
      return route.fulfill({ json: { blocked } })
    }
  })
  await page.goto('/account')
  const box = page.locator('#blocked')
  await expect(box.getByRole('link', { name: 'Lantern Road' })).toBeVisible()
  await box.getByRole('button', { name: 'Unblock Rowan' }).click()
  await expect(box.getByText('Rowan is unblocked.')).toBeVisible()
  await expect(box.getByText('Nobody.')).toBeVisible()
})
