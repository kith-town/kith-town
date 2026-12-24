import { expect, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { SIGNED_IN, standIn } from './stand-in'

const ROWAN = { id: 'gm-1', name: 'Rowan', body: '## Be kind\n\nIt’s a game.' }

/** Codes of conduct: a campaign's page has its own and its GM's, and `/coc` has yours. */
test('a campaign’s page has its own code of conduct, and its GM’s', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: CAMPAIGN_HOME },
    'GET /homes/lantern-road/conduct': { campaign: 'No spoilers.', gms: [ROWAN] }
  })
  await page.goto('/games/lantern-road/safety')
  const panel = page.locator('#conduct')
  await expect(panel.locator('summary')).toHaveText([
    'For this campaign',
    'From Rowan, for every campaign they run'
  ])
  await expect(panel.getByText('It’s a game.')).toBeHidden()
  await panel.getByText('From Rowan').click()
  await expect(panel.getByRole('heading', { name: 'Be kind' })).toBeVisible()
})

test('you write yours on its own page, which the header and footer don’t link to', async ({
  page
}) => {
  let yours: string | null = null
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me/conduct': route => route.fulfill({ json: { yours } }),
    'PUT /me/conduct': route => {
      yours = route.request().postDataJSON().body
      return route.fulfill({ json: { yours } })
    }
  })
  await page.goto('/coc')
  await page.getByRole('button', { name: 'Write yours' }).click()
  const words = page.getByLabel('Your code of conduct')
  await words.fill('[Tools](https://example.com/a?b="c") and [not this](javascript:alert)')
  await expect(page.getByRole('link', { name: 'Tools' })).toHaveAttribute(
    'href',
    'https://example.com/a?b=%22c%22'
  )
  await expect(page.getByRole('link', { name: 'not this' })).toHaveCount(0)
  await words.fill('Bring snacks.')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: 'Edit code of conduct' })).toBeVisible()
  await expect(page.getByText('Bring snacks.')).toBeVisible()
  // The header and the footer are on every page, and a code of conduct is one person's.
  await expect(page.getByRole('link', { name: 'What’s new' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Code of conduct' })).toHaveCount(0)
})
